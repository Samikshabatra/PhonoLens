import { test } from "node:test";
import assert from "node:assert";
import { findDropouts } from "../js/core/audiocheck.js";

const SR = 16000;
const tone = (sec) => Float32Array.from({ length: Math.round(sec * SR) }, (_, i) => 0.2 * Math.sin((2 * Math.PI * 200 * i) / SR));
const zeros = (sec) => new Float32Array(Math.round(sec * SR));
const join = (...parts) => { const out = new Float32Array(parts.reduce((a, p) => a + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };

test("a 300 ms hole of exact silence inside speech is found", () => {
  const d = findDropouts(join(tone(1), zeros(0.3), tone(1)), SR);
  assert.strictEqual(d.length, 1);
  assert.ok(Math.abs(d[0].start - 1) < 0.01 && Math.abs(d[0].ms - 300) < 5);
});

test("silence at the very start or end is not a dropout", () => {
  assert.deepStrictEqual(findDropouts(join(zeros(0.5), tone(1), zeros(0.5)), SR), []);
});

test("a noise gate closing after the voice went quiet is not a dropout", () => {
  const fade = Float32Array.from({ length: SR * 0.1 }, (_, i) => 0.2 * (1 - i / (SR * 0.1)) ** 3 * Math.sin((2 * Math.PI * 200 * i) / SR));
  const quietTail = Float32Array.from({ length: SR * 0.05 }, () => (Math.random() - 0.5) * 1e-3);
  assert.deepStrictEqual(findDropouts(join(tone(1), fade, quietTail, zeros(0.4), tone(1)), SR), []);
});

test("short gaps and quiet (non-zero) pauses are ignored", () => {
  const quiet = Float32Array.from({ length: SR * 0.4 }, () => (Math.random() - 0.5) * 1e-3);
  assert.deepStrictEqual(findDropouts(join(tone(1), zeros(0.03), tone(0.5), quiet, tone(0.5)), SR), []);
});
