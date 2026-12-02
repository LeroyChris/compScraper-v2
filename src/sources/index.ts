// Source registry.
import type { Source } from "./base.ts";
import { infolomba } from "./infolomba.ts";
import { infolombait } from "./infolombait.ts";
import { informasilomba } from "./informasilomba.ts";
import { logikaui } from "./logikaui.ts";
import { luarkampus } from "./luarkampus.ts";
import { puspresnas } from "./puspresnas.ts";

export function buildSources(): Source[] {
  return [infolomba, luarkampus, puspresnas, infolombait, informasilomba, logikaui];
}

export type { Source };
export { infolomba, luarkampus, puspresnas, infolombait, informasilomba, logikaui };
