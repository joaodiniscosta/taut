// What the page and the worker say to each other.

/** The worker's side. */
export function serve(port, createEngine) {
  let engine = null;
  const work = {
    async load({ model }) {
      engine = await createEngine(model, { initProgressCallback: (p) => port.postMessage({ progress: p.progress }) });
      return true;
    },
    async complete({ request }) {
      return (await engine.chat.completions.create(request)).choices[0].message.content;
    },
    stop() {
      engine?.interruptGenerate();
      return true;
    },
  };
  port.onmessage = async ({ data: { id, type, ...rest } }) => {
    try {
      port.postMessage({ id, result: await work[type](rest) });
    } catch (error) {
      port.postMessage({ id, error: String(error?.message ?? error) });
    }
  };
}

/** The page's side. */
export function ask(worker, onProgress = () => {}) {
  const waiting = new Map();
  let next = 0;
  const fail = (message) => {
    for (const { reject } of waiting.values()) reject(new Error(message));
    waiting.clear();
  };
  worker.onmessage = ({ data }) => {
    if (data.progress !== undefined) {
      onProgress(data.progress);
      return;
    }
    const w = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.error) w?.reject(new Error(data.error));
    else w?.resolve(data.result);
  };
  worker.onerror = (e) => fail(e.message || "The worker stopped");
  return (type, rest = {}) =>
    new Promise((resolve, reject) => {
      const id = (next += 1);
      waiting.set(id, { resolve, reject });
      worker.postMessage({ id, type, ...rest });
    });
}
