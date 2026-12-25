/** Percent change vs a previous period; null when there is no usable baseline. */
export const pctChange = (current: number, previous: number | null | undefined): number | null => {
  if (previous === null || previous === undefined || !Number.isFinite(previous) || previous <= 0) {
    return null;
  }
  if (!Number.isFinite(current)) return null;
  return ((current - previous) / previous) * 100;
};

/** "↑ 12%" / "↓ 4%" / "—" for revenue comparison labels. */
export const formatPctChange = (current: number, previous: number | null | undefined): string => {
  const pct = pctChange(current, previous);
  if (pct === null) return "—";
  const rounded = Math.round(Math.abs(pct));
  if (rounded === 0) return "0%";
  return `${pct > 0 ? "↑" : "↓"} ${rounded}%`;
};
