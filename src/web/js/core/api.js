/* Thin client for the FastAPI backend. */
import { SR } from "./state.js";

const getJson = async (url) => (await fetch(url)).json();

export const getHealth = () => getJson("/health");
export const getPrompts = async () => (await getJson("/prompts")).prompts;
export const getNorms = async () => (await getJson("/norms")).vowels || {};
export const getPronounce = async (text) => (await getJson(`/pronounce?${new URLSearchParams({ text })}`)).words || [];
export const ttsUrl = (text, rate, voice) => `/tts?${new URLSearchParams({ text, rate, voice })}`;

/* POST 16 kHz samples (Float32Array) for analysis; throws Error(message) on failure. */
export async function postAnalyze(samples, text, alts) {
  const fd = new FormData();
  fd.append("audio", wav16(samples), "recording.wav"); fd.append("text", text);
  if (alts && alts.length) fd.append("alts", JSON.stringify(alts));
  const r = await fetch("/analyze", { method: "POST", body: fd });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.detail || `The server returned an error (${r.status}).`);
  return j;
}

/* Reading fluency report for a passage read aloud. Throws Error(message) on failure. */
export async function postReading(samples, text, level) {
  const fd = new FormData();
  fd.append("audio", wav16(samples), "reading.wav"); fd.append("text", text); fd.append("level", level || "");
  const r = await fetch("/reading", { method: "POST", body: fd });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.detail || `The server returned an error (${r.status}).`);
  return j;
}

/* Interview Coach report for a spoken answer (transcribed on the server, audio not kept). */
export async function postSpeak(samples, prompt, question) {
  const fd = new FormData();
  fd.append("audio", wav16(samples), "answer.wav"); fd.append("prompt", prompt || ""); fd.append("question", question || "");
  const r = await fetch("/speak", { method: "POST", body: fd });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.detail || `The server returned an error (${r.status}).`);
  return j;
}

/* "This seems wrong" report: the verdict only, never audio. Throws Error(message) on failure. */
export async function postFeedback(report) {
  const r = await fetch("/feedback", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(report) });
  if (!r.ok) throw new Error(`The report could not be saved (${r.status}).`);
}

/* 16-bit PCM WAV blob from float samples at 16 kHz. */
export function wav16(data) {
  const n = data.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); w(8, "WAVE"); w(12, "fmt "); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, SR, true); v.setUint32(28, SR * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) { const s = Math.max(-1, Math.min(1, data[i])); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
  return new Blob([buf], { type: "audio/wav" });
}
