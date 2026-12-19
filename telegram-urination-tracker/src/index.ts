import type { Env, Update } from "./types";
import { handle } from "./bot/handlers";
import { scheduled } from "./services/scheduler";
function valid(value: unknown): value is Update {
  if (!value || typeof value !== "object") return false;
  const u = value as Update;
  const m = u.message ?? u.callback_query?.message;
  const from = u.message?.from ?? u.callback_query?.from;
  return (
    Number.isSafeInteger(u.update_id) &&
    u.update_id >= 0 &&
    !!m &&
    Number.isSafeInteger(m.message_id) &&
    Number.isSafeInteger(m.chat?.id) &&
    typeof m.chat?.type === "string" &&
    Number.isSafeInteger(from?.id) &&
    (!u.message ||
      u.message.text === undefined ||
      typeof u.message.text === "string") &&
    (!u.callback_query ||
      (typeof u.callback_query.id === "string" &&
        typeof u.callback_query.data === "string" &&
        u.callback_query.data.length <= 64))
  );
}
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/health" && request.method === "GET")
      return new Response("ok");
    if (url.pathname !== "/webhook")
      return new Response("Not found", { status: 404 });
    if (request.method !== "POST")
      return new Response("Method not allowed", { status: 405 });
    if (
      !env.TELEGRAM_WEBHOOK_SECRET ||
      request.headers.get("X-Telegram-Bot-Api-Secret-Token") !==
        env.TELEGRAM_WEBHOOK_SECRET
    )
      return new Response("Forbidden", { status: 403 });
    if (
      !/^\d+$/.test(env.ALLOWED_TELEGRAM_USER_ID) ||
      !Number.isSafeInteger(Number(env.ALLOWED_TELEGRAM_USER_ID))
    )
      return new Response("Configuration error", { status: 503 });
    if (!request.headers.get("content-type")?.includes("application/json"))
      return new Response("JSON required", { status: 415 });
    let value: unknown;
    try {
      const reader = request.body?.getReader();
      if (!reader) return new Response("Invalid payload", { status: 400 });
      let size = 0;
      const chunks: Uint8Array[] = [];
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > 65536) {
          await reader.cancel();
          return new Response("Too large", { status: 413 });
        }
        chunks.push(value);
      }
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const c of chunks) {
        bytes.set(c, offset);
        offset += c.length;
      }
      value = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      return new Response("Invalid JSON", { status: 400 });
    }
    if (!valid(value)) return new Response("Invalid update", { status: 400 });
    const from = value.message?.from ?? value.callback_query!.from;
    const chat = value.message?.chat ?? value.callback_query!.message.chat;
    if (
      String(from.id) !== env.ALLOWED_TELEGRAM_USER_ID ||
      chat.type !== "private" ||
      chat.id !== from.id
    )
      return new Response("Forbidden", { status: 403 });
    try {
      await handle(env, value);
      return new Response("ok");
    } catch {
      return new Response("Temporary failure", { status: 503 });
    }
  },
  async scheduled(controller: ScheduledController, env: Env) {
    await scheduled(env, controller.scheduledTime);
  },
} satisfies ExportedHandler<Env>;
