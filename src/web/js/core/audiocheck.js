/* Recording quality checks with no DOM access (unit-tested with node --test). */

const LOUD_BEFORE = 0.01;     // RMS of the 20 ms before the hole: the voice was still going

function rmsOf(samples, a, b) {
  a = Math.max(0, a); if (b <= a) return 0;
  let s = 0; for (let i = a; i < b; i++) s += samples[i] * samples[i];
  return Math.sqrt(s / (b - a));
}

/* Stretches of exact digital silence inside a recording that cut into sound. A real microphone
   never gives exact zeros mid-sound, so these mean the input cut out (for example a Bluetooth
   headset switching mode). Silence at the start/end, and a noise gate closing after the voice
   went quiet, are not counted. Returns [{start (s), ms}]. */
export function findDropouts(samples, sr = 16000, minMs = 80) {
  const n = samples.length, minLen = Math.round((sr * minMs) / 1000), pre = Math.round(sr * 0.02), out = [];
  let first = 0; while (first < n && samples[first] === 0) first++;
  let last = n - 1; while (last >= 0 && samples[last] === 0) last--;
  let run = 0;
  for (let i = first; i <= last; i++) {
    if (samples[i] === 0) { run++; continue; }
    const start = i - run;
    if (run >= minLen && rmsOf(samples, start - pre, start) >= LOUD_BEFORE)
      out.push({ start: +(start / sr).toFixed(3), ms: Math.round((run / sr) * 1000) });
    run = 0;
  }
  return out;
}
