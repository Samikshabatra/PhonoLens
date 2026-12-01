/* Progress summary for the Home page (no DOM access; unit-tested with node --test). */

/* From pl-history entries and the pl-streak record: sentences practised, average of the last
   five sentence scores, best score, and the current streak (0 if it ended before yesterday).
   null when nothing has been practised yet. */
export function homeStats(history, streak, today, yesterday) {
  const s = (history || []).filter((e) => e && e.kind !== "word" && Number.isFinite(e.overall));
  if (!s.length) return null;
  const last5 = s.slice(-5).map((e) => e.overall);
  const alive = streak && (streak.last === today || streak.last === yesterday);
  return {
    sentences: s.length,
    recent: Math.round(last5.reduce((a, b) => a + b, 0) / last5.length),
    best: Math.round(Math.max(...s.map((e) => e.overall))),
    streak: alive ? streak.count || 0 : 0,
  };
}
