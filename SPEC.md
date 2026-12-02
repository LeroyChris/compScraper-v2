# SPEC: Competition Hub (Cloudflare)

Sistem lomba terintegrasi: scraper + dashboard, menggantikan Google Sheets.
Stack **Cloudflare** (single Worker + static assets + D1). Budget Rp0.

## 1. Scope

**In scope:** scrape 6 sumber, dedup, klasifikasi School, dashboard publik
read-only, halaman admin untuk approve/reject + koreksi IG.
**Out of scope:** publikasi otomatis ke sosmed, auto-generate konten,
notifikasi, verifikasi keabsahan penyelenggara, migrasi data dari Sheets,
auto-approve (dihapus).

## 2. Arsitektur

Satu Cloudflare Worker melayani tiga peran; frontend = static assets (Pages
assets binding). Tidak ada server terpisah.

```
Scheduler di luar Cloudflare (GitHub Actions, 00:00 WIB / 17:00 UTC)
  -> node scripts/collect.ts (TS + cheerio, TANPA CPU limit Workers)
  -> fetch 6 sumber
  -> normalize (tanggal Indonesia, URL, heuristik field, IG handle)
  -> deadline lewat? buang
  -> POST /api/ingest (Bearer ADMIN_PASSWORD)

Worker (CPU ringan) saat /api/ingest
  -> classify School (keyword dari data/keywords.json)
  -> dedup (source_url unik + title_norm+deadline)
  -> INSERT ke D1 (status='baru')

Browser -> Worker
  GET /                      -> static SPA (dashboard publik)
  GET /api/competitions      -> baca D1
  GET /admin                 -> static SPA (admin, cookie-gated)
  POST /api/admin/login      -> set cookie
  PATCH /api/admin/competitions/:id -> update status / ig_handle
```

**Kenapa scrape di luar Worker:** Worker free tier = CPU limit 10 ms/invocation;
parsing HTML 6 sumber (cheerio) jauh melebihi itu (`Worker exceeded CPU time
limit`). Worker hanya menerima baris mentah dan melakukan normalize-akhir +
klasifikasi + dedup + insert (ringan). Alternatif berbayar: Workers Paid ($5/bln,
CPU 30 s) → cron bisa kembali ke Worker.

**Komponen (satu repo, TS):**
| Modul | Tanggung jawab |
|-------|----------------|
| `src/index.ts` | Worker entry: router, cron handler, asset serving |
| `src/sources/*.ts` | 6 scraper, satu file per sumber, interface `Source` |
| `src/normalize.ts` | tanggal ID, URL, fee, lokasi, IG handle |
| `src/classify.ts` | keyword → School |
| `src/dedupe.ts` | fingerprint URL/judul + deadline, D1 lookup |
| `src/db.ts` | D1 queries |
| `src/api.ts` | route handler publik + admin |
| `src/auth.ts` | password check + signed cookie |
| `public/` | SPA: `index.html` (dashboard), `admin.html` |
| `schema.sql` | DDL D1 |

## 3. Data Model (D1 / SQLite)

```sql
CREATE TABLE competitions (
  id               TEXT PRIMARY KEY,      -- {source}_{sourceId}
  title            TEXT NOT NULL,
  title_norm       TEXT NOT NULL,         -- lowercase, tanda baca dibuang
  organizer        TEXT,
  location         TEXT,                  -- Online/Offline/Hybrid/bebas
  fee              TEXT,
  deadline         TEXT,                  -- 'YYYY-MM-DD' atau NULL
  school           TEXT NOT NULL,         -- SEN|SBE|SCD|SPE|SLA|UMUM
  registration_url TEXT,
  source_url       TEXT,
  ig_handle        TEXT,                  -- '@handle' atau NULL
  scraped_at       TEXT NOT NULL,         -- ISO8601 UTC
  status           TEXT NOT NULL DEFAULT 'baru',  -- baru|disetujui|ditolak
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_competitions_source_url ON competitions(source_url)
  WHERE source_url IS NOT NULL;
CREATE INDEX idx_competitions_title_deadline ON competitions(title_norm, deadline);
CREATE INDEX idx_competitions_status ON competitions(status);
CREATE INDEX idx_competitions_deadline ON competitions(deadline);
```

**Kolom di UI:** `ID, Judul, Penyelenggara, Lokasi, Biaya, Deadline, School,
Link Daftar, URL Sumber, IG Penyelenggara`. `Tanggal Scrape` = meta pojok.
`status` di DB, tidak tampil di tabel utama.
**Dibuang vs skema lama:** `Sasaran`, `Confidence`, `Link Panduan`,
`Deskripsi Singkat`, `Status Review` (UI).

