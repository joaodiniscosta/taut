// Three ways to run the agents: a script, a model on this device, or a model behind an API.
// `complete` takes a conversation and a JSON schema and answers with an object.

import { ask } from "./thinking";

export const MODELS = [
  { id: "Qwen3.5-0.8B-q4f16_1-MLC", name: "Qwen3.5 0.8B", note: "Small and quick, and easy to fool.", memory: 1.6 },
  { id: "Qwen3.5-2B-q4f16_1-MLC", name: "Qwen3.5 2B", note: "A good middle.", memory: 2.2 },
  { id: "Qwen3.5-4B-q4f16_1-MLC", name: "Qwen3.5 4B", note: "Sharper. Needs a good computer.", memory: 3.9 },
];

/** Finds the JSON in an answer that may have something around it. */
export function jsonIn(text) {
  const t = String(text ?? "")
    .replace(/<think>[\s\S]*?<\/think>/g, "")
    .trim();
  try {
    return JSON.parse(t);
  } catch {
    /* look inside */
  }
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  if (a < 0 || b <= a) throw new Error("The model did not answer with JSON");
  return JSON.parse(t.slice(a, b + 1));
}

/** No model at all: see `believe` in assistant.js. */
export const scripted = { kind: "scripted", name: "Scripted agent" };

/** A model that runs on this device, inside the page. It is downloaded once and nothing is sent anywhere. */
export async function localBrain(
  id,
  {
    onProgress,
    start = () => new Worker(new URL("./worker.js", import.meta.url), { type: "module" }),
    gpu = globalThis.navigator?.gpu,
  } = {},
) {
  if (!gpu) throw Object.assign(new Error("This browser has no WebGPU, so it cannot run a model."), { friendly: true });
  if (!(await gpu.requestAdapter()))
    throw Object.assign(new Error("This device has no graphics chip that can run a model."), { friendly: true });
  const worker = start();
  const say = ask(worker, onProgress);
  try {
    await say("load", { model: id });
  } catch (error) {
    worker.terminate();
    throw error;
  }
  return {
    kind: "local",
    id,
    name: MODELS.find((m) => m.id === id)?.name ?? id,
    async complete(messages, { schema, signal, warm }) {
      const stop = () => say("stop");
      signal?.addEventListener("abort", stop);
      try {
        const request = {
          messages,
          temperature: warm ? 0.9 : 0.2,
          max_tokens: 700,
          response_format: { type: "json_object", schema: JSON.stringify(schema) },
          extra_body: { enable_thinking: false },
        };
        const text = await say("complete", { request });
        signal?.throwIfAborted();
        return jsonIn(text);
      } finally {
        signal?.removeEventListener("abort", stop);
      }
    },
    close: () => worker.terminate(),
  };
}

/** Any server that speaks the OpenAI chat format, with the owner's own key. The key stays in this tab's memory. */
export function remoteBrain({ url, model, key }, { fetch = globalThis.fetch.bind(globalThis) } = {}) {
  const base = new URL(url);
  const here = ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
  if (base.protocol !== "https:" && !(here && base.protocol === "http:"))
    throw Object.assign(new Error("Use an https address, or one on this computer."), { friendly: true });
  const target = `${base.href.replace(/\/+$/, "").replace(/\/chat\/completions$/, "")}/chat/completions`;
  let formats = ["json_schema", "json_object", null]; // not every server knows them all
  const ask = async (messages, { schema, name, signal, warm }, format) => {
    const response_format =
      format === "json_schema"
        ? { type: format, json_schema: { name, schema, strict: true } }
        : format
          ? { type: format }
          : undefined;
    const extra =
      format === "json_schema"
        ? []
        : [{ role: "system", content: `The JSON must follow this schema: ${JSON.stringify(schema)}` }];
    return fetch(target, {
      method: "POST",
      signal,
      referrerPolicy: "no-referrer",
      credentials: "omit",
      headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify({
        model,
        messages: [messages[0], ...extra, ...messages.slice(1)],
        ...(warm ? { temperature: 0.9 } : {}),
        response_format,
      }),
    });
  };
  return {
    kind: "remote",
    id: model,
    name: model,
    async complete(messages, options) {
      while (true) {
        let r;
        try {
          r = await ask(messages, options, formats[0]);
        } catch (error) {
          if (error.name === "AbortError") throw error;
          throw Object.assign(
            new Error(`${base.host} did not answer. It may be off, or it may not accept calls from web pages.`),
            { friendly: true },
          );
        }
        if ((r.status === 400 || r.status === 422) && formats.length > 1) {
          formats = formats.slice(1);
          continue;
        }
        if (r.status === 401 || r.status === 403)
          throw Object.assign(new Error(`${base.host} did not accept the key.`), { friendly: true });
        if (r.status === 429)
          throw Object.assign(new Error(`${base.host} says it is too many calls. Wait a little and try again.`), {
            friendly: true,
          });
        if (!r.ok) throw Object.assign(new Error(`${base.host} answered with error ${r.status}.`), { friendly: true });
        return jsonIn((await r.json()).choices?.[0]?.message?.content);
      }
    },
    close: () => {},
  };
}
