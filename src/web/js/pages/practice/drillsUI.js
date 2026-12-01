/* Sound drills: the drill bar on the practice card and the Drills tab. Data in js/drills.js. */
import { $, esc } from "../../core/dom.js";
import { S } from "../../core/state.js";
import { route } from "../../core/router.js";
import { loadHistory } from "./history.js";
import { sentenceChanged } from "./practice.js";
import { rankIssues } from "../../core/view.js";
import { kindOf } from "./vocab.js";

export function startDrill(id) {
  const set = window.PLDrills.SETS.find((s) => s.id === id); if (!set) return;
  S.drill = { set, i: 0, scores: [] };
  route("practice");
  sentenceChanged(`Drill: ${set.title}. Five short sentences.`);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

/* Items are plain strings (sound drills) or {text, alts?, note?} (practice sets). */
export const itemText = (it) => (typeof it === "string" ? it : it.text);
const curItem = () => (S.drill ? S.drill.set.items[S.drill.i] : null);
export const currentAlts = () => { const it = curItem(); return it && typeof it === "object" ? it.alts : undefined; };
const isSoundDrill = (d) => !d.set.kind;

export function nextDrillItem() {
  const d = S.drill; if (!d) return;
  const noun = isSoundDrill(d) ? "Drill" : d.set.title;
  if (d.i + 1 >= d.set.items.length) {
    const done = d.scores.filter((x) => x != null);
    S.drill = null;
    sentenceChanged(done.length ? `${noun} complete: average score ${Math.round(done.reduce((a, b) => a + b, 0) / done.length)} over ${done.length} attempts.` : `${noun} complete.`);
    return;
  }
  d.i += 1; sentenceChanged(`${d.i + 1} of ${d.set.items.length}`);
}

export function renderDrillBar() {
  const d = S.drill, bar = $("#drillBar");
  bar.hidden = !d;
  $("#promptSel").disabled = !!d; $("#customText").disabled = !!d;
  const last = d && d.i + 1 >= d.set.items.length;
  $("#nextBtn").textContent = !d ? "Next sentence →" : isSoundDrill(d) ? (last ? "Finish drill ✓" : "Next drill sentence →") : (last ? "Finish set ✓" : "Next →");
  if (!d) return;
  const it = curItem();
  $("#drillName").textContent = isSoundDrill(d) ? `Drill: ${d.set.title}` : d.set.title;
  $("#drillHint").textContent = (it && typeof it === "object" && (it.note || it.label)) || d.set.hint;
  $("#drillDots").innerHTML = d.set.items.map((_, i) => `<i class="${i < d.i ? "done" : i === d.i ? "cur" : ""}"></i>`).join("");
  $("#drillCount").textContent = `${d.i + 1} of ${d.set.items.length}`;
}

/* History tuples [expected, heard, kind] for a result: phone issues, plus
   ["stress:<word>", "", "bad"] and ["extra:<phone>", "", "bad"] for word-level issues. */
export function issueTuples(result) {
  return rankIssues(result).map((x) =>
    x.type === "phone" ? [x.p.expected, x.p.heard, kindOf(x.p)]
      : x.type === "stress" ? [`stress:${x.word.toLowerCase()}`, "", "bad"]
        : [`extra:${x.phone}`, "", "bad"]);
}
export function currentIssues() { return issueTuples(S.result); }

export function renderDrills() {
  const recs = window.PLDrills.recommend(loadHistory(), currentIssues(), 3), recIds = new Set(recs.map((r) => r.set.id));
  $("#drillRec").innerHTML = recs.length
    ? `<div class="recbox"><span>🎯</span><div style="flex:1;min-width:200px"><b>Recommended for you: ${esc(recs[0].set.title)}</b><br><span class="sub">This sound came up in your recent practice.</span></div><button class="btn sm" data-drill="${recs[0].set.id}">Start drill</button></div>`
    : `<p class="sub panel-sub">Pick a sound to practise. After a few sessions, PhonoLens recommends drills for the sounds you find hardest.</p>`;
  $("#drillGrid").innerHTML = window.PLDrills.SETS.map((s) => `<button class="dcard${recIds.has(s.id) ? " rec" : ""}" data-drill="${s.id}"><b>${esc(s.title)}</b><span>${esc(s.hint)}</span><em>${recIds.has(s.id) ? "Recommended for you" : "5 sentences"}</em></button>`).join("");
}

export function initDrills() {
  $("#drillExit").addEventListener("click", () => { S.drill = null; sentenceChanged("Drill closed."); });
  document.addEventListener("click", (e) => { const b = e.target.closest("[data-drill]"); if (b) startDrill(b.dataset.drill); });
}
