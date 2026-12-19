export const DAY = 86400000;
const dateFormats = new Map<string, Intl.DateTimeFormat>();
const clockFormats = new Map<string, Intl.DateTimeFormat>();
function formatter(
  cache: Map<string, Intl.DateTimeFormat>,
  zone: string,
  options: Intl.DateTimeFormatOptions,
) {
  let format = cache.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-GB", { timeZone: zone, ...options });
    if (cache.size >= 32) cache.clear();
    cache.set(zone, format);
  }
  return format;
}
export function validZone(zone: string) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}
export function dateKey(ms: number, zone: string) {
  const p = formatter(dateFormats, zone, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(ms);
  return ["year", "month", "day"]
    .map((k) => p.find((x) => x.type === k)!.value)
    .join("-");
}
export function clock(ms: number, zone: string) {
  return formatter(clockFormats, zone, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(ms);
}
export function stamp(ms: number, zone: string) {
  return `${dateKey(ms, zone)} ${clock(ms, zone)}`;
}
export function duration(ms: number) {
  const m = Math.max(0, Math.floor(ms / 60000));
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}
export function shiftDate(key: string, days: number) {
  return new Date(Date.parse(key + "T12:00:00Z") + days * DAY)
    .toISOString()
    .slice(0, 10);
}
// Binary search the first UTC millisecond belonging to a local calendar date (DST safe).
export function midnight(key: string, zone: string) {
  let lo = Date.parse(key + "T00:00:00Z") - 2 * DAY,
    hi = lo + 4 * DAY;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (dateKey(mid, zone) < key) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// Find 06:00 in local civil time instead of adding 24 hours across DST changes.
function sixAm(key: string, zone: string) {
  let lo = Date.parse(key + "T00:00:00Z") - 2 * DAY;
  let hi = lo + 4 * DAY;
  const target = key + " 06:00";
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (`${dateKey(mid, zone)} ${clock(mid, zone)}` < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
export function sessionWindow(now: number, zone: string) {
  const today = dateKey(now, zone);
  const day = now < sixAm(today, zone) ? shiftDate(today, -1) : today;
  return { start: sixAm(day, zone), end: sixAm(shiftDate(day, 1), zone) };
}
