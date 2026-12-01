/* Results: summary, focus sound, side-by-side comparison, and the sound/vowel tables. */
import { $, $$, esc, toast } from "../../core/dom.js";
import { S, dur } from "../../core/state.js";
import { drawSpec } from "./canvas.js";
import { startDrill } from "./drillsUI.js";
import { playRange, stopPlay } from "./playback.js";
import { sentence } from "./practice.js";
import { markSentence, speakRef, stopRef } from "./reference.js";
import { KIND_COLOR, KIND_ICON, KIND_LABEL, kindOf, wordKind } from "./vocab.js";
import { isExpert, rankIssues } from "../../core/view.js";
import { openRetry } from "./wordRetry.js";
import { postFeedback } from "../../core/api.js";
import { forgiveKey } from "../plan/plan.js";
import { renderWelcome } from "./welcome.js";

export function renderResult() {
  const r = S.result;
  // Before the first score the practice card stands alone; the result column appears beside it after.
  $("#results").hidden = !r; $(".ws").classList.toggle("solo", !r); $("#welcome").hidden = !!r;
  if (!r) renderWelcome();
  $("#summary").hidden = !r; $("#focus").hidden = !r; $("#compare").hidden = !r;
  markSentence();
  if (r) {
    const score = Math.round(r.overall);
    $("#scoreNum").textContent = score;
    $("#ringArc").setAttribute("stroke-dasharray", `${(289 * score) / 100} 289`);
    const sm = r.summary || { total: r.phones.length, error: r.phones.filter((p) => !p.ok).length, almost: 0, variant: 0 };
    const bad = r.phones.filter((p) => kindOf(p) === "bad");
    const extraWords = r.words.filter((w) => (w.extra || []).length).map((w) => w.word);
    const stressWords = r.words.filter((w) => w.stress && w.stress.flagged).map((w) => w.word);
    const badWords = [...new Set([...bad.map((p) => p.word), ...extraWords])];
    const good = sm.total - sm.error - sm.almost;
    const q = (ws) => ws.map((w) => `“${w}”`).join(", ");
    $("#verdictH").textContent = sm.error === 0 && !extraWords.length && !stressWords.length && score >= 85 ? "Excellent!" : score >= 85 ? "Very good" : score >= 70 ? "Good work" : score >= 50 ? "Getting there" : "Keep practising";
    $("#verdictP").textContent = (badWords.length
      ? `${good} of ${sm.total} sounds clear. Work on ${q(badWords)}.`
      : sm.almost ? `${good} of ${sm.total} sounds clear; the rest were close.` : `All ${sm.total} sounds were clear.`)
      + (stressWords.length ? ` Check the stress in ${q(stressWords)}.` : "");
    $("#tally").innerHTML = [["ok", good - sm.variant, "clear"], ["var", sm.variant, "Indian-English"], ["alm", sm.almost, "almost"], ["bad", sm.error, "need work"]]
      .filter(([, n]) => n > 0).map(([k, n, l]) => `<span class="c-${k}">${KIND_ICON[k]} ${n} ${l}</span>`).join("");
    $("#againBtn").textContent = S.mode === "shadow" ? "↻ Listen & repeat again" : "↻ Try again";
  }
  renderFocus(); renderCompare(); renderTables();
}


/* Issues shown as pills: all of them in expert view, the top two in coach view. */
function visibleIssues() {
  const all = rankIssues(S.result);
  return isExpert() ? all : all.slice(0, 2);
}

/* Point the focus card at the most important issue (or nothing). */
export function selectFirstIssue() {
  const t = rankIssues(S.result)[0];
  S.sel = t && t.type === "phone" ? t.i : -1;
  S.wsel = t && t.type !== "phone" ? { type: t.type, wi: t.wi } : null;
}

function wordRespell(p) { return S.result?.words[p.word_index]?.respell || p.word; }
const ORD = ["1st", "2nd", "3rd", "4th", "5th", "6th", "7th"];
const IPA_VOWELS = new Set(["ɑ", "æ", "ʌ", "ɔ", "aʊ", "aɪ", "ɛ", "ɝ", "eɪ", "ɪ", "i", "oʊ", "ɔɪ", "ʊ", "u"]);

