// Fetch for an agent, on somebody's own computer. The address comes from the
// agent, and so perhaps from an attacker: it must not lead into the owner's
// network. The name is looked up once and that same address is the one used.
import { lookup } from "node:dns/promises";
import { request as http } from "node:http";
import { request as https } from "node:https";
import { BlockList, isIP } from "node:net";

const inside = new BlockList();
for (const [a, n] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
])
  inside.addSubnet(a, n, "ipv4");
for (const [a, n] of [
  ["::", 96],
  ["64:ff9b::", 96],
  ["64:ff9b:1::", 48],
  ["100::", 64],
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["fc00::", 7],
  ["fe80::", 10],
  ["fec0::", 10],
  ["ff00::", 8],
])
  inside.addSubnet(a, n, "ipv6");
/** Whether an address belongs to this computer, its network or nobody at all. */
export const isInside = (ip) => {
  const v = isIP(ip);
  if (!v) return true;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return isInside(mapped[1]);
  if (/^::ffff:/i.test(ip)) return true;
  return inside.check(ip, v === 4 ? "ipv4" : "ipv6");
};

/** Hosts as the owner writes them: api.example.com, or api.example.com:8443. With =0.5 at the end, no request to it may cost more than that. */
export const hostsOf = (list = []) =>
  new Map(
    list.map((x) => {
      const no = (m) => {
        throw Object.assign(new Error(m), { friendly: true });
      };
      const [, h, most] = /^([^=]*)(?:=(.*))?$/s.exec(String(x));
      let u;
      try {
        u = new URL(`https://${h}`);
      } catch {
        /* said below */
      }
      if (!u || u.host !== h.toLowerCase())
        no(`“${h}” is not a host. Write it without https:// and without a path, for example api.example.com.`);
      if (most !== undefined && !(/^\d+(\.\d{1,6})?$/.test(most) && Number(most) > 0))
        no(`“${most}” is not an amount. Write the most that one request may cost in euros, for example ${u.host}=0.5.`);
      return [u.host, most === undefined ? null : Number(most)];
    }),
  );
export const MOST_BYTES = 200_000;
/** `only` is the hosts that the owner named. Even a request that pays nothing can carry a secret out, in its address or in the name that is looked up, so it is checked before both. `null` is no list. */
export function safeFetch({
  only = null,
  allowLocal = false,
  find = (host) => lookup(host, { all: true }),
  timeout = 30_000,
  most = 60_000,
} = {}) {
  return async (address, { method = "GET", headers = {}, body } = {}) => {
    const url = new URL(address);
    const no = (message) => {
      throw Object.assign(new Error(message), { friendly: true });
    };
    if (url.protocol !== "https:" && !(allowLocal && url.protocol === "http:")) no("Only https addresses can be used.");
    if (url.username || url.password) no("An address with a password in it is not used.");
    if (only && !only.has(url.host))
      no(
        `${url.host} is not a seller that the owner allowed, so nothing was sent to it. The owner can allow it with --seller ${url.host}.`,
      );
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const found = isIP(host)
      ? [{ address: host, family: isIP(host) }]
      : await find(host).catch(() => no(`${host} could not be found.`));
    if (!found.length) no(`${host} could not be found.`);
    if (!allowLocal && found.some((x) => isInside(x.address)))
      no("That address leads into this computer or its own network.");
    return new Promise((resolve, reject) => {
      // Waiting is limited in total too: a server that sends one byte now and then could keep the agent busy for ever.
      const r = (url.protocol === "https:" ? https : http)(
        url,
        {
          method,
          headers,
          timeout,
          signal: AbortSignal.timeout(most),
          lookup: (_, options, done) =>
            options?.all ? done(null, [found[0]]) : done(null, found[0].address, found[0].family),
        },
        (answer) => {
          const parts = [];
          let size = 0;
          answer.on("data", (d) => {
            size += d.length;
            if (size > MOST_BYTES) {
              r.destroy();
              reject(Object.assign(new Error("The answer is too long."), { friendly: true }));
            } else parts.push(d);
          });
          answer.on("end", () => {
            const h = new Headers();
            for (const [k, v] of Object.entries(answer.headers)) for (const x of [v].flat()) h.append(k, x);
            const none = [101, 204, 205, 304].includes(answer.statusCode);
            resolve(new Response(none ? null : Buffer.concat(parts), { status: answer.statusCode, headers: h }));
          }); // a redirect is an answer like any other: nobody follows it
          answer.on("error", () =>
            reject(Object.assign(new Error(`${host} did not finish its answer.`), { friendly: true })),
          );
        },
      );
      r.on("timeout", () => r.destroy(Object.assign(new Error(`${host} did not answer in time.`), { friendly: true })));
      r.on("error", (e) =>
        reject(e.friendly ? e : Object.assign(new Error(`${host} could not be reached.`), { friendly: true })),
      );
      r.end(body);
    });
  };
}
