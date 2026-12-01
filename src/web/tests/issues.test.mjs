import { test } from "node:test";
import assert from "node:assert";
import { rankIssues } from "../js/core/view.js";

const result = {
  phones: [
    { status: "almost", score: 70, word_index: 0 },
    { status: "error", score: 60, word_index: 1 },
    { status: "correct", score: 95, word_index: 2 },
  ],
  words: [
    { word: "a", extra: [], stress: null },
    { word: "island", extra: [{ phone: "s" }], stress: null },
    { word: "comfortable", extra: [], stress: { flagged: true, expected: 0, detected: 1 } },
  ],
};

test("needs-work sounds, then extra sounds, then stress, then almost", () => {
  const r = rankIssues(result);
  assert.deepStrictEqual(r.map((x) => x.type), ["phone", "extra", "stress", "phone"]);
  assert.deepStrictEqual([r[0].i, r[1].wi, r[2].wi, r[3].i], [1, 1, 2, 0]);
});

test("unflagged stress and missing fields are not issues", () => {
  const r = rankIssues({ phones: [], words: [{ word: "x", stress: { flagged: false } }, { word: "y" }] });
  assert.deepStrictEqual(r, []);
});
