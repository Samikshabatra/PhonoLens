/* Practice page controller: sentence choice, modes, recording, analysis. */
import { $, $$, esc, fmtT, store, toast } from "../../core/dom.js";
import { S, SR, dur } from "../../core/state.js";
import { findDropouts } from "../../core/audiocheck.js";
import { getNorms, getPrompts, postAnalyze } from "../../core/api.js";
import { computePitch, computeSpec } from "../../core/dsp.js";
import { beep, decodeFile, isRecording, startRec, stopRec } from "../../core/recorder.js";
import { currentRoute } from "../../core/router.js";
import { drawLiveWave, drawWave, redrawAll } from "./canvas.js";
import { showTab } from "./details.js";
import { currentAlts, itemText, nextDrillItem, renderDrillBar, renderDrills } from "./drillsUI.js";
import { renderHistory, saveHistory } from "./history.js";
import { stopPlay } from "./playback.js";
import { refreshRef, speakRef, stopRef } from "./reference.js";
import { renderResult, selectFirstIssue } from "./results.js";
import { closeRetry } from "./wordRetry.js";
import { afterAnalysis } from "../plan/plan.js";

const MAX_REC_S = 20;

export const sentence = () => (S.drill ? itemText(S.drill.set.items[S.drill.i]) : ($("#customText").value.trim() || $("#promptSel").value));
export const resultIsCurrent = () => S.result && S.result.text === sentence();

/* ================= modes + voice ================= */
function setMode(m) {
  S.mode = m; store.set("pl-mode", m);
  $$(".modes button").forEach((b) => { const on = b.dataset.mode === m; b.classList.toggle("on", on); b.setAttribute("aria-checked", on); });
  idleMic();
}
function setVoice(v) {
  S.voice = v; store.set("pl-voice", v);
  $$(".voice button").forEach((b) => { const on = b.dataset.voice === v; b.classList.toggle("on", on); b.setAttribute("aria-checked", on); });
}

function micState(state, label, title) {
  const m = $("#recBtn"); m.classList.remove("listening", "live", "waiting"); if (state) m.classList.add(state);
  $("#recLabel").textContent = label; $("#recTitle").textContent = title;
  m.setAttribute("aria-label", label);
}
export function idleMic() {
  if (isRecording() || S.shadowing) return;
  if (S.mode === "shadow") micState(null, "Listen & repeat", "The sentence plays, then it's your turn. Space works too.");
  else micState(null, S.audio ? "Record again" : "Record", "Tap the mic or press Space");
}

/* ================= recording ================= */
async function record() {
  if (isRecording()) return;
  stopPlay(); stopRef(); S.cmpRun++;
  const ok = await startRec({
    maxSec: MAX_REC_S,
    onTick: (levels, speaking, t) => { $("#recTime").textContent = fmtT(t); drawLiveWave(levels, speaking); },
    onSpeaking: () => micState("live", "Recording…", "Stops by itself when you finish"),
    onNoSpeech: () => toast("We didn't hear you speak. Check your microphone and try again.", true),
    onDone: (data, why) => {
      idleMic();
      if (why === "short") toast("That recording was too short. Read the whole sentence.", true);
      if (!data) { drawWave(); return; }
      warnIfDropouts(data);
      setAudio(data, "Recording");
    },
  });
  if (ok) micState("listening", "Listening…", "Start reading. Tap to stop.");
  else idleMic();
}

/* The microphone itself cut out (exact silence mid-recording): tell the learner why the
   result may be off, since the score would otherwise blame their pronunciation. */
export function warnIfDropouts(samples) {
  const d = findDropouts(samples, SR);
  if (!d.length) return false;
  const ms = d.reduce((a, x) => a + x.ms, 0);
  toast(`Your microphone cut out for ${(ms / 1000).toFixed(1)} s during the recording, so some sounds may be marked wrong. `
    + "If you use a Bluetooth headset, try a wired one or the laptop microphone, then record again.", true);
  return true;
}

function shadow() {
  S.shadowing = true;
  micState("waiting", "Listen…", "The correct version is playing. Tap to cancel.");
  speakRef(sentence(), "normal", () => {
    if (!S.shadowing) return;
    S.shadowing = false; beep();
    setTimeout(record, 220);
  });
}

export function micPressed() {
  if (isRecording()) return stopRec();
  if (S.shadowing) { stopRef(); return; }
  if (S.mode === "shadow") shadow(); else record();
}

function setAudio(data, label) {
  S.audio = data; S.result = null; S.sel = -1; S.wsel = null; S.retries = {}; closeRetry();
  $("#recMeta").textContent = `${label === "Recording" ? "Your recording" : label} · ${dur().toFixed(1)} s`;
  $("#recTime").textContent = fmtT(dur());
  $("#playBtn").disabled = false; $("#analyzeBtn").disabled = false;
  S.spec = computeSpec(data); S.pitch = computePitch(data);
  idleMic(); renderResult(); redrawAll();
  analyze();
}

