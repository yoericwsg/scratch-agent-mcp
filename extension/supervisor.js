export function wait(ms, signal) {
    return new Promise(resolve => {
        if (signal?.aborted) return resolve();
        const done = () => { clearTimeout(timer); signal?.removeEventListener('abort', done); resolve(); };
        const timer = setTimeout(done, ms);
        signal?.addEventListener('abort', done, {once: true});
    });
}
// A new generation waits for the previous one to drain. No parallel polls or stuck boolean.
export class PollSupervisor {
    constructor(loop, onError = () => {}) { this.loop = loop; this.onError = onError; this.generation = 0; this.tail = Promise.resolve(); }
    restart() {
        const generation = ++this.generation;
        this.controller?.abort();
        const controller = new AbortController(); this.controller = controller;
        this.tail = this.tail.catch(this.onError).then(async () => { if (generation === this.generation) await this.loop(generation, controller.signal); }).catch(this.onError);
        return generation;
    }
    current(generation) { return generation === this.generation && !this.controller?.signal.aborted; }
    stop() { this.generation++; this.controller?.abort(); }
}
