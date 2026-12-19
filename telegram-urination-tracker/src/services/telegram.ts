import type { Env, Markup } from "../types";
export async function api(env: Env, method: string, body: unknown) {
  const response = await fetch(
    `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    },
  );
  const data = (await response.json()) as { ok: boolean };
  if (!response.ok || !data.ok) throw new Error("Telegram request failed");
}
export async function send(
  env: Env,
  chat: number,
  text: string,
  markup?: Markup,
) {
  const parts = text.match(/[\s\S]{1,3500}/g) ?? [""];
  for (let i = 0; i < parts.length; i++)
    await api(env, "sendMessage", {
      chat_id: chat,
      text: parts[i],
      ...(i === parts.length - 1 && markup ? { reply_markup: markup } : {}),
    });
}
