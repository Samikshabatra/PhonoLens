/* Practice sets page: content packs from data/packs.json and "your own script".
   A started set runs on the Practice page through the same bar as the sound drills (S.drill). */
import { $, esc, store, toast } from "../../core/dom.js";
import { S } from "../../core/state.js";
import { splitScript } from "../../core/text.js";
import { route } from "../../core/router.js";
import { sentenceChanged } from "./practice.js";

let PACKS = [];
let ready;
const SCRIPT_KEY = "pl-script";

export const getPacks = () => PACKS;
/* Resolves once data/packs.json has loaded (My plan builds from it). */
export const packsReady = new Promise((r) => { ready = r; });

export async function loadPacks() {
  try { PACKS = (await (await fetch("data/packs.json")).json()).packs || []; } catch (e) { PACKS = []; }
  $("#packGrid").innerHTML = PACKS.map((p) =>
    `<button class="setcard" data-pack="${esc(p.id)}"><b>${esc(p.title)}</b><span>${esc(p.hint)}</span>`
    + `<em>${p.items.length} ${p.kind === "words" ? "words" : "sentences"}</em></button>`).join("");
  ready();
}

/* Start any list of items ({text, alts?, note?, label?}) as a practice set, on the Practice page. */
export function startSet(set, startAt = 0) {
  S.drill = { set, i: Math.max(0, Math.min(startAt, set.items.length - 1)), scores: [] };
  route("practice");
  sentenceChanged(`${set.title}: ${set.items.length} ${set.kind === "words" ? "words" : "items"}.`);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function startPack(id) {
  const p = PACKS.find((x) => x.id === id); if (!p) return;
  startSet({ id: p.id, title: p.title, hint: p.hint, kind: p.kind, items: p.items });
}

function startScript() {
  const text = $("#scriptIn").value;
  const items = splitScript(text).map((t) => ({ text: t }));
  if (!items.length) { toast("Paste a few English sentences first.", true); return; }
  store.set(SCRIPT_KEY, text);
  startSet({ id: "script", title: "Your script", hint: "Your own sentences, one at a time", kind: "sentences", items });
}

export function initPacks() {
  $("#scriptIn").value = store.get(SCRIPT_KEY) || "";
  $("#packGrid").addEventListener("click", (e) => { const b = e.target.closest("[data-pack]"); if (b) startPack(b.dataset.pack); });
  $("#scriptGo").addEventListener("click", startScript);
}
