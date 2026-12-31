/**
 * Allocate a batch evenly across model IDs, assigning remainder cases in
 * selection order.
 */
export function splitBatch(
  total: number,
  modelIds: string[],
): Record<string, number> {
  const shares: Record<string, number> = {};
  if (modelIds.length === 0) return shares;

  const batchTotal =
    Number.isFinite(total) && total > 0 ? Math.floor(total) : 0;
  const baseShare = Math.floor(batchTotal / modelIds.length);
  const remainder = batchTotal % modelIds.length;

  modelIds.forEach((modelId, index) => {
    shares[modelId] = baseShare + (index < remainder ? 1 : 0);
  });

  return shares;
}
