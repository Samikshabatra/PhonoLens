import { test } from "node:test";
import assert from "node:assert";
import { topIssues } from "../js/core/view.js";

test("needs-work first, then almost, max two", () => {
  const ph = [{ status: "almost", score: 70 }, { status: "error", score: 60 }, { status: "error", score: 40 }, { status: "correct", score: 95 }];
  assert.deepStrictEqual(topIssues(ph).map((p) => p.score), [40, 60]);
});

test("almost fills in when there is one error", () => {
  const ph = [{ status: "almost", score: 80 }, { status: "error", score: 60 }, { status: "almost", score: 70 }];
  assert.deepStrictEqual(topIssues(ph).map((p) => p.score), [60, 70]);
});

test("variants and clear sounds are never issues", () => {
  assert.deepStrictEqual(topIssues([{ status: "variant", score: 50 }, { status: "correct", score: 30 }]), []);
});
