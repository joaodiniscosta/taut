/** JSON with the big numbers of the chain in it, as text. */
export const toJson = (o, space) => JSON.stringify(o, (_, v) => (typeof v === "bigint" ? String(v) : v), space);
