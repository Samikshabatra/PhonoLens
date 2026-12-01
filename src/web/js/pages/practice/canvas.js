/* Canvas and SVG drawing for the practice page: waveform, spectrogram, pitch, word bar, vowels. */
import { $, css, esc, fit, hexRgb } from "../../core/dom.js";
import { S, dur } from "../../core/state.js";
import { wordSpans } from "./results.js";

export function drawLiveWave(levels, speaking) {
  const { x, w, h } = fit($("#wave")); x.clearRect(0, 0, w, h);
  const n = Math.floor(w / 5), lv = levels.slice(-n);
  x.fillStyle = speaking ? css("--bad") : css("--ok");
  lv.forEach((m, i) => { const bh = Math.max(2, Math.min(1, m * 2.5) * h); x.fillRect(i * 5, (h - bh) / 2, 3, bh); });
}

export function drawWave(progress = -1) {
  const { x, w, h } = fit($("#wave")); x.clearRect(0, 0, w, h);
  const n = Math.floor(w / 5);
  if (!S.audio) { x.fillStyle = css("--line2"); for (let i = 0; i < n; i++) x.fillRect(i * 5, h / 2 - 1, 3, 2); return; }
  const a = S.audio, step = Math.floor(a.length / n) || 1; let mx = 0.05; const env = [];
  for (let i = 0; i < n; i++) { let m = 0; for (let j = i * step; j < Math.min(a.length, (i + 1) * step); j += 4) m = Math.max(m, Math.abs(a[j])); env.push(m); mx = Math.max(mx, m); }
  const played = progress >= 0 ? progress * n : -1;
  env.forEach((m, i) => { const bh = Math.max(2, (m / mx) * h * 0.95); x.fillStyle = i < played ? css("--accent") : css("--accent2"); x.fillRect(i * 5, (h - bh) / 2, 3, bh); });
}

export function drawSpec() {
  const c = $("#spec"), { x, w, h } = fit(c);
  $("#specEmpty").hidden = !!S.spec;
  x.clearRect(0, 0, w, h);
  if (!S.spec) return;
  const { db, frames, bins, mx } = S.spec;
  const stops = ["--s0", "--s1", "--s2", "--s3"].map((n) => hexRgb(css(n)));
  const col = (v) => { v = Math.min(1, Math.max(0, v)) * 3; const i = Math.min(2, Math.floor(v)), f = v - i; return stops[i].map((a, j) => a + (stops[i + 1][j] - a) * f); };
  const off = document.createElement("canvas"); off.width = frames; off.height = bins;
  const ox = off.getContext("2d"), img = ox.createImageData(frames, bins), floor = mx - 70;
  for (let f = 0; f < frames; f++) for (let b = 0; b < bins; b++) {
    const v = Math.max(0, (db[f * bins + b] - floor) / 70), [r, g, bb] = col(v * v * 1.15), k = ((bins - 1 - b) * frames + f) * 4;
    img.data[k] = r; img.data[k + 1] = g; img.data[k + 2] = bb; img.data[k + 3] = 255;
  }
  ox.putImageData(img, 0, 0);
  x.imageSmoothingEnabled = true; x.drawImage(off, 0, 0, w, h);
  const D = dur();
  x.strokeStyle = "rgba(255,255,255,.35)"; x.setLineDash([3, 4]); x.lineWidth = 1;
  wordSpans().forEach((s) => { if (s.start == null) return; [s.start, s.end].forEach((t) => { const X = (t / D) * w; x.beginPath(); x.moveTo(X, 0); x.lineTo(X, h); x.stroke(); }); });
  x.setLineDash([]);
  const sel = S.result && S.sel >= 0 ? S.result.phones[S.sel] : null;
  if (sel && sel.start != null) {   // outline the selected sound without hiding the picture under it
    const X0 = (sel.start / D) * w, X1 = (sel.end / D) * w;
    x.strokeStyle = css("--accent2"); x.lineWidth = 2; x.strokeRect(X0 + 1, 1, Math.max(3, X1 - X0 - 2), h - 2);
  }
}

