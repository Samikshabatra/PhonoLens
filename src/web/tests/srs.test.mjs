import { test } from "node:test";
import assert from "node:assert";
import { observe, srsUpdate, dueKeys, buildPlan, INTERVALS } from "../js/core/srs.js";

const R = (phones, words = []) => ({ phones, words });
const ph = (expected, status, word = "w") => ({ expected, status, word });

test("observe: one entry per sound; ok only if every occurrence is clear or a variant", () => {
  const o = observe(R([ph("v", "error"), ph("v", "correct"), ph("ɪ", "correct"), ph("eɪ", "variant")]));
  assert.deepStrictEqual(o, { v: false, "ɪ": true, "eɪ": true });
});

test("observe: stress and extra sounds become their own keys", () => {
  const o = observe(R([ph("k", "correct")], [{ word: "Comfortable", stress: { flagged: true }, extra: [] }, { word: "island", stress: null, extra: [{ phone: "s" }] }]));
  assert.strictEqual(o["stress:comfortable"], false);
  assert.strictEqual(o["extra:s"], false);
});

test("a wrong sound enters box 1 and is due tomorrow; fine sounds are not added", () => {
  const s = srsUpdate({}, { v: false, "ɪ": true }, "2026-12-02");
  assert.deepStrictEqual(Object.keys(s), ["v"]);
  assert.strictEqual(s.v.box, 1);
  assert.strictEqual(s.v.due, "2026-12-03");
});

test("clean attempts move up one box per day; a miss sends it back to box 1", () => {
  let s = srsUpdate({}, { v: false }, "2026-12-02");
  s = srsUpdate(s, { v: true }, "2026-12-03");
  assert.strictEqual(s.v.box, 2);
  s = srsUpdate(s, { v: true }, "2026-12-03");           // same day: no second move
  assert.strictEqual(s.v.box, 2);
  assert.strictEqual(s.v.due, "2026-12-05");             // box 2 -> 2 days
  s = srsUpdate(s, { v: false }, "2026-12-05");
  assert.strictEqual(s.v.box, 1);
});

test("after box 5 a clean attempt marks the sound mastered", () => {
  let s = { v: { box: 5, due: "2026-12-02", last: "2026-11-18" } };
  s = srsUpdate(s, { v: true }, "2026-12-02");
  assert.strictEqual(s.v.mastered, true);
  assert.deepStrictEqual(dueKeys(s, "2027-06-01"), []);
  assert.deepStrictEqual(INTERVALS, [1, 2, 4, 7, 14]);
});

test("dueKeys: due today or earlier, lowest box first", () => {
  const s = { a: { box: 3, due: "2026-12-01" }, b: { box: 1, due: "2026-12-02" }, c: { box: 1, due: "2026-12-09" } };
  assert.deepStrictEqual(dueKeys(s, "2026-12-02"), ["b", "a"]);
});

const content = {
  drillFor: (p) => (p === "v" ? { title: "/v/ vs /w/", items: ["Very well.", "The van went west.", "Vote for Vivek."] } : null),
  words: [{ text: "vegetable" }, { text: "often", alts: ["AO1 F AH0 N"] }],
  sentences: [{ text: "Thank you for inviting me." }, { text: "Good morning everyone." }],
};

test("plan: due sounds first, then a tricky word and a real-life sentence, at most five", () => {
  const s = { v: { box: 1, due: "2026-12-02" }, "stress:comfortable": { box: 1, due: "2026-12-01" } };
  const p = buildPlan(s, "2026-12-02", content);
  assert.ok(p.length <= 5 && p.length >= 4);
  assert.deepStrictEqual(p.map((x) => x.reason), ["stress", "sound", "sound", "word", "sentence"].slice(0, p.length));
  assert.strictEqual(p[0].text, "comfortable");
  assert.ok(p.some((x) => x.text === "vegetable" || x.text === "often"));
});

test("forgive: a sound marked wrong today is dropped when the learner disputes it", async () => {
  const { forgive } = await import("../js/core/srs.js");
  let s = srsUpdate({}, { v: false }, "2026-12-02");
  assert.deepStrictEqual(forgive(s, "v", "2026-12-02"), {});
  const old = { v: { box: 3, due: "2026-12-05", last: "2026-12-01" } };
  assert.deepStrictEqual(forgive(old, "v", "2026-12-02"), old);   // not from today: unchanged
});

test("plan for a new learner still has something to do", () => {
  const p = buildPlan({}, "2026-12-02", content);
  assert.ok(p.length >= 3);
});

test("mastered words are skipped for the tricky-word slot", () => {
  const s = { "word:vegetable": { box: 5, mastered: true } };
  const p = buildPlan(s, "2026-12-02", content);
  assert.ok(!p.some((x) => x.text === "vegetable"));
});
