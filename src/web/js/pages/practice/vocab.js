/* How a phone result is presented: kind, icon, label, colour. */
import { S } from "../../core/state.js";

export function kindOf(p) {
  const st = p.status || (!p.ok ? "error" : p.accent_variant ? "variant" : "correct");
  return { error: "bad", almost: "alm", variant: "var", correct: "ok" }[st];
}
export function wordKind(wi) {
  if ((S.result.words[wi]?.extra || []).length) return "bad";
  const ks = S.result.phones.filter((p) => p.word_index === wi).map(kindOf);
  return ["bad", "alm", "var"].find((k) => ks.includes(k)) || "ok";
}
export const KIND_ICON = { bad: "!", alm: "~", var: "≈", ok: "✓" };
export const KIND_LABEL = { bad: "Needs work", alm: "Almost", var: "Indian-English variant", ok: "Clear" };
export const KIND_COLOR = { bad: "var(--bad)", alm: "var(--alm)", var: "var(--var)", ok: "var(--ok)" };
