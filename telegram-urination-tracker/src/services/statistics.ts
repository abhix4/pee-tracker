import { logs, active } from "../db/queries";
import {
  DAY,
  dateKey,
  midnight,
  stamp,
  duration,
  sessionWindow,
} from "../utils/time";
export function intervals(times: number[]) {
  const gaps = times.slice(1).map((t, i) => t - times[i]);
  return gaps.length
    ? `Average interval: ${duration(gaps.reduce((a, b) => a + b, 0) / gaps.length)}\nShortest: ${duration(Math.min(...gaps))} · Longest: ${duration(Math.max(...gaps))}`
    : "Intervals: need at least two visits";
}
export async function summary(
  db: D1Database,
  id: number,
  start: number,
  end: number,
  zone: string,
  list = false,
) {
  const { pee, water } = await logs(db, id, start, end);
  const times = pee.map((p) => p.createdAt);
  return `Visits: ${pee.length}\nWater: ${water.reduce((a, w) => a + w.amountMl, 0).toLocaleString("en-US")} ml\n${intervals(times)}\nFirst: ${times.length ? stamp(times[0], zone) : "—"}\nLast: ${times.length ? stamp(times.at(-1)!, zone) : "—"}${list && times.length ? "\n\nVisit timestamps:\n" + times.map((t) => stamp(t, zone)).join("\n") : ""}`;
}
export async function sessionText(
  db: D1Database,
  id: number,
  zone: string,
  now: number,
) {
  const s = await active(db, id);
  if (!s) return "No active session.";
  const end = Math.min(now, s.scheduledEndAt);
  return `Active session #${s.id} (6 AM–6 AM)\nFrom: ${stamp(s.startedAt, zone)}\nUntil: ${stamp(s.scheduledEndAt, zone)}\nElapsed: ${duration(end - s.startedAt)}\nRemaining: ${duration(s.scheduledEndAt - now)}\n${await summary(db, id, s.startedAt, Math.min(now + 1, s.scheduledEndAt), zone)}`;
}
export async function statistics(
  db: D1Database,
  id: number,
  zone: string,
  now: number,
) {
  const today = await logs(db, id, midnight(dateKey(now, zone), zone), now + 1);
  const window = sessionWindow(now, zone);
  const previous = await db
    .prepare(
      "SELECT created_at FROM urination_logs WHERE user_id=? ORDER BY created_at DESC,id DESC LIMIT 1",
    )
    .bind(id)
    .first<{ created_at: number }>();
  return `📊 6 AM–6 AM (${zone})\n${stamp(window.start, zone)} → ${stamp(window.end, zone)}\n${await summary(db, id, window.start, Math.min(now + 1, window.end), zone, true)}\n\nLast 24 hours\n${await summary(db, id, now - DAY, now + 1, zone)}\n\nToday: ${today.pee.length} visits\nSince last visit: ${previous ? duration(now - previous.created_at) : "—"}\n\n${await sessionText(db, id, zone, now)}`;
}
