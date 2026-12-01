/* Coach view (default, simple) vs Expert view (all the analysis). Stored as pl-view.
   body[data-view] drives CSS: elements with .expert-only show only in expert view,
   .coach-only only in coach view. */

const KEY = "pl-view";

export function getView() {
  try { return localStorage.getItem(KEY) === "expert" ? "expert" : "coach"; } catch (e) { return "coach"; }
}

export function setView(v) {
  const view = v === "expert" ? "expert" : "coach";
  try { localStorage.setItem(KEY, view); } catch (e) {}
  document.body.dataset.view = view;
  return view;
}

export const isExpert = () => getView() === "expert";

const RANK = { error: 0, almost: 1 };

/* Every issue in an analysis result, most important first:
   needs-work sounds (weakest first), extra sounds, stress, then almost sounds (weakest first).
   Items: {type:"phone", i, p} | {type:"extra", wi, word, phone} | {type:"stress", wi, word, stress}. */
export function rankIssues(result) {
  const phones = (result && result.phones) || [], words = (result && result.words) || [];
  const ph = (st) => phones.map((p, i) => ({ type: "phone", i, p })).filter((x) => x.p.status === st).sort((a, b) => a.p.score - b.p.score);
  const extra = [], stress = [];
  words.forEach((w, wi) => {
    (w.extra || []).forEach((e) => extra.push({ type: "extra", wi, word: w.word, phone: e.phone }));
    if (w.stress && w.stress.flagged) stress.push({ type: "stress", wi, word: w.word, stress: w.stress });
  });
  return [...ph("error"), ...extra, ...stress, ...ph("almost")];
}

/* The issues to show first: needs-work before almost, weakest score first, at most n. */
export function topIssues(phones, n = 2) {
  return phones
    .filter((p) => p.status in RANK)
    .sort((a, b) => RANK[a.status] - RANK[b.status] || a.score - b.score)
    .slice(0, n);
}
