/* Home page welcome band: the learner's progress at a glance (or a nudge to start). */
import { $, store } from "../../core/dom.js";
import { addDays, todayStr } from "../../core/srs.js";
import { homeStats } from "../../core/stats.js";
import { loadHistory } from "./history.js";

export function renderWelcome() {
  let streak = null;
  try { streak = JSON.parse(store.get("pl-streak")); } catch (e) { /* none yet */ }
  const st = homeStats(loadHistory(), streak, todayStr(), addDays(todayStr(), -1));
  $("#wlStats").innerHTML = st
    ? `<h3>Your progress</h3>
       <div class="wl-tiles">
         <div><b>${st.sentences}</b><span>sentence${st.sentences === 1 ? "" : "s"} practised</span></div>
         <div><b>${st.recent}</b><span>average of your last 5</span></div>
         <div><b>${st.best}</b><span>best score</span></div>
         <div><b>${st.streak}</b><span>day${st.streak === 1 ? "" : "s"} in a row</span></div>
       </div>
       <button class="linkbtn" data-nav="plan">Open my plan →</button>`
    : `<h3>Start here</h3>
       <p>Press <b>Listen</b> on the sentence below, then tap the mic and say it. Your score and the one sound to work on appear right beside it.</p>
       <p class="sub">Your progress will show here after your first sentence.</p>`;
}
