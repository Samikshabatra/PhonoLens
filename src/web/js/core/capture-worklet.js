/* AudioWorklet processor: copies microphone samples on the audio thread and posts them to the
   page in small blocks. Unlike ScriptProcessorNode, a busy page cannot drop or garble audio here. */
const BLOCK = 1024;

class CaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = new Float32Array(BLOCK);
    this.n = 0;
  }

  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) {
      let i = 0;
      while (i < ch.length) {
        const take = Math.min(ch.length - i, BLOCK - this.n);
        this.buf.set(ch.subarray(i, i + take), this.n);
        this.n += take; i += take;
        if (this.n === BLOCK) {
          this.port.postMessage(this.buf);
          this.buf = new Float32Array(BLOCK);
          this.n = 0;
        }
      }
    }
    return true;
  }
}

registerProcessor("pl-capture", CaptureProcessor);
