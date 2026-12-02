// Port of src/classifier.py (minus confidence/auto-approve: all rows are manual).
import type { School } from "./types.ts";

export interface KeywordsData {
  noise_patterns: string[];
  schools: Record<string, { keywords: Record<string, number> }>;
}

const TITLE_NOISE_RE =
  /^\s*(\d+\s*\+\s*(cara|tips|ide|alasan|manfaat|langkah)|tips\s*(&|dan)\s*trick|trik\s*(&|dan)\s*tips|cara menjadi juara|cara\s*(&|dan)\s*syarat)/i;

const COMPETITION_TITLE_RE =
  /\b(lomba|kompetisi|competition|festival|fest|contest|olimpiade|olympiad)\b/i;

export interface Classifier {
  isNoise(text: string): boolean;
  classify(title: string, description: string): { isCompetition: boolean; school: School; scores: Record<string, number> };
}

export function makeClassifier(data: KeywordsData): Classifier {
  const noise = (data.noise_patterns ?? []).map((p) => new RegExp(p, "i"));
  const schools: Array<[string, Array<[RegExp, number]>]> = Object.entries(data.schools ?? {}).map(
    ([school, spec]) => [
      school,
      Object.entries(spec.keywords ?? {}).map(([kw, w]) => [
        new RegExp(`\\b${kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i"),
        w,
      ]),
    ],
  );
  const isNoise = (text: string) => noise.some((p) => p.test(text));

  return {
    isNoise,
    classify(title, description) {
      const titleL = (title ?? "").toLowerCase();
      const descL = (description ?? "").toLowerCase();
      const looksLikeCompetition = COMPETITION_TITLE_RE.test(titleL);
      if (TITLE_NOISE_RE.test(titleL) || isNoise(titleL) || (!looksLikeCompetition && isNoise(descL))) {
        return { isCompetition: false, school: "UMUM", scores: {} };
      }

      const scores: Record<string, number> = {};
      for (const [school, patterns] of schools) {
        let total = 0;
        for (const [pattern, weight] of patterns) {
          if (pattern.test(titleL)) total += weight * 2;
          else if (pattern.test(descL)) total += weight;
        }
        if (total > 0) scores[school] = total;
      }
      if (!Object.keys(scores).length) return { isCompetition: true, school: "UMUM", scores: {} };

      const [school] = Object.entries(scores).sort((a, b) => b[1] - a[1])[0];
      return { isCompetition: true, school: school as School, scores };
    },
  };
}
