const action = process.argv[2] ?? "inspect";
const token = process.env.TELEGRAM_BOT_TOKEN,
  secret = process.env.TELEGRAM_WEBHOOK_SECRET;
if (!token)
  throw new Error("Set TELEGRAM_BOT_TOKEN in .dev.vars or the environment");
let method,
  body = {};
if (action === "register") {
  const url = new URL(process.argv[3]);
  if (url.protocol !== "https:") throw new Error("Webhook requires HTTPS");
  url.pathname = "/webhook";
  url.search = "";
  url.hash = "";
  if (!secret || !/^[A-Za-z0-9_-]{16,256}$/.test(secret))
    throw new Error(
      "Use a 16–256 character webhook secret: A–Z, a–z, 0–9, _ or -",
    );
  method = "setWebhook";
  body = {
    url: url.href,
    secret_token: secret,
    allowed_updates: ["message", "callback_query"],
    max_connections: 1,
    drop_pending_updates: false,
  };
} else if (action === "inspect") method = "getWebhookInfo";
else if (action === "remove") method = "deleteWebhook";
else
  throw new Error(
    "Usage: npm run webhook -- register https://worker.workers.dev | inspect | remove",
  );
try {
  const response = await fetch(
    `https://api.telegram.org/bot${token}/${method}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    },
  );
  const result = await response.json();
  if (!response.ok || !result.ok)
    throw new Error("Telegram rejected the request; verify your configuration");
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  console.error(
    error instanceof Error ? error.message : "Webhook request failed",
  );
  process.exitCode = 1;
}
