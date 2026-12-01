/* Spaced repetition and the daily plan (no DOM; unit-tested with node --test).

   State: { key: { box 1..5, due "YYYY-MM-DD", last "YYYY-MM-DD", mastered? } }
   Keys:  a sound ("v", "θ"), "stress:<word>", "extra:<sound>", or "word:<word>" (single-word practice).
   A missed key goes to box 1. A clean attempt moves it up one box, at most once a day.
   Review gaps per box: 1, 2, 4, 7, 14 days. A clean attempt in box 5 masters it. */

export const INTERVALS = [1, 2, 4, 7, 14];
const MAX_SOUND_ITEMS = 2, PLAN_SIZE = 5;

const dayNum = (d) => Math.floor(Date.parse(`${d}T00:00:00Z`) / 86400000);
export function addDays(d, n) { return new Date((dayNum(d) + n) * 86400000).toISOString().slice(0, 10); }
export const todayStr = () => { const t = new Date(); return new Date(t.getTime() - t.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

/* What one analysed attempt says about each key: true = clean, false = missed. */
export function observe(result) {
  const out = {};
  for (const p of (result && result.phones) || []) {
    const fine = p.status === "correct" || p.status === "variant";
    out[p.expected] = (out[p.expected] ?? true) && fine;
  }
  const words = (result && result.words) || [];
  for (const w of words) {
    if (w.stress) out[`stress:${w.word.toLowerCase()}`] = !w.stress.flagged;
    for (const e of w.extra || []) out[`extra:${e.phone}`] = false;
  }
  if (words.length === 1) {
    const w = words[0];
    out[`word:${w.word.toLowerCase()}`] = !!w.ok && !(w.stress && w.stress.flagged);
  }
  return out;
}

export function srsUpdate(state, obs, today) {
  const s = { ...state };
  for (const [key, ok] of Object.entries(obs)) {
    const cur = s[key];
    if (!cur) { if (!ok) s[key] = { box: 1, due: addDays(today, INTERVALS[0]), last: today }; continue; }
    if (!ok) { s[key] = { box: 1, due: addDays(today, INTERVALS[0]), last: today }; continue; }
    if (cur.mastered || cur.last === today) continue;           // at most one move up per day
    if (cur.box >= INTERVALS.length) { s[key] = { ...cur, mastered: true, last: today, due: null }; continue; }
    const box = cur.box + 1;
    s[key] = { box, due: addDays(today, INTERVALS[box - 1]), last: today };
  }
  return s;
}

/* The learner disputed today's verdict for `key`: undo a miss recorded today. */
export function forgive(state, key, today) {
  const cur = state[key];
  if (!cur || cur.last !== today || cur.box !== 1) return state;
  const s = { ...state }; delete s[key]; return s;
}

export function dueKeys(state, today) {
  const t = dayNum(today);
  return Object.entries(state)
    .filter(([, v]) => !v.mastered && v.due && dayNum(v.due) <= t)
    .sort(([, a], [, b]) => a.box - b.box || dayNum(a.due) - dayNum(b.due))
    .map(([k]) => k);
}

/* Today's plan: due stress words and sounds first, then one tricky word and one real-life
   sentence. content = { drillFor(sound) -> {title, items[]} | null, words: [{text, alts?}], sentences: [{text}] } */
export function buildPlan(state, today, content) {
  const day = dayNum(today), plan = [];
  let soundKeys = 0;
  for (const key of dueKeys(state, today)) {
    if (plan.length >= PLAN_SIZE - 2 || soundKeys >= MAX_SOUND_ITEMS) break;
    if (key.startsWith("stress:")) {
      const w = key.slice(7);
      plan.push({ text: w, reason: "stress", label: `Stress in “${w}”` }); soundKeys++;
    } else if (key.startsWith("word:")) {
      const w = key.slice(5), item = (content.words || []).find((x) => x.text.toLowerCase() === w);
      plan.push({ ...(item || { text: w }), reason: "word", label: "Word to review" }); soundKeys++;
    } else if (!key.includes(":")) {
      const d = content.drillFor(key); if (!d) continue;
      for (let j = 0; j < 2 && plan.length < PLAN_SIZE - 2; j++)
        plan.push({ text: d.items[(day + j) % d.items.length], reason: "sound", label: `Sound: ${d.title}` });
      soundKeys++;
    }
  }
  const inPlan = new Set(plan.map((x) => x.text.toLowerCase()));
  const words = (content.words || []).filter((w) => !inPlan.has(w.text.toLowerCase()) && !(state[`word:${w.text.toLowerCase()}`] || {}).mastered);
  if (words.length) plan.push({ ...words[day % words.length], reason: "word", label: "Tricky word" });
  const sents = content.sentences || [];
  if (sents.length) plan.push({ ...sents[day % sents.length], reason: "sentence", label: "Real-life sentence" });
  if (plan.length < 3 && sents.length > 1) plan.push({ ...sents[(day + 1) % sents.length], reason: "sentence", label: "Real-life sentence" });
  return plan.slice(0, PLAN_SIZE);
}
