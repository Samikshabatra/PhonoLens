/* Interview Coach page: pick a question, (optionally) prepare for 15 s, answer aloud for up to
   two minutes, then get pace, pauses, filler words, voice variety and the least clear words.
   Answer history is kept in this browser (pl-interview). */
import { $, esc, fmtT, store, toast } from "../../core/dom.js";
import { postSpeak } from "../../core/api.js";
import { decodeFile, isRecording, startRec, stopRec } from "../../core/recorder.js";
import { transcriptTokens } from "../../core/speak.js";
import { startSet } from "../practice/packs.js";
import { warnIfDropouts } from "../practice/practice.js";

const MAX_SEC = 120, PREP_SEC = 15, HIST_KEY = "pl-interview";
const VERDICT = { good: "Good", ok: "Okay", work: "Work on this", unknown: "Not sure" };
let DATA = null, loaded = null, prompt = null, prepTimer = null;

const load = (k, d) => { try { return JSON.parse(store.get(k)) ?? d; } catch (e) { return d; } };
const question = () => (prompt && prompt.id === "own" ? $("#ivOwn").value.trim() || "Your own question" : prompt ? prompt.title : "");

/* Load data/interview.json once; a failed load is forgotten so the next visit (or Retry) tries again. */
async function ensureData() {
  if (!loaded) loaded = fetch("data/interview.json").then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then((d) => { DATA = d; }).catch((e) => { loaded = null; throw e; });
  await loaded;
}

function renderList() {
  $("#ivList").innerHTML = DATA.prompts.map((p) =>
    `<button class="rd-item${prompt && prompt.id === p.id ? " on" : ""}" data-prompt="${esc(p.id)}"><b>${esc(p.title)}</b><span>${esc(p.group)}</span></button>`).join("");
}

function choose(p) {
  prompt = p;
  $("#ivGroup").textContent = p.group;
  $("#ivQ").textContent = p.title;
  $("#ivHint").textContent = p.hint;
  $("#ivOwnBox").hidden = p.id !== "own";
  $("#ivReport").hidden = true;
  renderList();
}

function micState(state, label, sub) {
  const m = $("#ivMic"); m.classList.remove("listening", "live", "waiting"); if (state) m.classList.add(state);
  $("#ivLabel").textContent = label; m.setAttribute("aria-label", label);
  if (sub) $("#ivSub").textContent = sub;
}

function metricCard(name, value, m) {
  return `<div class="iv-m ${esc(m.verdict)}">
    <div class="iv-mh"><span>${esc(name)}</span><em>${esc(VERDICT[m.verdict] || "")}</em></div>
    <b>${value}</b>
    <p>${esc(m.label)}</p>
    <p class="sub">${esc(m.tip)}</p>
  </div>`;
}

function renderReport(r) {
  const m = r.metrics;
  $("#ivRepMeta").textContent = `${question()} · ${r.words} words in ${fmtT(r.speaking_seconds)}`;
  $("#ivMetrics").innerHTML = [
    metricCard("Pace", `${m.pace.value} <small>words / min</small>`, m.pace),
    metricCard("Pauses", `${m.pauses.long} <small>long pause${m.pauses.long === 1 ? "" : "s"}</small>`, m.pauses),
    metricCard("Filler words", `${m.fillers.count} <small>${m.fillers.per_min} / min</small>`, m.fillers),
    metricCard("Voice variety", m.variety.value == null ? "—" : `${m.variety.value} <small>semitones</small>`, m.variety),
  ].join("");
  const cw = m.clarity.words;
  $("#ivClear").innerHTML = `<div class="iv-mh"><span>Clarity</span><em class="${esc(m.clarity.verdict)}">${esc(VERDICT[m.clarity.verdict])}</em></div>
    <p>${esc(m.clarity.label)}</p>` + (cw.length ? `<ul class="iv-words">${cw.map((w) =>
      `<li><b>${esc(w.word)}</b> <span class="rs">say “${esc(w.respell || w.word)}”${w.heard_respell ? `, not “${esc(w.heard_respell)}”` : ""}</span>${w.tip ? `<span class="sub">${esc(w.tip)}</span>` : ""}</li>`).join("")}</ul>
      <button class="btn ghost sm" id="ivPractise">Practise these ${cw.length} word${cw.length > 1 ? "s" : ""}</button>` : "");
  const pr = $("#ivPractise");
  if (pr) pr.onclick = () => startSet({ id: "interview-words", title: "Words from your answer", hint: "One word at a time", kind: "words", items: cw.map((w) => ({ text: w.word })) });
  $("#ivTranscript").innerHTML = transcriptTokens(r.transcript, r.pauses).map((t) =>
    `<span class="tw ${esc(t.kind)}">${esc(t.text)}</span>${t.pause != null ? `<span class="hes long" title="Pause of ${t.pause} s"></span>` : ""}`).join(" ");
  $("#ivCaveat").textContent = r.caveat || "";
  $("#ivReport").hidden = false;
}

