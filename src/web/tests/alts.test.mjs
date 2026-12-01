import { test } from "node:test";
import assert from "node:assert";
import { altsForWord } from "../js/core/text.js";

const often = { text: "often", alts: ["AO1 F AH0 N", "AO1 F T AH0 N"] };

test("retrying the pack word itself keeps its accepted pronunciations", () => {
  assert.deepStrictEqual(altsForWord(often, "often"), often.alts);
  assert.deepStrictEqual(altsForWord(often, "Often"), often.alts);
});

test("other words, sentence items and plain strings have none", () => {
  assert.strictEqual(altsForWord(often, "vest"), undefined);
  assert.strictEqual(altsForWord({ text: "I often walk." }, "often"), undefined);
  assert.strictEqual(altsForWord("The thin vest", "vest"), undefined);
  assert.strictEqual(altsForWord(null, "often"), undefined);
});
