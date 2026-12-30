const grouped = new Intl.NumberFormat("en-US");

/** "1,234,567", the same in both languages. */
export function formatNumber(value: number): string {
  return grouped.format(value);
}
