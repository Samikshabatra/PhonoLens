/* Microphone recording with automatic stop (simple energy VAD), resampled to 16 kHz.

   startRec({ maxSec, minSec, onTick(levels, speaking, seconds), onSpeaking(), onNoSpeech(), onDone(samples16k | null, reason) })
   stopRec(discard)  — stop now; onDone gets the audio unless discard is true. While the
                       microphone is still opening, it cancels the start instead.
*/
import { SR } from "./state.js";
import { toast } from "./dom.js";

const VAD = { speechMs: 200, endSilenceMs: 1500, noSpeechMs: 8000, minLevel: 0.012, ratio: 4 };
let cur = null;        // the running recording
let starting = null;   // {cancelled} while the microphone is still opening

export const isRecording = () => !!cur || !!starting;

export async function to16k(data, rate) {
  if (rate === SR) return data;
  const len = Math.max(1, Math.ceil((data.length * SR) / rate));
  const oc = new OfflineAudioContext(1, len, SR);
  const b = oc.createBuffer(1, data.length, rate); b.copyToChannel(data, 0);
  const s = oc.createBufferSource(); s.buffer = b; s.connect(oc.destination); s.start();
  return (await oc.startRendering()).getChannelData(0).slice();
}

/* Decode an uploaded audio file to 16 kHz mono samples. */
export async function decodeFile(file) {
  const ctx = new AudioContext();
  const buf = await ctx.decodeAudioData(await file.arrayBuffer()); ctx.close();
  const mono = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) mono[i] += d[i] / buf.numberOfChannels; }
  return to16k(mono, buf.sampleRate);
}

/* Capture node: an AudioWorklet (audio thread) when it loads, else ScriptProcessorNode. */
async function captureNode(ctx, onChunk) {
  if (ctx.audioWorklet) {
    try {
      // Capture on the audio thread: a busy page can no longer drop or garble samples.
      await ctx.audioWorklet.addModule(new URL("./capture-worklet.js", import.meta.url));
      const node = new AudioWorkletNode(ctx, "pl-capture", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
      node.port.onmessage = (e) => onChunk(e.data);
      return node;
    } catch (e) { /* fall back below */ }
  }
  // Old browsers, or the worklet could not load: runs on the page thread and can glitch when it is busy.
  const node = ctx.createScriptProcessor(2048, 1, 1);
  node.onaudioprocess = (e) => onChunk(new Float32Array(e.inputBuffer.getChannelData(0)));
  return node;
}

/* Returns false if nothing was started: the microphone could not be opened, or stopRec was
   called while it was still opening. A second call while one is starting or running is ignored. */
export async function startRec(opts) {
  if (cur || starting) return true;
  const token = { cancelled: false };
  starting = token;
  const o = { maxSec: 20, minSec: 0.5, endSilenceMs: VAD.endSilenceMs, noSpeechMs: VAD.noSpeechMs,
              onTick() {}, onSpeaking() {}, onNoSpeech() {}, onDone() {}, ...opts };
  let stream, ctx;
  const abandon = () => { if (stream) stream.getTracks().forEach((t) => t.stop()); if (ctx) ctx.close(); if (starting === token) starting = null; return false; };
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true } }); }
  catch (e) { toast("Microphone access was blocked. Allow the microphone for this site, or upload a recording instead.", true); return abandon(); }
  if (token.cancelled) return abandon();
  ctx = new AudioContext();
  const src = ctx.createMediaStreamSource(stream);
  const rec = { o, ctx, src, node: null, sink: null, stream, chunks: [], levels: [], samples: 0, floor: null, voicedMs: 0, silentMs: 0, speaking: false, saidSpeaking: false };

  /* Every decision (speech started, auto-stop, time limit) is made from the audio received,
     not from wall-clock or screen refreshes, so it also works in a background tab. */
  const onChunk = (d) => {
    if (cur !== rec) return;
    rec.chunks.push(d); rec.samples += d.length;
    let m = 0, ss = 0; for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); ss += v * v; if (v > m) m = v; }
    rec.levels.push(m);
    const rms = Math.sqrt(ss / d.length), ms = (d.length / ctx.sampleRate) * 1000;
    rec.floor = rec.floor == null ? rms : Math.min(rec.floor * 1.003, Math.max(rms, 1e-5));
    const loud = rms > Math.max(VAD.minLevel, rec.floor * VAD.ratio);
    if (loud) { rec.voicedMs += ms; rec.silentMs = 0; if (rec.voicedMs >= VAD.speechMs) rec.speaking = true; }
    else { rec.voicedMs = Math.max(0, rec.voicedMs - ms / 2); if (rec.speaking) rec.silentMs += ms; }
    if (rec.speaking && !rec.saidSpeaking) { rec.saidSpeaking = true; o.onSpeaking(); }
    const t = rec.samples / ctx.sampleRate;
    if (!rec.speaking && t * 1000 >= o.noSpeechMs) { stopRec(true); o.onNoSpeech(); return; }
    if ((rec.speaking && rec.silentMs >= o.endSilenceMs) || t >= o.maxSec) stopRec();
  };

  rec.node = await captureNode(ctx, onChunk);
  if (token.cancelled) return abandon();
  rec.sink = ctx.createGain(); rec.sink.gain.value = 0;      // keeps the node running, outputs nothing
  src.connect(rec.node); rec.node.connect(rec.sink); rec.sink.connect(ctx.destination);
  starting = null;
  cur = rec;

  const tick = () => {      // screen updates only
    if (cur !== rec) return;
    o.onTick(rec.levels, rec.speaking, rec.samples / ctx.sampleRate);
    requestAnimationFrame(tick);
  };
  tick();
  return true;
}

export async function stopRec(discard = false) {
  if (!cur && starting) { starting.cancelled = true; starting = null; return; }   // still opening: cancel
  const rec = cur; if (!rec) return;
  cur = null;
  if (rec.node.port) rec.node.port.onmessage = null; else rec.node.onaudioprocess = null;
  rec.node.disconnect(); rec.sink.disconnect(); rec.src.disconnect(); rec.stream.getTracks().forEach((t) => t.stop());
  const n = rec.chunks.reduce((a, c) => a + c.length, 0), all = new Float32Array(n);
  let off = 0; for (const c of rec.chunks) { all.set(c, off); off += c.length; }
  const rate = rec.ctx.sampleRate; rec.ctx.close();
  if (discard) return rec.o.onDone(null, "discarded");
  if (n < rate * rec.o.minSec) return rec.o.onDone(null, "short");
  rec.o.onDone(await to16k(all, rate), "ok");
}

export function beep() {
  try {
    const c = new AudioContext(), o = c.createOscillator(), g = c.createGain();
    o.frequency.value = 880; g.gain.setValueAtTime(0.0001, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.15, c.currentTime + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.16);
    o.connect(g); g.connect(c.destination); o.start(); o.stop(c.currentTime + 0.18); setTimeout(() => c.close(), 400);
  } catch (e) {}
}
