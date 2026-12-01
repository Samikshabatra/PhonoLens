/* Interview Coach helpers with no DOM access (unit-tested with node --test). */

/* The transcript as display tokens [{text, kind, pause}]: kind is word / filler / phrase as the
   server labelled it, pause is the length in seconds of a long pause after that word (else null). */
export function transcriptTokens(transcript, pauses) {
  const longAfter = new Map((pauses || []).filter((p) => p.long).map((p) => [p.after, p.seconds]));
  return (transcript || []).map((w, i) => ({ text: w.word, kind: w.kind || "word", pause: longAfter.get(i) ?? null }));
}
