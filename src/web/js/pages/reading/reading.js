/* Reading page: pick a passage by level, read it aloud, get words correct per minute,
   misread / skipped words and pauses. Reading history is kept in this browser (pl-reading). */
import { $, $$, esc, fmtT, store, toast } from "../../core/dom.js";
import { postReading } from "../../core/api.js";
import { decodeFile, isRecording, startRec, stopRec } from "../../core/recorder.js";
import { splitWordsForDisplay } from "../../core/text.js";
import { startSet } from "../practice/packs.js";
import { warnIfDropouts } from "../practice/practice.js";

const MAX_SEC = 150, HIST_KEY = "pl-reading";
const BAND_TEXT = { on_track: "On track for this level", building: "Building fluency", needs_support: "Needs more practice" };
let DATA = null, level = "6-8", passage = null, last = null, loaded = null;

const load = (k, d) => { try { return JSON.parse(store.get(k)) ?? d; } catch (e) { return d; } };

/* Load data/passages.json once; a failed load is forgotten so the next visit (or Retry) tries again. */
async function ensureData() {
  if (!loaded) loaded = fetch("data/passages.json").then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then((d) => { DATA = d; }).catch((e) => { loaded = null; throw e; });
  await loaded;
}

function renderLevels() {
  $("#rdLevels").innerHTML = DATA.levels.map((l) =>
    `<button role="radio" data-level="${esc(l.id)}" class="${l.id === level ? "on" : ""}" aria-checked="${l.id === level}">${esc(l.title)}</button>`).join("");
  $("#rdList").innerHTML = DATA.passages.filter((p) => p.level === level).map((p) =>
    `<button class="rd-item${passage && passage.id === p.id ? " on" : ""}" data-passage="${esc(p.id)}"><b>${esc(p.title)}</b><span>${p.text.split(/\s+/).length} words</span></button>`).join("");
}

function choose(p) {
  passage = p; last = null;
  $("#rdTitle").textContent = p.title;
  const lv = DATA.levels.find((l) => l.id === p.level);
  $("#rdMeta").textContent = `${lv ? lv.title + " · " : ""}${p.text.split(/\s+/).length} words`;
  renderText(null);
  $("#rdReport").hidden = true;
  renderLevels();
}

/* The passage, with each word coloured by the report (if any) and pause marks between words. */
function renderText(report) {
  const tokens = splitWordsForDisplay(passage.text);
  let wi = 0;
  const pauseAfter = new Map();
  if (report) {
    report.summary.hesitations.forEach((h) => pauseAfter.set(h.after, ["hes", h.seconds]));
    report.summary.long_pauses.forEach((h) => pauseAfter.set(h.after, ["hes long", h.seconds]));
  }
  $("#rdText").innerHTML = tokens.map((t) => {
    if (!t.word) return esc(t.text);
    const w = report && report.words[wi], i = wi++;
    const cls = w ? `rw ${w.status}` : "rw";
    const mark = pauseAfter.has(i) ? `<span class="${pauseAfter.get(i)[0]}" title="Pause of ${pauseAfter.get(i)[1]} s"></span>` : "";
    return `<span class="${cls}">${esc(t.text)}</span>${mark}`;
  }).join("");
}

function renderReport(r) {
  const s = r.summary;
  $("#rdWcpm").textContent = s.wcpm;
  $("#rdBand").textContent = r.band ? BAND_TEXT[r.band] : "";
  $("#rdBand").className = `rd-band ${r.band || ""}`;
  $("#rdAcc").textContent = `${s.accuracy}%`;
  $("#rdSecs").textContent = `${s.reading_seconds} seconds`;
  const nr = s.words - s.reached;
  $("#rdPauses").textContent = [
    s.hesitations.length + s.long_pauses.length ? `${s.hesitations.length + s.long_pauses.length} pause${s.hesitations.length + s.long_pauses.length > 1 ? "s" : ""} in the middle of the passage` : "No long pauses",
    nr ? `${nr} word${nr > 1 ? "s" : ""} not reached` : "",
  ].filter(Boolean).join(", ") + ".";
  const missed = [...new Set(r.words.filter((w) => w.status === "misread" || w.status === "skipped").map((w) => w.word.replace(/^'+|'+$/g, "")))];
  $("#rdPractise").hidden = !missed.length;
  $("#rdPractise").textContent = `Practise the ${missed.length} missed word${missed.length > 1 ? "s" : ""}`;
  $("#rdPractise").onclick = () => startSet({ id: "reading-words", title: "Words from your reading", hint: "One word at a time", kind: "words", items: missed.map((w) => ({ text: w })) });
  $("#rdReport").hidden = false;
  renderText(r);
}