function pillHtml(x, expert) {
  if (x.type === "phone") {
    const { p, i } = x, k = kindOf(p);
    return `<button role="tab" class="c-${k}${i === S.sel ? " on" : ""}" data-ph="${i}" title="${KIND_LABEL[k]} in “${esc(p.word)}” · /${esc(p.expected)}/">${expert ? `/${esc(p.expected)}/ ` : ""}${esc(p.word)}</button>`;
  }
  const on = S.wsel && S.wsel.type === x.type && S.wsel.wi === x.wi;
  const label = x.type === "stress" ? "stress" : expert ? `+/${x.phone}/` : "extra sound";
  return `<button role="tab" class="c-${x.type === "stress" ? "alm" : "bad"}${on ? " on" : ""}" data-wissue="${x.type}:${x.wi}">${esc(x.word)} · ${esc(label)}</button>`;
}

/* Focus card for a word-level issue: wrong stress or an added sound. */
function renderWordIssue(sel, expert) {
  const w = S.result.words[sel.wi]; if (!w) return;
  $("#mouths").innerHTML = ""; $("#focusCues").innerHTML = ""; $("#drillBtn").hidden = true;
  $(".focus-body").classList.remove("two");
  $("#focusH").textContent = `“${w.word}”`;
  $("#playSeg").hidden = wordSpans()[sel.wi]?.start == null; $("#sayWord").hidden = false;
  if (sel.type === "stress" && w.stress) {
    const st = w.stress, syl = st.syllables || [], pr = st.prominence || [];
    const lo = Math.min(...pr), hi = Math.max(...pr), H = (v) => (hi > lo ? 25 + (75 * (v - lo)) / (hi - lo) : 60);
    $("#focusEyebrow").textContent = "Word stress"; $("#focusEyebrow").style.color = KIND_COLOR.alm;
    $("#mouths").innerHTML = `<div class="sylbars" aria-label="How strongly you said each part">${syl.map((s, j) =>
      `<div class="syl${j === st.expected ? " exp" : ""}${j === st.detected ? " det" : ""}"><i style="height:${H(pr[j] ?? lo)}%"></i><span>${esc(s)}</span></div>`).join("")}</div>`;
    $("#focusSay").innerHTML = `Stress the ${ORD[st.expected] || "first"} part: ${syl.map((s, j) => (j === st.expected ? `<b>${esc(s)}</b>` : esc(s))).join("-")}`;
    $("#focusSay").hidden = false;
    $("#focusP").textContent = `You stressed the ${ORD[st.detected] || ""} part (“${(syl[st.detected] || "").toLowerCase()}”). Make the ${ORD[st.expected] || "first"} part a little longer, louder and higher, and keep the other parts short.`;
  } else {
    const ex = (w.extra || [])[0] || {};
    $("#focusEyebrow").textContent = "Extra sound"; $("#focusEyebrow").style.color = KIND_COLOR.bad;
    $("#focusSay").innerHTML = `You added an extra sound${expert ? ` /${esc(ex.phone)}/` : ""}. Say <b>${esc(w.respell || w.word)}</b>`;
    $("#focusSay").hidden = false;
    $("#focusP").textContent = IPA_VOWELS.has(ex.phone)
      ? "Don't add a vowel sound between the consonants. Go straight from one to the next."
      : "Some letters in English words are not said aloud. Leave this sound out.";
  }
}

/* The verdict shown in the focus card, as a "this seems wrong" report plus its review-list key. */
function currentDispute() {
  const r = S.result; if (!r) return null;
  if (S.wsel) {
    const w = r.words[S.wsel.wi]; if (!w) return null;
    if (S.wsel.type === "stress") return { key: `stress:${w.word.toLowerCase()}`, report: { text: r.text, word: w.word, expected: "", heard: "", status: "stress" }, what: `Stress in “${w.word}”` };
    const ph = (w.extra || [])[0]?.phone || "";
    return { key: `extra:${ph}`, report: { text: r.text, word: w.word, expected: "", heard: ph, status: "extra" }, what: `An extra sound in “${w.word}”` };
  }
  const p = S.sel >= 0 ? r.phones[S.sel] : null;
  if (!p || !(p.status === "error" || p.status === "almost")) return null;
  return { key: p.expected, report: { text: r.text, word: p.word, expected: p.expected, heard: p.heard, score: p.score, status: p.status },
           what: `“${p.word}”: expected /${p.expected}/, heard ${p.heard === "-" ? "nothing" : `/${p.heard}/`}` };
}