function renderHistory() {
  const h = load(HIST_KEY, []);
  $("#ivHist").innerHTML = h.length
    ? h.slice(-10).reverse().map((e) => `<tr><td>${new Date(e.t).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</td><td>${esc(e.q)}</td><td class="num">${e.wpm}</td><td class="num">${e.fpm}</td><td class="num">${e.long}</td></tr>`).join("")
    : `<tr><td colspan="5" class="empty">No answers yet. Choose a question and tap Start answering.</td></tr>`;
}

async function analyse(samples, label) {
  $("#ivStatus").className = "sub analyzing";
  $("#ivStatus").textContent = `Listening back to your answer${label ? ` (${label})` : ""}… this takes about 10–20 seconds.`;
  try {
    const r = await postSpeak(samples, prompt.id, question());
    renderReport(r);
    const h = load(HIST_KEY, []);
    h.push({ t: Date.now(), q: question(), wpm: r.metrics.pace.value, fpm: r.metrics.fillers.per_min, long: r.metrics.pauses.long });
    store.set(HIST_KEY, JSON.stringify(h.slice(-50)));
    renderHistory();
    $("#ivStatus").className = "sub"; $("#ivStatus").textContent = "Done. Your report is below.";
    $("#ivReport").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (e) {
    $("#ivStatus").className = "sub"; $("#ivStatus").textContent = String(e.message || e);
    toast(String(e.message || e), true);
  }
}

function cancelPrep() { clearInterval(prepTimer); prepTimer = null; }

async function record() {
  const ok = await startRec({
    maxSec: MAX_SEC, minSec: 3, endSilenceMs: 6000, noSpeechMs: 15000,
    onTick: (_, speaking, t) => { $("#ivTime").textContent = fmtT(t); },
    onSpeaking: () => micState("live", "Tap when you finish"),
    onNoSpeech: () => toast("We didn't hear you start. Check your microphone and try again.", true),
    onDone: (samples, why) => {
      micState(null, "Start answering", "Answer in your own words, in up to two minutes. Tap again when you finish.");
      if (why === "short") toast("That was too short. Answer in a few sentences.", true);
      if (!samples) return;
      warnIfDropouts(samples);
      analyse(samples);
    },
  });
  if (ok) micState("listening", "Listening… start your answer", "It stops by itself after 6 seconds of silence.");
}

function toggle() {
  if (!prompt) return;
  if (prepTimer) { cancelPrep(); record(); return; }          // skip the rest of the preparation
  if (isRecording()) { stopRec(); return; }
  if (prompt.id === "own" && !$("#ivOwn").value.trim()) { toast("Type your question first.", true); $("#ivOwn").focus(); return; }
  $("#ivReport").hidden = true;
  if (!$("#ivPrep").checked) { record(); return; }
  let left = PREP_SEC;
  micState("waiting", `Get ready… ${left}`, "Think of 2–3 points. Tap to start now.");
  prepTimer = setInterval(() => {
    left -= 1;
    if (left > 0) { $("#ivLabel").textContent = `Get ready… ${left}`; return; }
    cancelPrep(); record();
  }, 1000);
}

export async function showInterview() {
  try { await ensureData(); }
  catch (e) {
    $("#ivList").innerHTML = `<p class="sub">The questions could not be loaded. Check that the PhonoLens server is running, then <button class="linkbtn" id="ivRetry">try again</button>.</p>`;
    $("#ivRetry").onclick = showInterview;
    return;
  }
  if (!prompt) choose(DATA.prompts[0]); else renderList();
  renderHistory();
}

export function initInterview() {
  $("#ivList").addEventListener("click", (e) => {
    const b = e.target.closest("[data-prompt]"); if (!b || isRecording() || prepTimer) return;
    choose(DATA.prompts.find((p) => p.id === b.dataset.prompt));
    if (prompt.id === "own") $("#ivOwn").focus();
  });
  $("#ivMic").addEventListener("click", toggle);
  $("#ivAgain").addEventListener("click", () => { window.scrollTo({ top: 0, behavior: "smooth" }); toggle(); });
  $("#ivFile").addEventListener("change", async (e) => {
    const f = e.target.files[0]; e.target.value = ""; if (!f || !prompt) return;
    try { analyse(await decodeFile(f), f.name); } catch (err) { toast("This file could not be read as audio.", true); }
  });
  window.addEventListener("hashchange", () => { if (prepTimer) { cancelPrep(); micState(null, "Start answering"); } });
}
