import { test } from "node:test";
import assert from "node:assert";
import { homeStats } from "../js/core/stats.js";

const S = (overall, t = 0) => ({ kind: "sentence", overall, t });

test("counts sentences only, averages the last five, keeps the best", () => {
  const h = [S(50), S(60), { kind: "word", overall: 99 }, S(70), S(80), S(90), S(100)];
  assert.deepStrictEqual(homeStats(h, { last: "2026-12-02", count: 3 }, "2026-12-02", "2026-12-01"),
    { sentences: 6, recent: 80, best: 100, streak: 3 });
});

test("a streak that ended before yesterday shows 0", () => {
  assert.strictEqual(homeStats([S(70)], { last: "2026-11-20", count: 9 }, "2026-12-02", "2026-12-01").streak, 0);
  assert.strictEqual(homeStats([S(70)], { last: "2026-12-01", count: 2 }, "2026-12-02", "2026-12-01").streak, 2);
});

test("no history gives null", () => {
  assert.strictEqual(homeStats([], null, "2026-12-02", "2026-12-01"), null);
  assert.strictEqual(homeStats(undefined, undefined, "x", "y"), null);
});