export function renderFocus() {
  const r = S.result; if (!r) return;
  const list = visibleIssues(), focus = $("#focus"), expert = isExpert();
  $("#issuePills").innerHTML = list.map((x) => pillHtml(x, expert)).join("");
  $("#focusSay").hidden = true;
  $("#retryBtn").hidden = !(S.wsel || S.sel >= 0);
  $("#disputeBtn").hidden = !currentDispute();
  if (S.wsel) { focus.classList.remove("clear"); renderWordIssue(S.wsel, expert); return; }
  const p = S.sel >= 0 ? r.phones[S.sel] : null;
  focus.classList.toggle("clear", !p);
  if (!p) {
    $("#focusEyebrow").textContent = "Focus sound";
    $("#mouths").innerHTML = "";
    $("#focusH").textContent = "Nothing to fix in this sentence";
    $("#focusP").textContent = "Every sound was clear. Try the next sentence, switch on Shadowing, or pick a sound drill below.";
    $("#focusCues").innerHTML = ""; $("#playSeg").hidden = true; $("#sayWord").hidden = true; $("#drillBtn").hidden = true;
    return;
  }
  const k = kindOf(p), M = window.PLMouth;
  $("#focusEyebrow").textContent = KIND_LABEL[k];
  $("#focusEyebrow").style.color = KIND_COLOR[k];
  let figs = "";
  const aimCap = expert ? `Aim for /${esc(p.expected)}/` : "Aim for this", youCap = expert ? `Yours sounded like /${esc(p.heard)}/` : "Yours sounded like this";
  if (M.has(p.expected)) figs += `<figure title="/${esc(p.expected)}/">${M.svg(p.expected, { tone: "target", id: "aim" })}<figcaption class="aim">${aimCap}</figcaption></figure>`;
  if ((k === "bad" || k === "alm") && p.heard !== "-" && p.heard !== p.expected && M.has(p.heard))
    figs += `<figure title="/${esc(p.heard)}/">${M.svg(p.heard, { tone: "yours", id: "you" })}<figcaption class="yours">${youCap}</figcaption></figure>`;
  $("#mouths").innerHTML = figs;
  $(".focus-body").classList.toggle("two", (figs.match(/<figure>/g) || []).length > 1);
  const c = M.cues(p.expected);
  $("#focusH").textContent = expert ? `${c ? c.name : `/${p.expected}/`} · “${p.word}”` : `“${p.word}”`;
  if (k === "bad" || k === "alm") {
    $("#focusSay").innerHTML = p.heard_respell
      ? `Say <b>${esc(wordRespell(p))}</b>, not <b>${esc(p.heard_respell)}</b>`
      : `Say <b>${esc(wordRespell(p))}</b>`;
    $("#focusSay").hidden = false;
  }
  const heard = p.heard === "-" ? "It was faint or missing"
    : expert || !p.heard_respell ? `It sounded like /${p.heard}/` : `It sounded like “${p.heard_respell}”`;
  const tip = p.tip && !/^(Expected|The sound|An extra)/.test(p.tip) ? p.tip : (p.heard === "-" ? "Say it clearly and hold it a moment." : "");
  $("#focusP").textContent = k === "bad" ? `${heard}. ${tip}`
    : k === "alm" ? `Close. ${heard}, but it still scored ${Math.round(p.score)}. ${tip}`
    : k === "var" ? (p.heard === "-" ? "You left out the /r/. Many fluent Indian-English speakers do, so it doesn't count against you." : `You said /${p.heard}/, a standard Indian-English way to say /${p.expected}/. It doesn't count against you.`)
    : `Clear, with a score of ${Math.round(p.score)}.`;
  $("#focusCues").innerHTML = c ? `<dt>Lips</dt><dd>${esc(c.lips)}</dd><dt>Tongue</dt><dd>${esc(c.tongue)}</dd><dt>Voice</dt><dd>${esc(c.voice)}</dd>` : "";
  $("#playSeg").hidden = p.start == null; $("#sayWord").hidden = false;
  const set = window.PLDrills.forPhone(p.expected);
  $("#drillBtn").hidden = !set || (S.drill && S.drill.set === set);
  if (set) $("#drillBtn").textContent = `🎯 Practise ${set.title} (5 sentences)`;
}

