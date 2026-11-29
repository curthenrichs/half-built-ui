/* Field's pure helpers. A slider's segments give it Meter's ticks, with
   0 or less meaning a plain bar as on Meter itself; the tick count rides
   an inline custom property that must survive a consumer's own style. */

export function rangeTicks(
  type: string,
  segments: number | undefined,
): number | undefined {
  if (type !== "range" || segments === undefined) return undefined;
  if (!Number.isFinite(segments)) return undefined;

  const n = Math.round(segments);

  return n > 0 ? n : undefined;
}

export function mergeStyle(
  ...parts: (string | undefined)[]
): string | undefined {
  const kept = parts.filter((p): p is string => p !== undefined && p !== "");

  return kept.length > 0 ? kept.join(" ") : undefined;
}
