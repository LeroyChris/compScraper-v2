# TASKS: Competition Hub (Cloudflare)

Urutan milestone. Tiap task: bukti selesai (AC) + dependensi + area file.
Jangan mulai task tanpa milestone sebelumnya hijau.

## Status (2026-12-02)

- M0–M8: **selesai**. 37 unit test hijau.
- Deploy produksi: https://competition-hub.competition-hub.workers.dev
- D1 remote sudah berisi 90 baris; ingest idempotent (run ke-2: 0 ditulis).
- **Perubahan arsitektur saat M3/M7:** cron Worker gagal — free tier CPU limit
  10 ms, scrape cheerio terlalu berat. Scrape pindah ke `scripts/collect.ts`
  (dijalankan GitHub Actions `.github/workflows/scrape.yml`) yang POST ke
  `/api/ingest`; Worker hanya ingest. `wrangler.toml` tanpa cron trigger.
- Sisa tugas tangan: tambah secret `ADMIN_PASSWORD` di GitHub repo settings.

## M0 — Scaffold
1. `wrangler.toml` + `package.json` + TS config; Worker membalas `GET /health` → `{ok:true}`.
   - **AC:** `wrangler dev` → `/health` 200.
   - **Dep:** —
   - **Area:** `wrangler.toml`, `package.json`, `tsconfig.json`, `src/index.ts`
2. D1 create + `schema.sql` diterapkan ke DB lokal & remote.
   - **AC:** `wrangler d1 execute ... --command "SELECT name FROM sqlite_master"` menampilkan 4 tabel/index.
   - **Dep:** 1
   - **Area:** `schema.sql`, `wrangler.toml`

## M1 — Core logic (port, tanpa jaringan)
3. `normalize.ts`: tanggal Indonesia → `YYYY-MM-DD`, URL normalisasi, fee, lokasi, ekstrak `ig_handle`.
   - **AC:** unit test (≥10 kasus) hijau, termasuk tanggal tidak valid → `null`.
   - **Dep:** 1
   - **Area:** `src/normalize.ts`, `src/normalize.test.ts`
4. `classify.ts`: port keyword dari `data/keywords.json` → School, tie-break by priority.
   - **AC:** unit test ≥8 kasus; input tanpa keyword → `UMUM`.
   - **Dep:** 1
   - **Area:** `src/classify.ts`, `src/classify.test.ts`, `data/keywords.json`
5. `dedupe.ts`: fingerprint `source_url` + `title_norm`+`deadline` (±4 jam) terhadap D1.
   - **AC:** unit test: URL sama di-skip; judul+deadline sama di-skip; URL beda judul beda → masuk.
   - **Dep:** 2
   - **Area:** `src/dedupe.ts`, `src/dedupe.test.ts`, `src/db.ts`

## M2 — Scrapers (port 6 sumber)
6–11. Port per sumber: `infolomba`, `luarkampus`, `puspresnas`, `infolombait`,
   `informasilomba`, `logikaui`. Satu file + fixture HTML per sumber.
   - **AC per sumber:** fixture test → field wajib (`title`, `organizer`, `fee`, `deadline`, `registration_url`) terisi sesuai ekspektasi; 1 sumber = 1 commit.
   - **Dep:** 3, 4
   - **Area:** `src/sources/<nama>.ts`, `src/sources/fixtures/`, `src/sources/index.ts`

## M3 — Pipeline + cron
12. Cron handler menjalankan: fetch semua sumber → normalize → classify → buang
    deadline lewat → dedup → insert D1.
    - **AC:** `wrangler dev` + cron manual → baris muncul di D1 lokal; run kedua tidak menambah duplikat.
    - **Dep:** 5, 6–11
    - **Area:** `src/index.ts`, `src/pipeline.ts`
13. Retry/backoff (429/5xx) + jeda 2–4s + logging ringkas (ditemukan/ditulis/duplikat/gagal).
    - **AC:** simulasi 429 → retry 3x lalu lanjut; ringkasan tercetak.
    - **Dep:** 12
    - **Area:** `src/http.ts`, `src/pipeline.ts`

## M4 — API publik
14. `GET /api/competitions` + `/api/competitions/:id`, sembunyikan `status`/`title_norm`, sembunyikan `ditolak`, filter+paginate.
    - **AC:** test: baris `ditolak` tidak muncul; `status` tidak ada di respons; filter School benar.
    - **Dep:** 2
    - **Area:** `src/api.ts`, `src/db.ts`

## M5 — Dashboard publik
15. `public/index.html` + JS: tabel, filter School, search, rentang deadline, meta pojok.
    - **AC:** data dari API tampil; states loading/empty/error ada; tanpa kontrol tulis.
    - **Dep:** 14, 1
    - **Area:** `public/`

## M6 — Admin
16. `auth.ts`: login password constant-time → cookie HMAC HttpOnly 12 jam; throttle.
    - **AC:** password salah → 401; cookie benar → sesi valid; cookie tampered → 401.
    - **Dep:** 1
    - **Area:** `src/auth.ts`, `src/auth.test.ts`
17. `POST /api/admin/login|logout`, `GET /api/admin/session`.
    - **AC:** login/logout mengubah `session.authed`.
    - **Dep:** 16
    - **Area:** `src/api.ts`
18. `GET /api/admin/competitions` + `PATCH /api/admin/competitions/:id` (status, ig_handle).
    - **AC:** tanpa cookie → 401; ubah status tersimpan di D1; `ditolak` tetap ada (tidak terhapus).
    - **Dep:** 16, 2
    - **Area:** `src/api.ts`, `src/db.ts`
19. `public/admin.html`: form login, tabel + status, tombol Setujui/Tolak, edit IG inline, logout.
    - **AC:** alur login → tolak baris → baris hilang dari dashboard publik, status di DB `ditolak`.
    - **Dep:** 17, 18, 15
    - **Area:** `public/`

## M7 — Deploy
20. Set secret (`ADMIN_PASSWORD`, `ADMIN_SECRET`), deploy Worker + assets, cron `0 17 * * *`.
    - **AC:** URL publik hidup; cron trigger terdaftar (`wrangler deployments` / dashboard); 1 run menghasilkan data tanpa error.
    - **Dep:** 13, 15, 19
    - **Area:** `wrangler.toml`, secrets

## M8 — Verifikasi
21. Jalankan `autonomous-qa`: cek dashboard publik, login admin, approve/tolak, edit IG; inspeksi console/network.
    - **AC:** semua alur jalan tanpa error console; tidak ada data `ditolak` bocor ke publik.
    - **Dep:** 20
    - **Area:** — (verifikasi)
