/* Hash router: one visible <section data-page="name"> at a time (#/practice by default).
   #/about opens the About dialog instead of switching page. */
import { $, $$ } from "./dom.js";

const handlers = {};
let current = null;

export const onRoute = (name, fn) => { (handlers[name] = handlers[name] || []).push(fn); };
export const currentRoute = () => current;
export const route = (name) => { location.hash = `#/${name}`; };

function apply() {
  let name = (location.hash.match(/^#\/([\w-]+)/) || [])[1] || "practice";
  if (name === "about") {
    $("#aboutDlg").showModal();
    history.replaceState(null, "", `#/${current || "practice"}`);
    return;
  }
  if (!$(`.page[data-page="${name}"]`)) name = "practice";
  current = name;
  $$(".page[data-page]").forEach((s) => (s.hidden = s.dataset.page !== name));
  $$("[data-nav]").forEach((b) => b.classList.toggle("on", b.dataset.nav === name));
  (handlers[name] || []).forEach((fn) => fn());
}

export function startRouter() {
  window.addEventListener("hashchange", apply);
  apply();
}
