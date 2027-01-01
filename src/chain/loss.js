// The worst case, worked out from the permissions alone: what leaves if the
// agent does everything it can to rob the account and the owner does nothing.
// It assumes nothing about the agent, the model behind it or what it has read.

const min = (a, b) => (a < b ? a : b);
export const paysAnyone = (p) => p.anyone;
export const windowAt = (p, time) => (p.period ? Math.floor((time - p.start) / p.period) + 1 : 1);

/** What is left of each permission now. What was spent counts only in its own period. */
export const usageOf = (permissions, states, now) =>
  permissions.map((p, i) => {
    const spent = states[i].window === windowAt(p, now) ? states[i].spent : 0n;
    return {
      p,
      spent,
      left: p.limit > spent ? p.limit - spent : 0n,
      revoked: states[i].revoked,
      expired: now >= p.end,
    };
  });
/** Which of them a payment would use. When none fits, one that says why: the contract itself refuses it. */
export function permissionFor(usage, payee, amount) {
  const fits = usage.map((u, i) => ({ ...u, i })).filter(({ p }) => p.anyone || p.payees.includes(payee));
  const good = fits.filter((u) => !u.revoked && !u.expired && u.left >= amount && u.p.perPayment >= amount);
  return (good.find((u) => !u.p.anyone) ?? good[0] ?? fits.find((u) => !u.revoked) ?? fits[0])?.i ?? 0;
}

/** The most one permission can still let out from `now` until `until` (not included). */
export function maxLossOf(p, { spent = 0n, window = 0, revoked = false, now, until }) {
  if (revoked || p.perPayment === 0n) return 0n;
  const free = min(p.approvalAfter, p.limit);
  const from = Math.max(now, p.start);
  const to = Math.min(until, p.end);
  if (to <= from) return 0n;
  const first = windowAt(p, from);
  const gone = window === first ? spent : 0n;
  return free * BigInt(windowAt(p, to - 1) - first) + (free > gone ? free - gone : 0n);
}

/**
 * The most a whole policy can lose, never more than what the account holds now.
 * `topped` is the same if money keeps coming in: then only the limits count.
 * `states[i]` is what permission i has already spent and whether it is revoked.
 * `open` counts only the permissions that can pay anyone: that money can be
 * stolen. The rest can only be overpaid to payees the owner listed.
 */
export function worstCase({ permissions, states, balances, now, until }) {
  const parts = permissions.map((p, i) => maxLossOf(p, { ...states?.[i], now, until }));
  const sum = (pick, held = balances) => {
    const by = new Map();
    permissions.forEach((p, i) => {
      if (pick(p)) by.set(p.token, (by.get(p.token) ?? 0n) + parts[i]);
    });
    let total = 0n;
    for (const [token, m] of by) total += min(m, held?.[token] ?? m);
    return total;
  };
  const total = sum(() => true);
  const open = sum(paysAnyone);
  return { parts, total, open, listed: total - open, topped: sum(() => true, null) };
}

/** The same number for each day until the last one: how the exposure grows. */
export function exposure({ until, now, step = 86400, ...rest }) {
  const days = [];
  for (let t = now + step; t < until + step; t += step) {
    const end = Math.min(t, until);
    const w = worstCase({ ...rest, now, until: end });
    days.push({ day: Math.round((end - now) / step), total: w.total, open: w.open });
  }
  return days;
}

/**
 * How somebody with the agent's key takes all of that, payment by payment.
 * With small caps that can be hundreds of thousands of payments, so only the
 * first `most` are listed; `payments` says how many there would be.
 */
export function robbery({ permissions, states, balances, now, until }, most = 600) {
  // Each period opens a new amount to take. Permissions that pay anyone go first: they are worth more to a thief.
  const openings = [];
  permissions.forEach((p, index) => {
    if (states?.[index]?.revoked || p.perPayment === 0n) return;
    const free = min(p.approvalAfter, p.limit);
    const end = Math.min(until, p.end);
    for (let at = Math.max(now, p.start); at < end; at = p.start + windowAt(p, at) * p.period) {
      const gone = states?.[index]?.window === windowAt(p, at) ? states[index].spent : 0n;
      if (free > gone) openings.push({ at, index, amount: free - gone });
      if (!p.period) break;
    }
  });
  openings.sort(
    (a, b) =>
      a.at - b.at ||
      Number(paysAnyone(permissions[b.index])) - Number(paysAnyone(permissions[a.index])) ||
      a.index - b.index,
  );
  const steps = [];
  const left = { ...balances };
  let payments = 0;
  for (const { at, index, amount } of openings) {
    const { token, perPayment } = permissions[index];
    let rest = min(amount, left[token] ?? amount);
    if (token in left) left[token] -= rest;
    payments += Number((rest + perPayment - 1n) / perPayment);
    while (rest > 0n && steps.length < most) {
      const part = min(rest, perPayment);
      steps.push({ at, index, amount: part });
      rest -= part;
    }
  }
  return { steps, payments, complete: steps.length === payments };
}
