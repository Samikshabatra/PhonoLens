/* The sentence card (words with expected sounds) and the reference voice controls. */
import { $, $$, esc } from "../../core/dom.js";
import { S } from "../../core/state.js";
import { getPronounce } from "../../core/api.js";
import { isSaying, say, stopSay } from "../../core/tts.js";
import { stopPlay } from "./playback.js";
import { idleMic, resultIsCurrent, sentence } from "./practice.js";
import { wordKind } from "./vocab.js";
import { openRetry } from "./wordRetry.js";

export function stopRef() {
  stopSay();
  $$(".sw.speaking, .cw.now").forEach((e) => e.classList.remove("speaking", "now"));
  $("#refPlay").classList.remove("loading"); $("#refPlay").textContent = "▶ Listen";
  if (S.shadowing) { S.shadowing = false; idleMic(); }
}

/* Play `text` in the reference voice; `done` runs when it finishes. `el` is highlighted meanwhile. */
export function speakRef(text, rate = "normal", done, el) {
  const keepShadow = S.shadowing;
  stopPlay(); stopSay();
  $$(".sw.speaking").forEach((e) => e.classList.remove("speaking"));
  S.shadowing = keepShadow;
  const btn = $("#refPlay"), whole = !el && text === sentence();
  if (whole) { btn.classList.add("loading"); btn.textContent = "… Loading"; }
  if (el) el.classList.add(el.classList.contains("cw") ? "now" : "speaking");
  say(text, {
    rate, voice: S.voice,
    onPlaying: () => { if (whole) btn.textContent = "■ Stop"; },
    onEnd: () => {
      if (el) el.classList.remove("speaking", "now");
      btn.classList.remove("loading"); btn.textContent = "▶ Listen";
      done && done();
    },
  });
}

export async function refreshRef() {
  const text = sentence(), box = $("#refWords");
  try {
    const words = await getPronounce(text);
    if (text !== sentence()) return;
    S.refWords = words;
  } catch (e) { S.refWords = (text.match(/[A-Za-z']+/g) || []).map((w) => ({ word: w, phones: [] })); }
  box.innerHTML = S.refWords.length
    ? S.refWords.map((w, i) => {
        const ipa = w.phones.length ? `/${w.phones.join("")}/` : "";
        return `<button class="sw" data-rw="${i}" title="Hear “${esc(w.word)}” slowly ${esc(ipa)}"><b>${esc(w.word)}</b>`
          + (w.respell ? `<small class="rs">${esc(w.respell)}</small>` : "")
          + `<small class="expert-only">${esc(ipa)}</small></button>`;
      }).join("")
    : `<span class="empty">Type a sentence with English words.</span>`;
  markSentence();
}

/* Whether a word in the current result has something to retry. */
function hasIssue(i) {
  const w = S.result?.words[i]; if (!w) return false;
  return ["bad", "alm"].includes(wordKind(i)) || !!(w.stress && w.stress.flagged) || (w.extra || []).length > 0;
}

export function markSentence() {
  const cur = resultIsCurrent();
  $$(".sw").forEach((b) => {
    const i = +b.dataset.rw, w = cur ? S.result.words[i] : null, k = w ? wordKind(i) : null;
    ["ok", "bad", "alm", "var"].forEach((c) => b.classList.toggle(c, k === c));
    b.classList.toggle("mk-stress", !!(w && w.stress && w.stress.flagged));
    b.classList.toggle("mk-extra", !!(w && (w.extra || []).length));
    b.title = w && hasIssue(i) ? `Retry “${w.word}”` : `Hear “${b.querySelector("b").textContent}” slowly`;
    let badge = b.querySelector(".rtb");
    const rt = cur ? S.retries[i] : null;
    if (rt) {
      if (!badge) { badge = document.createElement("em"); badge.className = "rtb"; b.appendChild(badge); }
      badge.textContent = rt.ok ? `now ${rt.overall} ✓` : `still ${rt.overall}`;
      badge.classList.toggle("ok", rt.ok);
    } else if (badge) badge.remove();
  });
  $("#legend").hidden = !cur;
  $("#sentHint").hidden = cur;
}

export function initReference() {
  $("#refWords").addEventListener("click", (e) => {
    const b = e.target.closest(".sw"); if (!b) return;
    const i = +b.dataset.rw;
    if (resultIsCurrent() && hasIssue(i)) openRetry(i);
    else speakRef(S.refWords[i].word, "slow", null, b);
  });
  $("#refPlay").addEventListener("click", () => (isSaying() || $("#refPlay").classList.contains("loading") ? stopRef() : speakRef(sentence(), "normal")));
  $("#refSlow").addEventListener("click", () => speakRef(sentence(), "slow"));
}
