/* Shared app state. */
export const SR = 16000;

export const S = {
  audio: null, result: null, norms: {}, spec: null, pitch: null,
  sel: -1,             // selected phone index
  wsel: null,          // selected word-level issue {type: "stress" | "extra", wi}
  retries: {},         // word index -> {overall, ok} from "retry this word"
  play: null,          // own-recording playback
  voice: "female",     // reference voice
  mode: "practice",    // practice | shadow
  drill: null,         // { set, i, scores: [] }
  refWords: [],        // [{word, phones, stress, respell}] for the current sentence
  shadowing: false,    // the reference is playing before an automatic recording
  cmpRun: 0,           // token to cancel a running word-by-word comparison
};

export const dur = () => (S.audio ? S.audio.length / SR : 0);
