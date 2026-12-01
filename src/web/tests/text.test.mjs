import { test } from "node:test";
import assert from "node:assert";
import { splitScript } from "../js/core/text.js";

test("splits sentences on punctuation and newlines", () => {
  assert.deepStrictEqual(splitScript("Hello there. How are you?\nFine!"), ["Hello there.", "How are you?", "Fine!"]);
});

test("long pieces are cut at commas or spaces to fit 300 characters", () => {
  const long = "a, ".repeat(200) + "end.";
  const parts = splitScript(long);
  assert.ok(parts.length > 1 && parts.every((s) => s.length <= 300 && s.length > 0));
  const noComma = "word ".repeat(120);
  assert.ok(splitScript(noComma).every((s) => s.length <= 300));
});

test("blank input gives nothing", () => {
  assert.deepStrictEqual(splitScript("   \n\n "), []);
});

test("display tokens keep every character and mark words like the server does", async () => {
  const { splitWordsForDisplay } = await import("../js/core/text.js");
  const t = splitWordsForDisplay("Hi, it's 3 o'clock ' now.");
  assert.strictEqual(t.map((x) => x.text).join(""), "Hi, it's 3 o'clock ' now.");
  assert.deepStrictEqual(t.filter((x) => x.word).map((x) => x.text), ["Hi", "it's", "o'clock", "now"]);
});

test("pieces without letters are dropped", () => {
  assert.deepStrictEqual(splitScript("Hi. ... 123! Bye."), ["Hi.", "Bye."]);
});
