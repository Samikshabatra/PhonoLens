import { test } from "node:test";
import assert from "node:assert";
import { transcriptTokens } from "../js/core/speak.js";

const W = (word, kind = "word") => ({ word, kind, start: 0, end: 0 });

test("tokens keep word kinds and put long pauses after the right word", () => {
  const t = [W("Um", "filler"), W("I"), W("basically", "phrase"), W("built"), W("it.")];
  const out = transcriptTokens(t, [{ after: 1, seconds: 0.8, long: false }, { after: 3, seconds: 2.4, long: true }]);
  assert.deepStrictEqual(out.map((x) => [x.text, x.kind, x.pause]),
    [["Um", "filler", null], ["I", "word", null], ["basically", "phrase", null], ["built", "word", 2.4], ["it.", "word", null]]);
});

test("empty transcript gives no tokens", () => {
  assert.deepStrictEqual(transcriptTokens([], []), []);
  assert.deepStrictEqual(transcriptTokens(undefined, undefined), []);
});
