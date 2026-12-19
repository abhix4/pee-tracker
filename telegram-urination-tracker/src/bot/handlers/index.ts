import type { Env, Update, Markup } from "../../types";
import {
  user,
  commit,
  logs,
  active,
  sessions,
  type Mutation,
} from "../../db/queries";
import { keyboard, inline, waterKeyboard, historyKeyboard } from "../keyboards";
import { help } from "../commands";
import {
  DAY,
  dateKey,
  shiftDate,
  midnight,
  stamp,
  duration,
  validZone,
  sessionWindow,
} from "../../utils/time";
import { statistics, summary, sessionText } from "../../services/statistics";
import { send, api } from "../../services/telegram";
import { completeSessions, notifyOnce } from "../../services/scheduler";
export async function handle(env: Env, update: Update, now = Date.now()) {
  const msg = update.message ?? update.callback_query!.message,
    chat = msg.chat.id,
    id = Number(env.ALLOWED_TELEGRAM_USER_ID),
    cb = update.callback_query;
  if (
    await env.DB.prepare("SELECT 1 FROM processed_updates WHERE update_id=?")
      .bind(update.update_id)
      .first()
  )
    return;
  const zone = validZone(env.DEFAULT_TIMEZONE)
    ? env.DEFAULT_TIMEZONE
    : "Asia/Kolkata";
  await env.DB.prepare(
    "INSERT OR IGNORE INTO users(id,telegram_user_id,telegram_chat_id,timezone,created_at,daily_report_time) VALUES (?,?,?,?,?,'06:00')",
  )
    .bind(id, id, chat, zone, now)
    .run();
  await completeSessions(env, now);
  const u = (await user(env.DB))!;
  const text = cb?.data ?? update.message?.text ?? "";
  let reply = "",
    markup: Markup | undefined = cb ? undefined : keyboard;
  const writes: Mutation[] = [];
  let after: (() => Promise<string>) | undefined;
  const add = (sql: string, args: unknown[] = []) => writes.push({ sql, args });
  if (text === "💧 Log Pee" || text === "/pee") {
    const previous = await env.DB.prepare(
      "SELECT created_at FROM urination_logs WHERE user_id=? ORDER BY created_at DESC,id DESC LIMIT 1",
    )
      .bind(id)
      .first<{ created_at: number }>();
    add(
      "INSERT INTO urination_logs(user_id,telegram_update_id,created_at) SELECT ?,?,? WHERE $fresh",
      [id, update.update_id, now],
    );
    after = async () => {
      const window = sessionWindow(now, u.timezone);
      const current = await logs(
        env.DB,
        id,
        window.start,
        Math.min(now + 1, window.end),
      );
      const rolling = await logs(env.DB, id, now - DAY, now + 1),
        today = await logs(
          env.DB,
          id,
          midnight(dateKey(now, u.timezone), u.timezone),
          now + 1,
        );
      return `💧 Visit recorded\n\n6 AM–6 AM: ${current.pee.length} visits\n${stamp(window.start, u.timezone)} → ${stamp(window.end, u.timezone)}\nWater this window: ${current.water.reduce((a, w) => a + w.amountMl, 0)} ml\n\nLast 24 hours: ${rolling.pee.length} visits\nToday: ${today.pee.length} visits\nPrevious visit: ${previous ? duration(now - previous.created_at) + " ago" : "—"}\nWater intake: ${rolling.water.reduce((a, w) => a + w.amountMl, 0)} ml\n\n${await sessionText(env.DB, id, u.timezone, now)}`;
    };
  } else if (text === "🥛 Log Water") {
    reply = "Choose water amount:";
    markup = waterKeyboard;
  } else if (text === "water:custom") {
    reply = "Send /water followed by the amount, for example /water 300.";
  } else if (text.startsWith("water:") || text.startsWith("/water")) {
    const amount = text.startsWith("water:")
      ? text.slice(6)
      : text.slice(6).trim();
    if (
      !/^\d{1,5}$/.test(amount) ||
      Number(amount) < 1 ||
      Number(amount) > 10000
    )
      reply =
        "Use /water 300. Amount must be a whole number from 1 to 10,000 ml.";
    else {
      add(
        "INSERT INTO water_logs(user_id,amount_ml,telegram_update_id,created_at) SELECT ?,?,?,? WHERE $fresh",
        [id, Number(amount), update.update_id, now],
      );
      after = async () => {
        const window = sessionWindow(now, u.timezone);
        const current = await logs(
          env.DB,
          id,
          window.start,
          Math.min(now + 1, window.end),
        );
        const l = await logs(env.DB, id, now - DAY, now + 1);
        return `🥛 Recorded ${amount} ml\n6 AM–6 AM: ${current.pee.length} visits · ${current.water.reduce((a, w) => a + w.amountMl, 0)} ml\nLast 24 hours: ${l.water.reduce((a, w) => a + w.amountMl, 0)} ml\n\n${await sessionText(env.DB, id, u.timezone, now)}`;
      };
    }
  } else if (text === "📊 Statistics" || text === "/stats") {
    after = () => statistics(env.DB, id, u.timezone, now);
  } else if (text === "⏱ Session" || text === "session:show") {
    after = () => sessionText(env.DB, id, u.timezone, now);
    const s = await active(env.DB, id);
    markup = inline([
      [s ? ["End Session", "session:end"] : ["Start Session", "session:start"]],
    ]);
  } else if (text === "session:start") {
    const window = sessionWindow(now, u.timezone);
    add(
      "INSERT INTO tracking_sessions(user_id,started_at,scheduled_end_at,status) SELECT ?,?,?,'active' WHERE $fresh AND NOT EXISTS (SELECT 1 FROM tracking_sessions WHERE user_id=? AND status='active')",
      [id, window.start, window.end, id],
    );
    after = () => sessionText(env.DB, id, u.timezone, now);
    markup = inline([[["End Session", "session:end"]]]);
  } else if (text === "session:end") {
    const s = await active(env.DB, id);
    if (!s) reply = "No active session.";
    else {
      add(
        "UPDATE tracking_sessions SET ended_at=?,status='ended' WHERE id=? AND status='active' AND $fresh",
        [now, s.id],
      );
      after = async () =>
        `⏱ Session #${s.id} ended\n${stamp(s.startedAt, u.timezone)} → ${stamp(now, u.timezone)}\n${await summary(env.DB, id, s.startedAt, now + 1, u.timezone, true)}`;
    }
  } else if (text === "↩️ Undo" || text === "/undo") {
    const latest = await env.DB.prepare(
      "SELECT id,kind FROM (SELECT id,created_at,telegram_update_id,'pee' kind FROM urination_logs WHERE user_id=? UNION ALL SELECT id,created_at,telegram_update_id,'water' kind FROM water_logs WHERE user_id=?) ORDER BY created_at DESC,telegram_update_id DESC LIMIT 1",
    )
      .bind(id, id)
      .first<{ id: number; kind: string }>();
    if (!latest) reply = "Nothing to undo.";
    else {
      add(
        `DELETE FROM ${latest.kind === "pee" ? "urination_logs" : "water_logs"} WHERE id=? AND user_id=? AND $fresh`,
        [latest.id, id],
      );
      reply = `↩️ Removed latest ${latest.kind === "pee" ? "visit" : "water entry"}.`;
    }
  } else if (text === "📅 History") {
    reply = "Choose history period:";
    markup = historyKeyboard;
  } else if (text === "history:sessions") {
    const rows = await sessions(env.DB, id);
    reply = "⏱ Previous sessions";
    for (const s of rows) {
      reply += `\n\n#${s.id} ${s.status}\n${stamp(s.startedAt, u.timezone)} → ${stamp(s.endedAt ?? Math.min(now, s.scheduledEndAt), u.timezone)}\n${await summary(env.DB, id, s.startedAt, (s.endedAt ?? Math.min(now, s.scheduledEndAt)) + (s.status === "completed" ? 0 : 1), u.timezone)}`;
    }
    if (!rows.length) reply += "\nNo sessions yet.";
  } else if (/^history:(today|yesterday|7|30)$/.test(text)) {
    const period = text.slice(8),
      today = dateKey(now, u.timezone),
      start =
        period === "yesterday"
          ? shiftDate(today, -1)
          : shiftDate(today, -(Number(period) || 1) + 1),
      end = period === "yesterday" ? today : shiftDate(today, 1);
    const l = await logs(
      env.DB,
      id,
      midnight(start, u.timezone),
      midnight(end, u.timezone),
    );
    const days = new Map<string, { pee: number; water: number }>();
    for (const p of l.pee) {
      const key = dateKey(p.createdAt, u.timezone);
      const v = days.get(key) ?? { pee: 0, water: 0 };
      v.pee++;
      days.set(key, v);
    }
    for (const w of l.water) {
      const key = dateKey(w.createdAt, u.timezone);
      const v = days.get(key) ?? { pee: 0, water: 0 };
      v.water += w.amountMl;
      days.set(key, v);
    }
    reply =
      `📅 History (${u.timezone})\n` +
      ([...days]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([d, v]) => `${d}: ${v.pee} visits · ${v.water} ml`)
        .join("\n") || "No records.");
    markup = historyKeyboard;
  } else if (text === "⚙️ Settings") {
    reply = `Timezone: ${u.timezone}\nDaily report: ${u.dailyReportEnabled ? "06:00 IST" : "off"}\n\n/timezone Asia/Kolkata\n/report on\n/report off`;
    markup = inline([[["Delete all personal data…", "delete:all"]]]);
  } else if (text.startsWith("/timezone ")) {
    const z = text.slice(10).trim();
    if (!validZone(z))
      reply = "Invalid IANA timezone. Example: /timezone Asia/Kolkata";
    else {
      add("UPDATE users SET timezone=? WHERE id=? AND $fresh", [z, id]);
      reply = `Timezone set to ${z}.`;
    }
  } else if (text.startsWith("/report ")) {
    const t = text.slice(8).trim();
    if (t === "off") {
      add("UPDATE users SET daily_report_enabled=0 WHERE id=? AND $fresh", [
        id,
      ]);
      reply = "Daily reports disabled.";
    } else if (t === "on" || t === "06:00") {
      add(
        "UPDATE users SET daily_report_enabled=1,daily_report_time=? WHERE id=? AND $fresh",
        ["06:00", id],
      );
      reply =
        "Daily reports enabled at 6:00 AM IST, covering the last completed 6 AM–6 AM window.";
    } else reply = "Reports run at 6:00 AM IST. Use /report on or /report off.";
  } else if (
    text === "/delete" ||
    text === "delete:all" ||
    text === "delete:history"
  ) {
    const token = crypto.randomUUID().slice(0, 16),
      action = text === "delete:history" ? "history" : "all";
    add(
      "INSERT INTO confirmations(token,user_id,action,expires_at) SELECT ?,?,?,? WHERE $fresh",
      [token, id, action, now + 5 * 60000],
    );
    reply =
      action === "all"
        ? "Delete all personal data, including settings and sessions? This cannot be undone."
        : "Delete all visit and water history and tracking sessions? This cannot be undone.";
    markup = inline([
      [
        ["Confirm deletion", `confirm:${token}`],
        ["Cancel", "cancel"],
      ],
    ]);
  } else if (text.startsWith("confirm:")) {
    const token = text.slice(8);
    const c = await env.DB.prepare(
      "SELECT action FROM confirmations WHERE token=? AND user_id=? AND expires_at>?",
    )
      .bind(token, id, now)
      .first<{ action: string }>();
    if (!c) reply = "Confirmation expired or already used.";
    else {
      const guard =
        " AND EXISTS (SELECT 1 FROM confirmations WHERE token=? AND user_id=? AND expires_at>?)";
      for (const table of ["urination_logs", "water_logs", "tracking_sessions"])
        add(`DELETE FROM ${table} WHERE user_id=? AND $fresh${guard}`, [
          id,
          token,
          id,
          now,
        ]);
      if (c.action === "all")
        add(`DELETE FROM users WHERE id=? AND $fresh${guard}`, [
          id,
          token,
          id,
          now,
        ]);
      add("DELETE FROM confirmations WHERE token=? AND user_id=? AND $fresh", [
        token,
        id,
      ]);
      reply = "Personal data deleted.";
    }
  } else if (text === "cancel") {
    reply = "Cancelled.";
    add("DELETE FROM confirmations WHERE user_id=? AND $fresh", [id]);
  } else if (["❓ Help", "/help", "/start"].includes(text)) {
    reply = help;
  } else reply = "Use the keyboard or /help.";
  const fresh = await commit(env.DB, update.update_id, now, writes);
  if (!fresh) return;
  if (cb)
    await api(env, "answerCallbackQuery", { callback_query_id: cb.id }).catch(
      () => {},
    );
  await send(env, chat, after ? await after() : reply, markup);
}
