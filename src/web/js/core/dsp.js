/* Display-only signal processing: spectrogram and a quick autocorrelation pitch track. */
import { SR } from "./state.js";

export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k], ui = im[i + k], h = i + k + len / 2;
        const vr = re[h] * cr - im[h] * ci, vi = re[h] * ci + im[h] * cr;
        re[i + k] = ur + vr; im[i + k] = ui + vi; re[h] = ur - vr; im[h] = ui - vi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}

export function computeSpec(x) {
  const N = 512, hop = 160, bins = N / 2, frames = Math.max(1, Math.floor((x.length - N) / hop) + 1);
  const win = new Float32Array(N).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)));
  const db = new Float32Array(frames * bins); let mx = -1e9;
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let f = 0; f < frames; f++) {
    const o = f * hop;
    for (let i = 0; i < N; i++) { const p = o + i; const s = p < x.length ? x[p] - (p > 0 ? 0.97 * x[p - 1] : 0) : 0; re[i] = s * win[i]; im[i] = 0; }
    fft(re, im);
    for (let b = 0; b < bins; b++) { const v = 10 * Math.log10(re[b + 1] ** 2 + im[b + 1] ** 2 + 1e-12); db[f * bins + b] = v; if (v > mx) mx = v; }
  }
  return { db, frames, bins, mx };
}

export function computePitch(x) {
  const hop = 160, N = 640, lagMin = Math.floor(SR / 400), lagMax = Math.ceil(SR / 70);
  const frames = Math.max(1, Math.floor((x.length - N) / hop) + 1), out = new Float32Array(frames).fill(NaN);
  const rms = new Float32Array(frames); let mr = 0;
  for (let f = 0; f < frames; f++) { let s = 0; for (let i = 0; i < N; i++) s += (x[f * hop + i] || 0) ** 2; rms[f] = Math.sqrt(s / N); mr = Math.max(mr, rms[f]); }
  for (let f = 0; f < frames; f++) {
    if (rms[f] < 0.08 * mr) continue;
    const o = f * hop; let r0 = 0; for (let i = 0; i < N; i++) r0 += x[o + i] ** 2;
    let best = 0, bl = 0;
    for (let l = lagMin; l <= lagMax; l++) { let r = 0; for (let i = 0; i < N - l; i++) r += x[o + i] * x[o + i + l]; r /= r0; if (r > best) { best = r; bl = l; } }
    if (best > 0.5 && bl) out[f] = SR / bl;
  }
  for (let f = 1; f < frames - 1; f++) if (!isNaN(out[f]) && isNaN(out[f - 1]) && isNaN(out[f + 1])) out[f] = NaN;
  return out;
}
