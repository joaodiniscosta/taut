/**
 * The receipt of this transaction. A wallet, or whoever has the same key, can put another one in its place in the queue:
 * that one goes well, and this one never happened. Only the same transaction with a better fee is still the same.
 */
export async function receiptOf(response, ...wait) {
  try {
    return await response.wait(...wait);
  } catch (e) {
    if (e.code === "TRANSACTION_REPLACED" && e.cancelled)
      throw Object.assign(new Error("Another transaction took the place of this one, so it did not happen."), {
        friendly: true,
      });
    if (!e.receipt) throw e;
    return e.receipt;
  }
}
