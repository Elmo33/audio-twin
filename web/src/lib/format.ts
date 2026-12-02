import type { FieldResult } from "./match";
import type { ListenTime, StarSign } from "./types";
import { fmt, type Dict } from "./copy";

/** Display value for a compared field. User-entered text (songs, artists, cities) is never translated. */
export function fieldDetail(t: Dict, f: FieldResult): string | undefined {
  if (f.detail == null) return undefined;
  switch (f.key) {
    case "sign":
      return t.options.signs[f.detail as StarSign] ?? f.detail;
    case "listens":
      return t.options.listens[f.detail as ListenTime] ?? f.detail;
    case "joined_month":
      return t.options.months[Number(f.detail) - 1];
    case "plays":
      return fmt(t.detail.plays, { n: f.detail });
    default:
      return f.detail;
  }
}