**Catatan migrasi:** DB fresh, tanpa impor Sheets. Terapkan `schema.sql` via
`wrangler d1 execute`.

**Dedup:**
- Kunci utama: `source_url` (host lowercase, strip trailing slash, strip `utm_*`).
- Kunci sekunder: `title_norm` + `deadline` (toleransi ±4 jam → dibanding di
  aplikasi, bukan SQL).
- Baris `ditolak` **tidak dihapus**, tetap ikut dedup (tidak ada `DELETE` di app).

## 4. API

Semua response JSON. Error: `{ "error": "<code>" }`.

| Method | Path | Auth | Body/Query | 200 | Error |
|--------|------|------|-----------|-----|-------|
| GET | `/api/competitions` | publik | `?school=&status=(admin only)&q=&deadline_from=&limit=&offset=` | `{items:[Competition],total}` | 400 param invalid |
| GET | `/api/competitions/:id` | publik | — | `Competition` | 404 |
| GET | `/api/admin/session` | publik | — | `{authed:boolean}` | — |
| POST | `/api/admin/login` | — | `{password}` | `{ok:true}` + Set-Cookie | 401 |
| POST | `/api/admin/logout` | admin | — | `{ok:true}` | — |
| PATCH | `/api/admin/competitions/:id` | admin | `{status?,ig_handle?}` | `Competition` | 401, 400, 404 |
| GET | `/api/admin/competitions` | admin | filter sama + `status` | `{items,total}` | 401 |
| POST | `/api/ingest` | bearer `ADMIN_PASSWORD` | `{items:[RawCompetition]}` | `Summary` | 401, 400 |

`Competition` publik **tidak** menyertakan `status`/`title_norm`. Endpoint publik
**tidak pernah** mengembalikan baris `ditolak`. `status` valid:
`baru|disetujui|ditolak`. `school` valid: `SEN|SBE|SCD|SPE|SLA|UMUM`.

## 5. UI

**`/` Dashboard (publik, read-only):**
- Tabel: kolom §3, sort default `deadline ASC`, baris `ditolak` disembunyikan.
- Filter: School (dropdown), pencarian teks (judul/penyelenggara), rentang deadline.
- Line meta: total + tanggal scrape terakhir (pojok).
- States: **loading** (skeleton baris), **empty** ("Belum ada lomba."),
  **error** (pesan + tombol "Coba lagi"). Tanpa tombol tulis.

**`/admin` (cookie-gated):**
- Belum login → form password. Salah → pesan error, tidak bocorkan detail.
- Sudah login → tabel + kolom `status` + aksi tombol `Setujui` / `Tolak` /
  edit `IG Penyelenggara` inline; filter status.
- States sama seperti dashboard. Tombol logout.

## 6. Env / Config / Security

Bindings (`wrangler.toml` / secrets):
- `DB` — D1 binding.
- `ADMIN_PASSWORD` — secret.
- `ADMIN_SECRET` — secret, HMAC untuk cookie.

- Cookie `admin`: HttpOnly, Secure, SameSite=Strict, umur 12 jam, nilai =
  HMAC(secret, payload+exp). Password dicek constant-time.
- Login di-throttle (Cloudflare rate limiting rule atau counter in-Worker).
- Tidak ada PII, tidak ada data sensitif di dashboard publik.
- Scraper tetap sopan: jeda 2–4s antar request, retry 3x backoff untuk 429/5xx,
  User-Agent jelas. Hormati `robots.txt`.
- Keyword config dari `data/keywords.json` (sudah ada).
- Scheduler: GitHub Actions `.github/workflows/scrape.yml` (cron `0 17 * * *`);
  kirim ke `POST /api/ingest` dengan header `Authorization: Bearer <ADMIN_PASSWORD>`.
  Secret `ADMIN_PASSWORD` ada di GitHub repo secrets dan Cloudflare Worker secrets.

## 7. Source Parity

6 sumber diport 1:1 dari Python: `infolomba, luarkampus, puspresnas,
infolombait, informasilomba, logikaui`. Gemini fallback **tidak** diport
(out of scope v0). `puspresnas` TLS tidak lengkap → catat; Workers fetch
memakai runtime TLS, verifikasi ulang saat implementasi.

## 8. Testing

- Unit `node:test`: `normalize`, `classify`, `dedupe`, `auth`.
- Fixture HTML per sumber disimpan → assert field hasil parse.
- Integrasi lokal: `wrangler dev` + D1 lokal, cron manual via
  `curl /cdn-cgi/handler/scheduled` atau endpoint `/api/__run` (dev-only).
