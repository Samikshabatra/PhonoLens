/* My plan: today's five-minute plan from spaced repetition, the sounds to work on, and the
   streak. Everything is stored in this browser (pl-srs, pl-plan, pl-streak). */
import { $, esc, store, toast } from "../../core/dom.js";
import { S } from "../../core/state.js";
import { addDays, buildPlan, forgive, observe, srsUpdate, todayStr } from "../../core/srs.js";
import { getPacks, packsReady, startSet } from "../practice/packs.js";

const SRS_KEY = "pl-srs", PLAN_KEY = "pl-plan", STREAK_KEY = "pl-streak";
const load = (k, d) => { try { return JSON.parse(store.get(k)) ?? d; } catch (e) { return d; } };
const save = (k, v) => store.set(k, JSON.stringify(v));

/* Every analysed attempt (sentence or single word) updates the review list. */
export function recordAttempt(result) {
  save(SRS_KEY, srsUpdate(load(SRS_KEY, {}), observe(result), todayStr()));
}

/* The learner reported a verdict as wrong: don't keep that miss in the review list. */
export function forgiveKey(key) {
  save(SRS_KEY, forgive(load(SRS_KEY, {}), key, todayStr()));
}

function content() {
  const packs = getPacks(), items = (id) => (packs.find((p) => p.id === id) || { items: [] }).items;
  return {
    drillFor: (p) => { const d = window.PLDrills.forPhone(p); return d ? { title: d.title, items: d.items } : null; },
    words: items("mispronounced"),
    sentences: [...items("intro"), ...items("interview"), ...items("presentation"), ...items("calls")],
  };
}

function todaysPlan() {
  const today = todayStr();
  let p = load(PLAN_KEY, null);
  if (!p || p.date !== today || !(p.items || []).length) {
    p = { date: today, items: buildPlan(load(SRS_KEY, {}), today, content()), done: [] };
    if (p.items.length) save(PLAN_KEY, p);
  }
  return p;
}

export function markPlanItemDone(i) {
  const p = todaysPlan();
  if (!p.done.includes(i)) p.done.push(i);
  save(PLAN_KEY, p);
  if (p.done.length === p.items.length) {
    const t = todayStr(), st = load(STREAK_KEY, { last: null, count: 0 });
    if (st.last !== t) {
      save(STREAK_KEY, { last: t, count: st.last === addDays(t, -1) ? st.count + 1 : 1 });
      toast("Today's plan is done. Come back tomorrow for the next one.");
    }
  }
}

function soundName(key) {
  if (key.startsWith("stress:")) return `Stress in “${key.slice(7)}”`;
  if (key.startsWith("extra:")) return `Adding an extra /${key.slice(6)}/ sound`;
  if (key.startsWith("word:")) return `The word “${key.slice(5)}”`;
  const c = window.PLMouth && window.PLMouth.cues(key);
  return c ? c.name : `The /${key}/ sound`;
}

function renderProfile() {
  const s = load(SRS_KEY, {}), today = todayStr();
  const rows = Object.entries(s).filter(([, v]) => !v.mastered).sort(([, a], [, b]) => a.box - b.box).slice(0, 12);
  const mastered = Object.values(s).filter((v) => v.mastered).length;
  $("#profile").innerHTML = rows.length
    ? `<ul class="prof-list">${rows.map(([k, v]) => `<li><span class="pn">${esc(soundName(k))}</span>`
      + `<span class="meter" title="Box ${v.box} of 5">${[1, 2, 3, 4, 5].map((b) => `<i class="${b <= v.box ? "on" : ""}"></i>`).join("")}</span>`
      + `<span class="sub">${v.due && v.due <= today ? "Due today" : v.due ? `Next on ${new Date(v.due + "T00:00").toLocaleDateString([], { day: "numeric", month: "short" })}` : ""}</span></li>`).join("")}</ul>`
      + (mastered ? `<p class="sub">${mastered} mastered so far.</p>` : "")
    : `<p class="empty">Nothing to review yet. Practise a few sentences and the sounds you find hard will appear here.</p>`;
}

export async function renderPlan() {
  await packsReady;
  const p = todaysPlan(), st = load(STREAK_KEY, { last: null, count: 0 });
  const left = p.items.length - p.done.length;
  $("#planSub").textContent = left ? `${left} of ${p.items.length} left. Each one takes about a minute.` : "All done for today. Nice work.";
  const alive = st.last === todayStr() || st.last === addDays(todayStr(), -1);
  $("#streak").innerHTML = alive && st.count ? `<b>${st.count}</b><span>day${st.count > 1 ? "s" : ""} in a row</span>` : "";
  $("#planList").innerHTML = p.items.map((it, i) => {
    const done = p.done.includes(i);
    return `<li class="${done ? "done" : ""}"><button data-plan="${i}"><span class="pl-check" aria-hidden="true">${done ? "✓" : i + 1}</span>`
      + `<span class="pl-body"><span class="pl-label">${esc(it.label)}</span><b>${esc(it.text)}</b></span></button></li>`;
  }).join("");
  $("#planGo").textContent = !left ? "Practise today's plan again" : p.done.length ? "Continue today's plan" : "Start today's plan";
  renderProfile();
}

function start(i) {
  const p = todaysPlan();
  startSet({ id: "plan", title: "Today's plan", hint: "Five minutes", kind: "plan", items: p.items }, i);
}

export function initPlan() {
  $("#planGo").addEventListener("click", () => { const p = todaysPlan(); const i = p.items.findIndex((_, k) => !p.done.includes(k)); start(i < 0 ? 0 : i); });
  $("#planList").addEventListener("click", (e) => { const b = e.target.closest("[data-plan]"); if (b) start(+b.dataset.plan); });
}

/* Called after each analysed sentence on the Practice page. */
export function afterAnalysis() {
  if (S.drill && S.drill.set.id === "plan") markPlanItemDone(S.drill.i);
}
