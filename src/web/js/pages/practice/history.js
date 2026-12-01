/* Progress history, stored only in this browser (localStorage key pl-history). */
import { $, esc, store, toast } from "../../core/dom.js";
import { currentIssues, issueTuples, renderDrills } from "./drillsUI.js";
import { recordAttempt } from "../plan/plan.js";

export function loadHistory() { try { return JSON.parse(store.get("pl-history") || "[]"); } catch (e) { return []; } }

export function saveHistory(r) {
  const h = loadHistory(), sm = r.summary || {};
  h.push({ t: Date.now(), kind: "sentence", text: r.text, overall: r.overall, total: sm.total ?? r.phones.length,
           clear: (sm.total ?? r.phones.length) - (sm.error ?? 0) - (sm.almost ?? 0), issues: currentIssues() });
  store.set("pl-history", JSON.stringify(h.slice(-100)));
  recordAttempt(r);
  renderHistory();
}

/* A "retry this word" attempt; does not change the sentence result. */
export function saveWordAttempt(r) {
  const h = loadHistory();
  h.push({ t: Date.now(), kind: "word", text: r.text, overall: r.overall, issues: issueTuples(r) });
  store.set("pl-history", JSON.stringify(h.slice(-100)));
  recordAttempt(r);
  renderHistory();
}

export function renderHistory() {
  const h = loadHistory();
  const last = h[h.length - 1], prev = h[h.length - 2];
  $("#progSub").textContent = !h.length ? "Your scores are saved in this browser after each analysis."
    : `${h.length} session${h.length > 1 ? "s" : ""} · last score ${Math.round(last.overall)}` + (prev ? ` (${last.overall >= prev.overall ? "▲" : "▼"} ${Math.abs(Math.round(last.overall - prev.overall))} vs previous)` : "");
  $("#histRows").innerHTML = h.length
    ? h.slice(-12).reverse().map((e) => `<tr><td>${new Date(e.t).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</td><td>${esc(e.text)}</td><td class="num">${Math.round(e.overall)}</td><td class="num">${e.clear != null ? `${e.clear}/${e.total}` : "—"}</td></tr>`).join("")
    : `<tr><td colspan="4" class="empty">No sessions yet.</td></tr>`;
  const svg = $("#progChart"), pts = h.slice(-20), W = 640, H = 200, P = 30;
  const X = (i) => P + (pts.length < 2 ? (W - 2 * P) / 2 : (i / (pts.length - 1)) * (W - 2 * P)), Y = (v) => H - P - (v / 100) * (H - 2 * P);
  let s = [0, 50, 80, 100].map((v) => `<line x1="${P}" x2="${W - 10}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${P - 6}" y="${Y(v) + 4}" font-size="11" text-anchor="end" fill="var(--muted)">${v}</text>`).join("");
  if (pts.length) {
    const line = pts.map((e, i) => `${X(i)},${Y(e.overall)}`).join(" ");
    s += `<polygon points="${X(0)},${Y(0)} ${line} ${X(pts.length - 1)},${Y(0)}" fill="var(--accent)" fill-opacity=".1"/><polyline points="${line}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round"/>`;
    s += pts.map((e, i) => `<circle cx="${X(i)}" cy="${Y(e.overall)}" r="${i === pts.length - 1 ? 5 : 3.5}" fill="var(--accent)"><title>${Math.round(e.overall)}</title></circle>`).join("");
  } else s += `<text x="${W / 2}" y="${H / 2}" text-anchor="middle" font-size="13" fill="var(--muted)">Your score history appears here</text>`;
  svg.innerHTML = s;
}

export function initHistory() {
  $("#clearHist").addEventListener("click", () => { store.set("pl-history", "[]"); renderHistory(); renderDrills(); toast("History cleared"); });
}