/* ================= analysis ================= */
async function analyze() {
  if (!S.audio) return;
  const meta = $("#recMeta"), btn = $("#analyzeBtn");
  btn.disabled = true; meta.className = "sub analyzing"; meta.textContent = "Analysing every sound…";
  try {
    const j = await postAnalyze(S.audio, sentence(), currentAlts());
    S.result = j;
    selectFirstIssue();
    saveHistory(j);
    if (S.drill) S.drill.scores[S.drill.i] = j.overall;
    afterAnalysis();
    meta.className = "sub"; meta.textContent = `Your recording · ${dur().toFixed(1)} s`;
    renderResult(); redrawAll(); renderDrills();
    const res = $("#results").getBoundingClientRect();
    if (res.top > window.innerHeight * 0.7) $("#results").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (e) {
    S.result = null; meta.className = "sub"; meta.textContent = String(e.message || e);
    toast(String(e.message || e), true); renderResult(); redrawAll();
  } finally { btn.disabled = !S.audio; }
}

/* ================= sentence flow ================= */
function clearAttempt() {
  if (isRecording()) stopRec(true);
  S.shadowing = false; S.cmpRun++;
  S.audio = null; S.result = null; S.spec = null; S.pitch = null; S.sel = -1; S.wsel = null; S.retries = {};
  closeRetry(); stopPlay(); stopRef();
  $("#playBtn").disabled = true; $("#analyzeBtn").disabled = true;
  $("#recMeta").className = "sub"; $("#recMeta").textContent = "Recording stops by itself when you finish speaking.";
  $("#recTime").textContent = "0:00";
  idleMic(); renderResult(); redrawAll();
}

export function sentenceChanged(msg) {
  const had = S.audio || S.result;
  clearAttempt(); refreshRef(); renderDrillBar();
  const pc = $("#practice"); pc.classList.remove("flash"); void pc.offsetWidth; pc.classList.add("flash");
  if (msg) toast(msg); else if (had) toast("New sentence. Listen to it, then record.");
}

export function initPractice() {
  $$(".modes button").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
  $$(".voice button").forEach((b) => b.addEventListener("click", () => setVoice(b.dataset.voice)));
  $("#recBtn").addEventListener("click", micPressed);
  document.addEventListener("keydown", (e) => {
    if (e.code !== "Space" || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (currentRoute() !== "practice") return;
    if (e.target.closest("input, select, textarea, button, label, dialog, [contenteditable]")) return;
    e.preventDefault(); micPressed();
  });
  $("#fileIn").addEventListener("change", async (e) => {
    const f = e.target.files[0]; e.target.value = ""; if (!f) return;
    try { setAudio(await decodeFile(f), f.name); }
    catch (err) { toast("This file could not be read as audio. Try a WAV, MP3, M4A or WebM file.", true); }
  });
  $("#analyzeBtn").addEventListener("click", analyze);
  $("#againBtn").addEventListener("click", () => { clearAttempt(); $("#practice").scrollIntoView({ behavior: "smooth", block: "start" }); micPressed(); });
  $("#nextBtn").addEventListener("click", () => {
    if (S.drill) return nextDrillItem();
    const sel = $("#promptSel");
    if ($("#customText").value.trim()) $("#customText").value = "";
    else sel.selectedIndex = (sel.selectedIndex + 1) % sel.options.length;
    sentenceChanged(`Next sentence: “${sentence()}”`);
  });
  $("#resetBtn").addEventListener("click", () => {
    S.drill = null; $("#customText").value = ""; $("#promptSel").selectedIndex = 0;
    sentenceChanged("Started a new session. Your progress history is kept.");
    showTab("acoustic"); window.scrollTo({ top: 0, behavior: "smooth" });
  });
  let refT; const refSoon = () => { clearTimeout(refT); refT = setTimeout(() => (S.audio || S.result ? sentenceChanged() : refreshRef()), 450); };
  $("#promptSel").addEventListener("change", () => { $("#customText").value = ""; sentenceChanged(); });
  $("#customText").addEventListener("input", refSoon);
  $("#customText").addEventListener("keydown", (e) => { if (e.key === "Enter") { clearTimeout(refT); sentenceChanged(); e.target.blur(); } });
  $("#scoreInfo").addEventListener("click", () => $("#scoreDlg").showModal());
}

/* Data the page needs from the server; runs once at start-up. */
export async function bootPractice() {
  try { const p = await getPrompts(); $("#promptSel").innerHTML = p.map((s) => `<option>${esc(s)}</option>`).join(""); }
  catch (e) { $("#promptSel").innerHTML = "<option>The thin vest was very warm.</option>"; }
  try { S.norms = await getNorms(); } catch (e) { S.norms = {}; }
  setVoice(store.get("pl-voice") === "male" ? "male" : "female");
  setMode(store.get("pl-mode") === "shadow" ? "shadow" : "practice");
  refreshRef(); renderResult(); renderHistory(); renderDrills(); redrawAll();
}
