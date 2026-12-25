// Live playback: runs the engine inside an AudioWorklet.
import { Engine } from './engine.js';
import { handle, status } from './port.js';

const NOW = () => Date.now();

class DawProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.e = new Engine(sampleRate);
    this.n = 0;
    this.busy = 0;
    this.port.onmessage = (ev) => handle(this.e, ev.data, (m) => this.port.postMessage(m));
  }
  process(_, outputs) {
    const o = outputs[0];
    const t = NOW();
    this.e.process(o[0], o[1] || o[0], o[0].length);
    this.busy += NOW() - t;
    if (++this.n % 8 === 0) {
      const cpu = this.busy / ((8 * 128 * 1000) / sampleRate);
      this.busy = 0;
      this.port.postMessage(status(this.e, currentTime + 128 / sampleRate, cpu));
    }
    return true;
  }
}

registerProcessor('claude-daw', DawProcessor);
