// Keyword config loader (data/keywords.json).
import keywords from "../data/keywords.json" with { type: "json" };
import type { KeywordsData } from "./classify.ts";

export const KEYWORDS = keywords as unknown as KeywordsData;
