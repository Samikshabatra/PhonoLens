/* Text helpers with no DOM access (unit-tested with node --test). */

/* A passage as display tokens [{text, word}] covering every character. Words use the server's
   rule (letters and apostrophes with at least one letter), so they line up with its results. */
export function splitWordsForDisplay(text) {
  const out = [], re = /[A-Za-z']*[A-Za-z][A-Za-z']*/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ text: text.slice(last, m.index), word: false });
    out.push({ text: m[0], word: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), word: false });
  return out;
}

/* Accepted pronunciations to send when retrying `word`: the practice item's alts, but only when
   the item is that single word (a pack word), so a correct alternative is never marked wrong. */
export function altsForWord(item, word) {
  if (!item || typeof item !== "object" || !item.alts) return undefined;
  return item.text.trim().toLowerCase() === String(word).trim().toLowerCase() ? item.alts : undefined;
}

/* Split a pasted script into practice pieces: sentences (on . ! ? and newlines), with any piece
   longer than maxLen cut at the last comma (or else the last space) before maxLen.
   Pieces without letters are dropped. */
export function splitScript(text, maxLen = 300) {
  const sentences = String(text || "")
    .split(/\n+/)
    .flatMap((line) => line.match(/[^.!?]+[.!?]*/g) || [])
    .map((s) => s.trim())
    .filter(Boolean);
  const out = [];
  for (let s of sentences) {
    while (s.length > maxLen) {
      const head = s.slice(0, maxLen);
      let cut = head.lastIndexOf(",");
      if (cut < maxLen / 3) cut = head.lastIndexOf(" ");
      if (cut <= 0) cut = maxLen - 1;
      out.push(s.slice(0, cut + 1).trim());
      s = s.slice(cut + 1).trim();
    }
    if (s) out.push(s);
  }
  return out.filter((s) => /[A-Za-z]/.test(s));
}
