export function median(values: number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function percent(ratio: number): string {
  return `${ratio > 0 ? "+" : ""}${(ratio * 100).toFixed(1)}%`;
}

/** A 95% interval on the median, from order statistics. It assumes no distribution. */
export function medianInterval(ratios: number[]): string {
  const sorted = ratios.toSorted((a, b) => a - b);
  const count = sorted.length;
  if (count < 6) return "too few rounds";
  const low = Math.max(0, Math.floor(count / 2 - 0.98 * Math.sqrt(count)) - 1);
  return `${percent(sorted[low])} to ${percent(sorted[count - 1 - low])}`;
}