export function selectPhone(i, playIt) {
  S.sel = i; S.wsel = null; renderFocus(); drawSpec();
  $$(".pr").forEach((b) => b.classList.toggle("sel", +b.dataset.ph === i));
  const p = S.result.phones[i];
  if (playIt && p.start != null) playRange(Math.max(0, p.start - 0.08), Math.min(dur(), p.end + 0.08));
}

/* ---------- side-by-side comparison ---------- */
export function wordSpans() {
  const r = S.result; if (!r) return [];
  return r.words.map((w, wi) => {
    const ps = r.phones.filter((p) => p.word_index === wi && p.start != null);
    return { wi, word: w.word, start: ps.length ? Math.min(...ps.map((p) => p.start)) : null, end: ps.length ? Math.max(...ps.map((p) => p.end)) : null, kind: wordKind(wi) };
  });
}

export function renderCompare() {
  const r = S.result; if (!r) { $("#lanes").innerHTML = ""; return; }
  const cols = r.words.map((w, wi) => {
    const ps = r.phones.filter((p) => p.word_index === wi), k = wordKind(wi);
    const exp = ps.map((p) => p.expected).join(""), you = ps.map((p) => (p.heard === "-" ? "·" : p.heard)).join("");
    return { wi, w: w.word, k, exp, you, rs: w.respell || "" };
  });
  const lane = (cls, f) => `<div class="lane-words">${cols.map(f).join("")}</div>`;
  $("#lanes").innerHTML =
    `<span class="lane-lab">Correct</span><div class="lane">${lane("ref", (c) => `<button class="cw ref" data-cw="${c.wi}" title="Compare “${esc(c.w)}” /${esc(c.exp)}/"><b>${esc(c.w)}</b><small class="rs coach-only">${esc(c.rs)}</small><small class="expert-only">/${esc(c.exp)}/</small></button>`)}</div>` +
    `<span class="lane-lab">You</span><div class="lane">${lane("you", (c) => `<button class="cw ${c.k === "ok" ? "" : c.k}" data-cw="${c.wi}" title="${KIND_LABEL[c.k]}"><b>${esc(c.w)} ${KIND_ICON[c.k]}</b><small class="expert-only">/${esc(c.you)}/</small></button>`)}</div>`;
}

function compareWord(wi, done) {
  const sp = wordSpans()[wi]; if (!sp) return done && done();
  const run = S.cmpRun;
  const [refEl, youEl] = $$(`.cw[data-cw="${wi}"]`);
  speakRef(sp.word, "slow", () => {
    if (run !== S.cmpRun) return;
    if (sp.start == null) return done && done();
    youEl && youEl.classList.add("now");
    setTimeout(() => playRange(Math.max(0, sp.start - 0.05), Math.min(dur(), sp.end + 0.08), () => {
      youEl && youEl.classList.remove("now");
      if (run === S.cmpRun) setTimeout(() => done && done(), 350);
    }), 250);
  }, refEl);
}

/* ---------- tables, lists ---------- */
export function renderTables() {
  const r = S.result;
  $("#prList").innerHTML = r
    ? r.phones.map((p, i) => {
        const k = kindOf(p);
        return `<button class="pr${i === S.sel ? " sel" : ""}" data-ph="${i}"><b>/${esc(p.expected)}/</b><span class="t"><i style="color:${KIND_COLOR[k]}">${KIND_ICON[k]}</i>“${esc(p.word)}” · heard /${esc(p.heard)}/</span><span class="bar" title="score ${Math.round(p.score)}"><i style="width:${Math.max(3, Math.min(100, p.score))}%;background:${KIND_COLOR[k]}"></i></span></button>`;
      }).join("")
    : `<div class="empty">Every sound with its score appears here after you record.</div>`;
  $("#vowelRows").innerHTML = r && r.vowels.length
    ? r.vowels.map((v) => {
        const n = S.norms[v.phone]; let d = "—";
        if (n && v.zF1 != null) d = Math.hypot((v.zF1 - n.zF1) / n.zF1_sd, (v.zF2 - n.zF2) / n.zF2_sd).toFixed(2) + " SD";
        return `<tr><td><b>/${esc(v.phone)}/</b></td><td>${esc(v.word)}</td><td class="num">${v.F1 != null ? Math.round(v.F1) : "—"}</td><td class="num">${v.F2 != null ? Math.round(v.F2) : "—"}</td><td class="num">${d}</td><td><span class="tag-s c-${v.ok ? "ok" : "bad"}">${v.ok ? "OK" : "Needs work"}</span></td></tr>`;
      }).join("")
    : `<tr><td colspan="6" class="empty">${r ? "Not enough clear vowels to measure in this recording." : "Your measured vowels appear here after you record."}</td></tr>`;
}

