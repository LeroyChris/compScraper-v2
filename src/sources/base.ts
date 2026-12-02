// Source contract + shared helpers.
import type { Http } from "../http.ts";
import type { RawCompetition } from "../types.ts";

export interface Source {
  id: string;
  ownDomain: string;
  scrape(limit: number, knownUrls: Set<string>, http: Http): Promise<RawCompetition[]>;
}

export type { RawCompetition };
