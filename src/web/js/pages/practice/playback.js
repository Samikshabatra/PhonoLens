/* Playback of the learner's own recording, with playheads on the canvases. */
import { $ } from "../../core/dom.js";
import { S, SR, dur } from "../../core/state.js";
import { stopSay } from "../../core/tts.js";
import { drawWave } from "./canvas.js";

let pctx = null;

export function stopPlay() {
  if (S.play) { const p = S.play; S.play = null; try { p.src.onended = null; p.src.stop(); } catch (e) {} cancelAnimationFrame(p.raf); }
  $("#playBtn").textContent = "▶"; $("#playBtn").setAttribute("aria-label", "Play your recording");
  ["#ph1", "#ph2"].forEach((s) => ($(s).style.display = "none"));
  drawWave();
}

export function playRange(from = 0, to = dur(), onEnd) {
  if (!S.audio) return;
  stopPlay(); stopSay();
  pctx = pctx || new AudioContext();
  const b = pctx.createBuffer(1, S.audio.length, SR); b.copyToChannel(S.audio, 0);
  const src = pctx.createBufferSource(); src.buffer = b; src.connect(pctx.destination);
  src.start(0, from, Math.max(0.05, to - from));
  const st = { src, t0: pctx.currentTime, raf: 0 }; S.play = st;
  $("#playBtn").textContent = "❚❚"; $("#playBtn").setAttribute("aria-label", "Pause");
  src.onended = () => { if (S.play === st) { stopPlay(); onEnd && onEnd(); } };
  const tick = () => {
    if (S.play !== st) return;
    const t = from + (pctx.currentTime - st.t0), f = Math.min(1, t / dur());
    ["#ph1", "#ph2"].forEach((s) => { const el = $(s); el.style.display = "block"; el.style.left = `${f * 100}%`; });
    drawWave(f); st.raf = requestAnimationFrame(tick);
  };
  tick();
}

export function initPlayback() {
  $("#playBtn").addEventListener("click", () => (S.play ? stopPlay() : playRange()));
  const seek = (e) => { if (!S.audio) return; const r = e.currentTarget.getBoundingClientRect(); playRange(((e.clientX - r.left) / r.width) * dur()); };
  ["#spec", "#pitch", "#wave"].forEach((s) => $(s).addEventListener("click", seek));
}