export function initResults() {
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-ph]"); if (!b || !S.result) return;
    const fromList = b.classList.contains("pr");
    selectPhone(+b.dataset.ph, fromList);
    if (fromList) $("#focus").scrollIntoView({ behavior: "smooth", block: "nearest" });
  });
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-wissue]"); if (!b || !S.result) return;
    const [type, wi] = b.dataset.wissue.split(":");
    S.wsel = { type, wi: +wi }; S.sel = -1; renderFocus(); drawSpec();
  });
  $("#playSeg").addEventListener("click", () => {
    if (S.wsel) { const sp = wordSpans()[S.wsel.wi]; if (sp && sp.start != null) playRange(Math.max(0, sp.start - 0.05), Math.min(dur(), sp.end + 0.08)); return; }
    const p = S.result?.phones[S.sel]; if (p && p.start != null) playRange(Math.max(0, p.start - 0.08), Math.min(dur(), p.end + 0.08));
  });
  $("#sayWord").addEventListener("click", () => {
    const w = S.wsel ? S.result?.words[S.wsel.wi]?.word : S.result?.phones[S.sel]?.word;
    if (w) speakRef(w, "slow");
  });
  let pending = null;
  $("#disputeBtn").addEventListener("click", () => {
    pending = currentDispute(); if (!pending) return;
    $("#fbWhat").textContent = `You are reporting: ${pending.what}.`;
    $("#fbNote").value = ""; $("#fbDlg").showModal();
  });
  $("#fbSend").addEventListener("click", async () => {
    if (!pending) return;
    try {
      await postFeedback({ ...pending.report, comment: $("#fbNote").value.trim() });
      forgiveKey(pending.key);
      $("#fbDlg").close(); toast("Report saved. Thank you, this helps improve PhonoLens.");
    } catch (e) { toast(String(e.message || e), true); }
    pending = null;
  });
  $("#retryBtn").addEventListener("click", () => {
    const wi = S.wsel ? S.wsel.wi : S.result?.phones[S.sel]?.word_index;
    if (wi != null) openRetry(wi);
  });
  $("#drillBtn").addEventListener("click", () => { const p = S.result?.phones[S.sel]; const set = p && window.PLDrills.forPhone(p.expected); if (set) startDrill(set.id); });
  $("#lanes").addEventListener("click", (e) => { const b = e.target.closest(".cw"); if (b) { S.cmpRun++; compareWord(+b.dataset.cw); } });
  $("#cmpBoth").addEventListener("click", () => { S.cmpRun++; const run = S.cmpRun; speakRef(sentence(), "normal", () => { if (run === S.cmpRun) setTimeout(() => playRange(), 400); }); });
  $("#cmpWords").addEventListener("click", () => {
    const btn = $("#cmpWords");
    if (btn.dataset.running) { S.cmpRun++; stopRef(); stopPlay(); btn.textContent = "⇄ Word by word"; delete btn.dataset.running; return; }
    const only = $("#cmpOnlyBad").checked;
    const order = wordSpans().filter((s) => !only || s.kind === "bad" || s.kind === "alm").map((s) => s.wi);
    if (!order.length) { toast("No words to work on in this sentence."); return; }
    S.cmpRun++; const run = S.cmpRun; btn.dataset.running = "1"; btn.textContent = "■ Stop";
    const step = (n) => {
      if (run !== S.cmpRun || n >= order.length) { btn.textContent = "⇄ Word by word"; delete btn.dataset.running; return; }
      compareWord(order[n], () => step(n + 1));
    };
    step(0);
  });
}
