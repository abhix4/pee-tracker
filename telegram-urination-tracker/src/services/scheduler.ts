import type { Env } from "../types";
import { user } from "../db/queries";
import { DAY, dateKey, clock, midnight, shiftDate, stamp } from "../utils/time";
import { summary } from "./statistics";
import { send } from "./telegram";
export async function notifyOnce(
  env: Env,
  key: string,
  id: number,
  chat: number,
  text: string,
  now: number,
) {
  const claim = await env.DB.prepare(
    "INSERT OR IGNORE INTO notifications(key,user_id,claimed_at) VALUES (?,?,?) RETURNING key",
  )
    .bind(key, id, now)
    .all();
  if (!claim.results.length) return;
  await send(env, chat, text);
  await env.DB.prepare("UPDATE notifications SET delivered_at=? WHERE key=?")
    .bind(now, key)
    .run();
}
export async function completeSessions(env: Env, now: number) {
  const u = await user(env.DB);
  if (!u) return;
  await env.DB.prepare(
    "UPDATE tracking_sessions SET status='completed',ended_at=scheduled_end_at WHERE user_id=? AND status='active' AND scheduled_end_at<=?",
  )
    .bind(u.id, now)
    .run();
  const expired = await env.DB.prepare(
    "SELECT id,started_at,scheduled_end_at FROM tracking_sessions WHERE user_id=? AND status='completed' AND NOT EXISTS (SELECT 1 FROM notifications WHERE key='session:' || tracking_sessions.id)",
  )
    .bind(u.id)
    .all<{ id: number; started_at: number; scheduled_end_at: number }>();
  for (const s of expired.results)
    await notifyOnce(
      env,
      `session:${s.id}`,
      u.id,
      u.telegramChatId,
      `⏱ Session #${s.id} complete\n${stamp(s.started_at, u.timezone)} → ${stamp(s.scheduled_end_at, u.timezone)}\n${await summary(env.DB, u.id, s.started_at, s.scheduled_end_at, u.timezone, true)}`,
      now,
    );
}
export async function scheduled(env: Env, now: number) {
  await completeSessions(env, now);
  const u = await user(env.DB);
  if (!u || !u.dailyReportEnabled || clock(now, u.timezone) < u.dailyReportTime)
    return;
  const date = dateKey(now, u.timezone);
  await notifyOnce(
    env,
    `daily:${date}`,
    u.id,
    u.telegramChatId,
    `📅 Daily report · ${date} (${u.timezone})\n${await summary(env.DB, u.id, midnight(date, u.timezone), now + 1, u.timezone)}`,
    now,
  );
  await env.DB.batch([
    env.DB.prepare("DELETE FROM confirmations WHERE expires_at < ?").bind(now),
    env.DB.prepare(
      "DELETE FROM notifications WHERE key LIKE 'daily:%' AND claimed_at < ?",
    ).bind(now - 90 * DAY),
  ]);
}
