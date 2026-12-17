/** Validate the written calendar day before JavaScript can normalize overflow. */
export function isCalendarDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  if (year < 1 || month < 1 || month > 12 || day < 1) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return (
    day <=
    [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
  );
}

/** Accept a calendar day or ISO timestamp, preserving offsets and fractions. */
export function isCalendarDateOrTimestamp(value: string): boolean {
  if (!isCalendarDay(value.slice(0, 10))) return false;
  if (value.length === 10) return true;
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/.test(
      value,
    )
  )
    return false;
  // Date.parse permits 24:00 normalization; timestamps must use an actual hour.
  if (
    Number(value.slice(11, 13)) > 23 ||
    Number(value.slice(14, 16)) > 59 ||
    (value[16] === ":" && Number(value.slice(17, 19)) > 59)
  )
    return false;
  return Number.isFinite(Date.parse(normalizeCalendarTimestamp(value)));
}

/** Calendar days stay days; timestamps without an explicit zone use UTC. */
export function normalizeCalendarTimestamp(value: string): string {
  return value.length > 10 && !/(?:Z|[+-]\d{2}:?\d{2})$/.test(value) ? `${value}Z` : value;
}
