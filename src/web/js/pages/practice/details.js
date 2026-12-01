/* Tabs of the Detailed analysis card. */
import { $$ } from "../../core/dom.js";
import { drawPitch, drawSpec, drawVowels, drawWordBar } from "./canvas.js";
import { renderDrills } from "./drillsUI.js";
import { renderHistory } from "./history.js";

export function showTab(t) {
  $$(".tabs button").forEach((b) => { const on = b.dataset.tab === t; b.classList.toggle("on", on); b.setAttribute("aria-selected", on); });
  $$("[data-panel]").forEach((p) => (p.hidden = p.dataset.panel !== t));
  if (t === "acoustic") { drawSpec(); drawPitch(); drawWordBar(); }
  if (t === "vowels") drawVowels();
  if (t === "progress") renderHistory();
  if (t === "drills") renderDrills();
}

export function initDetails() {
  $$(".tabs button").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.tab)));
}
