/* PhonoLens web app entry: theme, decoration, navigation, and page start-up.
   Talks to the FastAPI backend: /health /prompts /norms /pronounce /tts /analyze /reading /speak /feedback. */
import { $, css, fit, store } from "./core/dom.js";
import { getHealth } from "./core/api.js";
import { onRoute, route, startRouter } from "./core/router.js";
import { redrawAll } from "./pages/practice/canvas.js";
import { initDetails } from "./pages/practice/details.js";
import { initDrills, renderDrills } from "./pages/practice/drillsUI.js";
import { initHistory, renderHistory } from "./pages/practice/history.js";
import { initPlayback } from "./pages/practice/playback.js";
import { bootPractice, initPractice } from "./pages/practice/practice.js";
import { initReference } from "./pages/practice/reference.js";
import { initRetry } from "./pages/practice/wordRetry.js";
import { initPacks, loadPacks } from "./pages/practice/packs.js";
import { initResults, renderFocus, renderResult } from "./pages/practice/results.js";
import { getView, setView } from "./core/view.js";
import { initPlan, renderPlan } from "./pages/plan/plan.js";
import { renderWelcome } from "./pages/practice/welcome.js";
import { initReading, showReading } from "./pages/reading/reading.js";
import { initInterview, showInterview } from "./pages/interview/interview.js";

function applyView(v) {
  const view = setView(v);
  document.querySelectorAll(".viewsw button").forEach((b) => { const on = b.dataset.view === view; b.classList.toggle("on", on); b.setAttribute("aria-checked", on); });
  renderResult(); redrawAll();
}

function applyTheme(t) {
  if (t === "dark") document.documentElement.dataset.theme = "dark"; else delete document.documentElement.dataset.theme;
  store.set("pl-theme", t); drawDecor(); redrawAll(); renderFocus();
}

/* Title and one-line purpose shown in the page header for each tab. */
const PAGES = {
  practice: ["Home", "Listen, say it, and see exactly which sounds to fix. Judged against Indian English, not an American accent."],
  sets: ["Practice library", "Ready-made sets: real-life sentences, commonly mispronounced words, sound drills, and your own script."],
  plan: ["My plan", "Your five minutes for today and how your scores are moving."],
  reading: ["Reading", "Read a passage aloud and see your words correct per minute, missed words and pauses."],
  interview: ["Interview coach", "Answer a question aloud and get feedback on pace, pauses, filler words, voice and clarity."],
};

function showPageHeader(name) {
  const [t, d] = PAGES[name] || PAGES.practice;
  $("#pageTitle").textContent = t; $("#pageDesc").textContent = d;
  document.body.dataset.route = name;
  document.title = name === "practice" ? "PhonoLens" : `${t} · PhonoLens`;
}

function drawDecor() {
  const sc = $("#sidewaves"); const s = fit(sc);
  s.x.clearRect(0, 0, s.w, s.h); s.x.strokeStyle = css("--accent2"); s.x.lineWidth = 0.7;
  for (let k = 0; k < 22; k++) {
    s.x.globalAlpha = 0.12 + k / 70; s.x.beginPath();
    for (let y = 0; y <= s.h; y += 4) { const u = y / s.h; const X = 20 + u * 90 + Math.sin(u * 6 + k * 0.25) * 40 * u + k * 2.5; y ? s.x.lineTo(X, y) : s.x.moveTo(X, y); }
    s.x.stroke();
  }
  s.x.globalAlpha = 1;
}

async function boot() {
  applyTheme(store.get("pl-theme") === "dark" ? "dark" : "light");
  $("#modeBtn").addEventListener("click", () => applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"));
  document.querySelectorAll(".viewsw button").forEach((b) => b.addEventListener("click", () => applyView(b.dataset.view)));
  applyView(getView());
  initPractice(); initReference(); initRetry(); initPacks(); loadPacks(); initPlan(); initReading(); initInterview(); initResults(); initPlayback(); initDrills(); initHistory(); initDetails();
  document.addEventListener("click", (e) => { const n = e.target.closest("[data-nav]"); if (n) route(n.dataset.nav); });
  Object.keys(PAGES).forEach((name) => onRoute(name, () => { showPageHeader(name); window.scrollTo(0, 0); }));
  onRoute("practice", () => { renderWelcome(); requestAnimationFrame(redrawAll); });
  onRoute("sets", renderDrills);
  onRoute("plan", () => { renderHistory(); renderPlan(); });
  onRoute("reading", showReading);
  onRoute("interview", showInterview);
  startRouter();
  let rt; window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { drawDecor(); redrawAll(); }, 120); });
  const st = $("#status"), stt = $("#statusText");
  try { const h = await getHealth(); st.classList.add("ready"); stt.textContent = `Model ready · ${h.device === "cuda" ? "GPU" : "CPU"}`; }
  catch (e) { st.classList.add("down"); stt.textContent = "Server not reachable"; }
  bootPractice();
}

boot();