export function drawPitch() {
  const { x, w, h } = fit($("#pitch")); x.clearRect(0, 0, w, h);
  if (!S.audio) return;
  const a = S.audio, n = Math.floor(w / 3), step = Math.floor(a.length / n) || 1;
  x.strokeStyle = css("--muted"); x.globalAlpha = 0.4; x.lineWidth = 1;
  for (let i = 0; i < n; i++) { let m = 0; for (let j = i * step; j < Math.min(a.length, (i + 1) * step); j += 8) m = Math.max(m, Math.abs(a[j])); const bh = Math.max(1, m * 18); x.beginPath(); x.moveTo(i * 3, h - 10 - bh / 2); x.lineTo(i * 3, h - 10 + bh / 2); x.stroke(); }
  x.globalAlpha = 1;
  if (!S.pitch) return;
  const p = S.pitch, fr = p.length, y = (f) => h - 22 - ((Math.min(350, Math.max(70, f)) - 70) / 280) * (h - 26);
  x.strokeStyle = css("--accent"); x.lineWidth = 2.5; x.lineJoin = "round";
  let open = false; x.beginPath();
  for (let i = 0; i < fr; i++) { const X = (i / fr) * w; if (isNaN(p[i])) { open = false; continue; } open ? x.lineTo(X, y(p[i])) : x.moveTo(X, y(p[i])); open = true; }
  x.stroke();
}

export function drawWordBar() {
  const bar = $("#wordBar"), D = dur();
  bar.innerHTML = S.result ? wordSpans().filter((s) => s.start != null).map((s) => {
    const cls = s.kind === "bad" ? "flag" : s.kind === "ok" ? "" : s.kind;
    return `<span class="${cls}" style="left:${(s.start / D) * 100}%;width:calc(${((s.end - s.start) / D) * 100}% - 2px)" title="${esc(s.word)}">${esc(s.word)}</span>`;
  }).join("") : "";
  $("#durLab").textContent = S.audio ? `${D.toFixed(1)} s` : "—";
}

export function drawVowels() {
  const svg = $("#vowel"), ns = "http://www.w3.org/2000/svg";
  svg.innerHTML = "";
  const el = (n, a, t) => { const e = document.createElementNS(ns, n); for (const k in a) e.setAttribute(k, a[k]); if (t != null) e.textContent = t; svg.appendChild(e); return e; };
  const X0 = 40, X1 = 250, Y0 = 50, Y1 = 262, L = 2.6;
  const px = (z2) => X0 + ((L - Math.max(-L, Math.min(L, z2))) / (2 * L)) * (X1 - X0);
  const py = (z1) => Y0 + ((Math.max(-L, Math.min(L, z1)) + L) / (2 * L)) * (Y1 - Y0);
  const muted = css("--muted"), acc = css("--accent");
  el("rect", { x: 118, y: 10, width: 9, height: 9, rx: 2, fill: acc, "fill-opacity": 0.3 });
  el("text", { x: 131, y: 18, "font-size": 11, fill: muted }, "Indian English norm");
  el("circle", { cx: 122.5, cy: 31, r: 4.5, fill: css("--ok") });
  el("text", { x: 131, y: 35, "font-size": 11, fill: muted }, "You");
  el("line", { x1: X0, y1: Y0, x2: X0, y2: Y1, stroke: css("--line") });
  el("line", { x1: X0, y1: Y1, x2: X1, y2: Y1, stroke: css("--line") });
  for (const [v, n] of Object.entries(S.norms)) {
    el("ellipse", { cx: px(n.zF2), cy: py(n.zF1), rx: (n.zF2_sd / (2 * L)) * (X1 - X0), ry: (n.zF1_sd / (2 * L)) * (Y1 - Y0), fill: acc, "fill-opacity": 0.06, stroke: acc, "stroke-opacity": 0.28 });
    el("text", { x: px(n.zF2), y: py(n.zF1) + 4, "text-anchor": "middle", "font-size": 12, fill: muted }, v);
  }
  const vs = (S.result && S.result.vowels) || [];
  vs.forEach((v) => {
    if (v.zF1 == null || v.zF2 == null) return;
    const c = v.ok ? css("--ok") : css("--bad");
    const dot = el("circle", { cx: px(v.zF2), cy: py(v.zF1), r: 5.5, fill: c, stroke: css("--panel"), "stroke-width": 1.5 });
    const t = document.createElementNS(ns, "title"); t.textContent = `/${v.phone}/ in "${v.word}" · F1 ${v.F1 ?? "?"} Hz, F2 ${v.F2 ?? "?"} Hz`; dot.appendChild(t);
  });
  el("text", { x: (X0 + X1) / 2, y: 288, "text-anchor": "middle", "font-size": 11, fill: muted }, "tongue front  ←  →  back");
  el("text", { x: 16, y: (Y0 + Y1) / 2, "font-size": 11, fill: muted, transform: `rotate(-90 16 ${(Y0 + Y1) / 2})`, "text-anchor": "middle" }, "tongue high  ←  →  low");
  if (!vs.length) el("text", { x: (X0 + X1) / 2, y: Y1 - 10, "text-anchor": "middle", "font-size": 11, fill: muted }, S.result ? "Not enough vowels to measure" : "Your vowels appear here");
}

export function redrawAll() { drawWave(); drawSpec(); drawPitch(); drawWordBar(); drawVowels(); }
