// Core record shape stored in D1 (see schema.sql).
export type School = "SEN" | "SBE" | "SCD" | "SPE" | "SLA" | "UMUM";
export type Status = "baru" | "disetujui" | "ditolak";

export interface Competition {
  id: string;
  title: string;
  title_norm: string;
  organizer: string;
  location: string;
  fee: string;
  deadline: string | null;
  school: School;
  registration_url: string;
  source_url: string;
  ig_handle: string | null;
  scraped_at: string;
  status: Status;
}

// What a scraper returns before normalization/classification.
export interface RawCompetition {
  id: string;
  sourceId: string;
  title: string;
  organizer: string;
  location: string;
  fee: string;
  deadline: string | null;
  registrationUrl: string;
  sourceUrl: string;
  igHandle: string | null;
  description: string;
}
