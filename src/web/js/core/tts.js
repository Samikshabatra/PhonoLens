/* Reference voice: Indian-English neural TTS from the server, browser voice as fallback.

   say(text, { rate, voice, onPlaying, onEnd }) — plays text; stops anything already playing.
   stopSay() — stops playback (onEnd is not called).
*/
import { toast } from "./dom.js";
import { ttsUrl } from "./api.js";

let audio = null;

export const isSaying = () => !!audio;

export function stopSay() {
  if (audio) { audio.onended = null; audio.onerror = null; audio.pause(); audio = null; }
  if ("speechSynthesis" in window) speechSynthesis.cancel();
}

export function browserVoice(text, rate, done) {
  if (!("speechSynthesis" in window)) { toast("No voice is available in this browser.", true); done && done(); return; }
  const u = new SpeechSynthesisUtterance(text), v = speechSynthesis.getVoices();
  u.voice = v.find((x) => x.lang === "en-IN") || v.find((x) => x.lang.startsWith("en")) || null;
  u.rate = rate === "slow" ? 0.7 : 0.95; u.onend = () => done && done();
  speechSynthesis.speak(u);
}

export function say(text, { rate = "normal", voice = "female", onPlaying, onEnd } = {}) {
  stopSay();
  const a = new Audio(ttsUrl(text, rate, voice));
  audio = a;
  const finish = () => { if (audio === a) audio = null; onEnd && onEnd(); };
  a.onplaying = () => onPlaying && onPlaying();
  a.onended = finish;
  a.onerror = () => {
    if (audio !== a) return;
    audio = null; toast("The online voice is unavailable, so your browser's voice is used instead.");
    browserVoice(text, rate, finish);
  };
  a.play().catch(() => {});
}