function renderHistory() {
  const h = load(HIST_KEY, []);
  $("#rdHist").innerHTML = h.length
    ? h.slice(-10).reverse().map((e) => `<tr><td>${new Date(e.t).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</td><td>${esc(e.title)}</td><td class="num">${e.wcpm}</td><td class="num">${e.accuracy}%</td></tr>`).join("")
    : `<tr><td colspan="4" class="empty">No readings yet. Choose a passage and tap Start reading.</td></tr>`;
}

async function analyse(samples, label) {
  $("#rdStatus").className = "sub analyzing"; $("#rdStatus").textContent = `Checking your reading${label ? ` (${label})` : ""}…`;
  try {
    const r = await postReading(samples, passage.text, passage.level);
    last = r;
    renderReport(r);
    const h = load(HIST_KEY, []);
    h.push({ t: Date.now(), title: passage.title, level: passage.level, wcpm: r.summary.wcpm, accuracy: r.summary.accuracy });
    store.set(HIST_KEY, JSON.stringify(h.slice(-50)));
    renderHistory();
    $("#rdStatus").className = "sub"; $("#rdStatus").textContent = "Done. Your words are coloured in the passage above.";
    $("#rdReport").scrollIntoView({ behavior: "smooth", block: "nearest" });
  } catch (e) {
    $("#rdStatus").className = "sub"; $("#rdStatus").textContent = String(e.message || e);
    toast(String(e.message || e), true);
  }
}

function micState(state, label) {
  const m = $("#rdMic"); m.classList.remove("listening", "live"); if (state) m.classList.add(state);
  $("#rdLabel").textContent = label; m.setAttribute("aria-label", label);
}

async function toggleRecording() {
  if (!passage) return;
  if (isRecording()) { stopRec(); return; }
  renderText(null); $("#rdReport").hidden = true;
  const ok = await startRec({
    maxSec: MAX_SEC, minSec: 1, endSilenceMs: 4000, noSpeechMs: 10000,
    onTick: (_, speaking, t) => { $("#rdTime").textContent = fmtT(t); },
    onSpeaking: () => micState("live", "Tap when you finish"),
    onNoSpeech: () => toast("We didn't hear you start reading. Check your microphone and try again.", true),
    onDone: (samples, why) => {
      micState(null, "Start reading");
      if (why === "short") toast("That was too short. Read the whole passage.", true);
      if (!samples) return;
      warnIfDropouts(samples);
      analyse(samples);
    },
  });
  if (ok) micState("listening", "Listening… start reading");
}

export async function showReading() {
  try { await ensureData(); }
  catch (e) {
    $("#rdList").innerHTML = `<p class="sub">The passages could not be loaded. Check that the PhonoLens server is running, then <button class="linkbtn" id="rdRetry">try again</button>.</p>`;
    $("#rdRetry").onclick = showReading;
    return;
  }
  if (!passage) choose(DATA.passages.find((p) => p.level === level));
  else renderLevels();
  renderHistory();
}

export function initReading() {
  $("#rdLevels").addEventListener("click", (e) => {
    const b = e.target.closest("[data-level]"); if (!b) return;
    level = b.dataset.level;
    choose(DATA.passages.find((p) => p.level === level));
  });
  $("#rdList").addEventListener("click", (e) => { const b = e.target.closest("[data-passage]"); if (b) choose(DATA.passages.find((p) => p.id === b.dataset.passage)); });
  $("#rdOwnGo").addEventListener("click", () => {
    const text = $("#rdOwn").value.trim();
    if (!/[A-Za-z]/.test(text)) { toast("Paste a paragraph in English first.", true); return; }
    choose({ id: "own", level, title: "Your passage", text });
  });
  $("#rdMic").addEventListener("click", toggleRecording);
  $("#rdAgain").addEventListener("click", () => { $("#rdReport").hidden = true; renderText(null); window.scrollTo({ top: 0, behavior: "smooth" }); toggleRecording(); });
  $("#rdFile").addEventListener("change", async (e) => {
    const f = e.target.files[0]; e.target.value = ""; if (!f || !passage) return;
    try { analyse(await decodeFile(f), f.name); } catch (err) { toast("This file could not be read as audio.", true); }
  });
}
