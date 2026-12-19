import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { readFileSync, readdirSync } from "node:fs";
import worker from "../src/index";
import { handle } from "../src/bot/handlers";
import { scheduled } from "../src/services/scheduler";
import { logs, commit } from "../src/db/queries";
import { DAY, midnight, dateKey, sessionWindow } from "../src/utils/time";
import type { Env, Update } from "../src/types";
let mf: Miniflare, env: Env;
const now = Date.parse("2026-12-19T10:00:00Z");
function update(id: number, text: string): Update {
  return {
    update_id: id,
    message: {
      message_id: id,
      from: { id: 123 },
      chat: { id: 123, type: "private" },
      text,
    },
  };
}
async function count(table: string) {
  return Number(
    (await env.DB.prepare(`SELECT count(*) n FROM ${table}`).first<{
      n: number;
    }>())!.n,
  );
}
beforeEach(async () => {
  mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: 'export default {fetch(){return new Response("ok")}}',
      d1Databases: ["DB"],
      compatibilityDate: "2026-12-01",
    }),
  );
  env = {
    DB: (await mf.getD1Database("DB")) as unknown as D1Database,
    TELEGRAM_BOT_TOKEN: "test",
    TELEGRAM_WEBHOOK_SECRET: "secret",
    ALLOWED_TELEGRAM_USER_ID: "123",
    DEFAULT_TIMEZONE: "Asia/Kolkata",
  };
  for (const f of readdirSync("migrations").filter((f) => f.endsWith(".sql"))) {
    for (const sql of readFileSync("migrations/" + f, "utf8").split(
      "--> statement-breakpoint",
    ))
      if (sql.trim()) await env.DB.prepare(sql).run();
  }
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response('{"ok":true}', {
          headers: { "content-type": "application/json" },
        }),
    ),
  );
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await mf.dispose();
});
describe("bot with real local D1", () => {
  it("logs visits once despite duplicate deliveries", async () => {
    await Promise.all([
      handle(env, update(1, "💧 Log Pee"), now),
      handle(env, update(1, "💧 Log Pee"), now),
    ]);
    expect(await count("urination_logs")).toBe(1);
    expect(await count("processed_updates")).toBe(1);
  });
  it("logs water and rejects invalid amounts", async () => {
    await handle(env, update(1, "/water 250"), now);
    await handle(env, update(2, "/water -1"), now);
    await handle(env, update(3, "/water 10001"), now);
    expect(await count("water_logs")).toBe(1);
    expect((await logs(env.DB, 123, now, now + 1)).water[0].amountMl).toBe(250);
  });
  it("shows 6 AM totals without a session and resets at the exact boundary", async () => {
    const boundary = Date.parse("2026-12-19T00:30:00Z");
    await handle(env, update(1, "/pee"), boundary - 1);
    await handle(env, update(2, "/pee"), boundary);
    await handle(env, update(3, "/pee"), now);
    const messages = () =>
      vi
        .mocked(fetch)
        .mock.calls.map(([, options]) => JSON.parse(String(options!.body)).text)
        .filter(Boolean);
    expect(messages().at(-1)).toContain("6 AM–6 AM: 2 visits");
    await handle(env, update(4, "/water 250"), now + 1);
    expect(messages().at(-1)).toContain("6 AM–6 AM: 2 visits · 250 ml");
    await handle(env, update(5, "/stats"), now + 2);
    expect(messages().at(-1)).toContain(
      "📊 6 AM–6 AM (Asia/Kolkata)\n2026-12-19 06:00 → 2026-12-20 06:00\nVisits: 2\nWater: 250 ml",
    );
    expect(await count("tracking_sessions")).toBe(0);
    await handle(env, update(6, "/pee"), boundary + DAY);
    expect(messages().at(-1)).toContain("6 AM–6 AM: 1 visits");
  });
  it("uses rolling UTC timestamp boundaries", async () => {
    await handle(env, update(1, "/pee"), now - DAY - 1);
    await handle(env, update(2, "/pee"), now - DAY);
    await handle(env, update(3, "/pee"), now);
    expect((await logs(env.DB, 123, now - DAY, now + 1)).pee).toHaveLength(2);
  });
  it("calculates local days across midnight and DST", () => {
    expect(midnight("2026-12-19", "Asia/Kolkata")).toBe(
      Date.parse("2026-12-18T18:30:00Z"),
    );
    const a = midnight("2026-03-08", "America/New_York"),
      b = midnight("2026-03-09", "America/New_York");
    expect(b - a).toBe(23 * 3600000);
    expect(dateKey(a, "America/New_York")).toBe("2026-03-08");
  });
  it("uses the current 6 AM window before, at and after the boundary", () => {
    const boundary = Date.parse("2026-12-19T00:30:00Z");
    expect(sessionWindow(boundary - 1, "Asia/Kolkata")).toEqual({
      start: boundary - DAY,
      end: boundary,
    });
    expect(sessionWindow(boundary, "Asia/Kolkata")).toEqual({
      start: boundary,
      end: boundary + DAY,
    });
    expect(sessionWindow(now, "Asia/Kolkata")).toEqual({
      start: boundary,
      end: boundary + DAY,
    });
    const dst = sessionWindow(
      Date.parse("2026-03-07T18:00:00Z"),
      "America/New_York",
    );
    expect(dst.end - dst.start).toBe(23 * 3600000);
  });
  it("includes earlier logs in the 6 AM window and completes exactly at 6 AM", async () => {
    const { start, end } = sessionWindow(now, "Asia/Kolkata");
    await handle(env, update(1, "/pee"), start - 1);
    await handle(env, update(2, "/pee"), start);
    await handle(env, update(3, "/water 250"), start + 1);
    await handle(env, update(4, "session:start"), now);
    const s = await env.DB.prepare("SELECT * FROM tracking_sessions").first();
    expect(s!.started_at).toBe(start);
    expect(s!.scheduled_end_at).toBe(end);
    expect((await logs(env.DB, 123, start, end)).pee).toHaveLength(1);
    await scheduled(env, end - 1);
    expect(
      (await env.DB.prepare("SELECT status FROM tracking_sessions").first())!
        .status,
    ).toBe("active");
    await handle(env, update(5, "/pee"), end);
    expect((await logs(env.DB, 123, start, end)).pee).toHaveLength(1);
    expect(
      (await env.DB.prepare("SELECT ended_at FROM tracking_sessions").first())!
        .ended_at,
    ).toBe(end);
    await scheduled(env, end + 60000);
    expect(await count("notifications")).toBe(1);
  });
  it("allows one session and completes with one notification", async () => {
    await handle(env, update(1, "session:start"), now);
    await handle(env, update(2, "session:start"), now + 1);
    expect(await count("tracking_sessions")).toBe(1);
    await scheduled(env, now + DAY);
    await scheduled(env, now + DAY + 60000);
    expect(
      (await env.DB.prepare("SELECT status FROM tracking_sessions").first())!
        .status,
    ).toBe("completed");
    expect(await count("notifications")).toBe(1);
  });
  it("ends sessions manually and undoes the newest entry", async () => {
    await handle(env, update(1, "session:start"), now);
    await handle(env, update(2, "/pee"), now + 1);
    await handle(env, update(3, "/water 100"), now + 2);
    await handle(env, update(4, "↩️ Undo"), now + 3);
    expect(await count("water_logs")).toBe(0);
    expect(await count("urination_logs")).toBe(1);
    await handle(env, update(5, "session:end"), now + 4);
    expect(
      (await env.DB.prepare("SELECT status FROM tracking_sessions").first())!
        .status,
    ).toBe("ended");
  });
  it("reports the completed 6 AM window and rejects custom report times", async () => {
    const end = Date.parse("2026-12-20T00:30:00Z");
    await handle(env, update(1, "/report 21:00"), now);
    expect(
      (await env.DB.prepare("SELECT daily_report_enabled FROM users").first())!
        .daily_report_enabled,
    ).toBe(0);
    await handle(env, update(2, "/report on"), now);
    await handle(env, update(3, "/pee"), end - DAY - 1);
    await handle(env, update(4, "/pee"), end - DAY);
    await handle(env, update(5, "/pee"), end - 1);
    await handle(env, update(6, "/pee"), end);
    await scheduled(env, end);
    const messages = vi
      .mocked(fetch)
      .mock.calls.map(([, options]) => JSON.parse(String(options!.body)).text)
      .filter(Boolean);
    expect(messages.at(-1)).toContain(
      "2026-12-19 06:00 → 2026-12-20 06:00\nVisits: 2",
    );
    await scheduled(env, end + 60000);
    expect(await count("notifications")).toBe(1);
    await handle(env, update(7, "/report off"), end + 1);
    await scheduled(env, end + DAY);
    expect(await count("notifications")).toBe(1);
  });
  it("deduplicates daily reports even with overlapping cron runs", async () => {
    await handle(env, update(1, "/report on"), now);
    await Promise.all([scheduled(env, now), scheduled(env, now)]);
    expect(await count("notifications")).toBe(1);
  });
  it("does not resend notifications after Telegram failure", async () => {
    await handle(env, update(1, "/report on"), now);
    vi.mocked(fetch).mockRejectedValueOnce(new Error("network"));
    await expect(scheduled(env, now)).rejects.toThrow();
    await scheduled(env, now + 60000);
    expect(await count("notifications")).toBe(1);
    expect(
      (await env.DB.prepare("SELECT delivered_at FROM notifications").first())!
        .delivered_at,
    ).toBeNull();
  });
  it("requires a valid, single-use confirmation for deletion", async () => {
    await handle(env, update(1, "/pee"), now);
    await handle(env, update(2, "confirm:invalid"), now);
    expect(await count("urination_logs")).toBe(1);
    await handle(env, update(3, "/delete"), now);
    const c = await env.DB.prepare("SELECT token FROM confirmations").first<{
      token: string;
    }>();
    await handle(env, update(4, "confirm:" + c!.token), now + 1);
    expect(await count("users")).toBe(0);
    expect(await count("urination_logs")).toBe(0);
    await handle(env, update(4, "confirm:" + c!.token), now + 1);
    expect(await count("users")).toBe(0);
  });
  it("rolls back receipts when a mutation fails", async () => {
    await expect(
      commit(env.DB, 1, now, [
        { sql: "INSERT INTO missing_table SELECT 1 WHERE $fresh" },
      ]),
    ).rejects.toThrow();
    expect(await count("processed_updates")).toBe(0);
  });
  it("rejects unauthorized and malformed webhooks before writing", async () => {
    const req = (body: unknown, secret = "secret") =>
      new Request("https://example.com/webhook", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "X-Telegram-Bot-Api-Secret-Token": secret,
        },
        body: JSON.stringify(body),
      });
    expect(
      (await worker.fetch(req(update(1, "/pee"), "bad"), env)).status,
    ).toBe(403);
    const u = update(1, "/pee");
    u.message!.from.id = 456;
    expect((await worker.fetch(req(u), env)).status).toBe(403);
    expect((await worker.fetch(req({ update_id: 2 }), env)).status).toBe(400);
    expect(await count("users")).toBe(0);
  });
  it("accepts authenticated private webhook and acknowledges retries", async () => {
    for (let i = 0; i < 2; i++) {
      const r = await worker.fetch(
        new Request("https://example.com/webhook", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "X-Telegram-Bot-Api-Secret-Token": "secret",
          },
          body: JSON.stringify(update(1, "/pee")),
        }),
        env,
      );
      expect(r.status).toBe(200);
    }
    expect(await count("urination_logs")).toBe(1);
  });
});
