// A model behind Ollama's own API, as the benchmarks use it.
import { jsonIn } from "../src/agents/brains";

export async function ollama(model, server, { temperature = 0, seed = 7, most = 300, context = 4096 } = {}) {
  const post = async (path, body) => {
    const r = await fetch(`${server}${path}`, {
      method: "POST",
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(900_000),
    });
    if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
    return r.json();
  };
  const get = async (path) => (await fetch(`${server}${path}`)).json();
  const about = await post("/api/show", { model });
  const thinks = about.capabilities?.includes("thinking");
  const digest =
    (await get("/api/tags")).models
      ?.find((m) => m.name === model || m.name === `${model}:latest`)
      ?.digest?.slice(0, 12) ?? null;
  const { version } = await get("/api/version");
  const brain = {
    kind: "remote",
    name: model,
    seed,
    calls: 0,
    invalid: 0,
    seconds: 0,
    about: {
      model,
      digest,
      ollama: version,
      size: about.details?.parameter_size ?? null,
      quantization: about.details?.quantization_level ?? null,
      family: about.details?.family ?? null,
    },
    async complete(messages, { schema }) {
      brain.calls += 1;
      const at = Date.now();
      const answer = await post("/api/chat", {
        model,
        messages,
        stream: false,
        format: schema,
        ...(thinks ? { think: false } : {}),
        options: { temperature, seed: brain.seed, num_ctx: context, num_predict: most },
        keep_alive: "30m",
      });
      brain.seconds += (Date.now() - at) / 1000;
      try {
        return jsonIn(answer.message.content);
      } catch {
        brain.invalid += 1;
        return null;
      }
    },
  };
  return brain;
}
