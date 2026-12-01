/* "Retry this word": an inline panel under the sentence to say one word again.
   The retry is scored on its own and never changes the sentence result. */
import { $, esc, toast } from "../../core/dom.js";
import { S } from "../../core/state.js";
import { postAnalyze } from "../../core/api.js";
import { isRecording, startRec, stopRec } from "../../core/recorder.js";
import { rankIssues } from "../../core/view.js";
import { altsForWord } from "../../core/text.js";
import { saveWordAttempt } from "./history.js";
import { markSentence, speakRef } from "./reference.js";
import { warnIfDropouts } from "./practice.js";

let wi = null;
const ORD = ["1st", "2nd", "3rd", "4th", "5th", "6th", "7th"];

export function openRetry(i) {
  const w = S.result?.words[i]; if (!w) return;
  if (isRecording()) stopRec(true);
  wi = i;
  $("#rtWord").textContent = w.word;
  $("#rtRespell").textContent = w.respell || "";
  $("#rtMsg").textContent = "Listen, then tap the mic and say just this word.";
  $("#rtMic").classList.remove("listening", "live");
  $("#retry").hidden = false;
  $("#retry").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

export function closeRetry() {
  if (wi != null && isRecording()) stopRec(true);
  wi = null;
  const p = $("#retry"); if (p) p.hidden = true;
}

/* One plain sentence about a single-word result. */
function verdict(r) {
  const top = rankIssues(r)[0];
  if (!top) return { ok: true, text: "Clear ✓ Nice." };
  if (top.type === "stress") {
    const st = top.stress, syl = st.syllables || [];
    return { ok: false, text: `Stress the ${ORD[st.expected] || "first"} part: ${syl.map((s, j) => (j === st.expected ? s.toUpperCase() : s.toLowerCase())).join("-")}` };
  }
  if (top.type === "extra") return { ok: false, text: `You added an extra sound. Say ${r.words[0]?.respell || r.text}.` };
  const p = top.p, rs = r.words[0]?.respell || p.word;
  if (p.status === "almost") return { ok: true, text: `Close. Say ${rs}${p.heard_respell ? `, not ${p.heard_respell}` : ""}.` };
  return { ok: false, text: p.heard_respell ? `Say ${rs}, not ${p.heard_respell}.` : `Say ${rs} clearly.` };
}

async function recordWord() {
  if (wi == null) return;
  if (isRecording()) return stopRec();
  const i = wi, word = S.result.words[i].word, mic = $("#rtMic"), msg = $("#rtMsg");
  const ok = await startRec({
    maxSec: 5, minSec: 0.3,
    onSpeaking: () => { mic.classList.remove("listening"); mic.classList.add("live"); },
    onNoSpeech: () => { mic.classList.remove("listening", "live"); toast("We didn't hear you. Try again.", true); },
    onDone: async (samples) => {
      mic.classList.remove("listening", "live");
      if (!samples || wi !== i) return;
      warnIfDropouts(samples);
      msg.textContent = "Checking…";
      try {
        const r = await postAnalyze(samples, word, altsForWord(S.drill && S.drill.set.items[S.drill.i], word));
        const v = verdict(r);
        S.retries[i] = { overall: Math.round(r.overall), ok: v.ok };
        saveWordAttempt(r);
        msg.innerHTML = `<b>${esc(String(Math.round(r.overall)))}</b> · ${esc(v.text)}`;
        markSentence();
      } catch (e) { msg.textContent = String(e.message || e); }
    },
  });
  if (ok) { mic.classList.add("listening"); msg.textContent = "Listening… say the word."; }
}

export function initRetry() {
  $("#rtHear").addEventListener("click", () => { if (wi != null) speakRef(S.result.words[wi].word, "slow"); });
  $("#rtMic").addEventListener("click", recordWord);
  $("#rtClose").addEventListener("click", closeRetry);
}
