# Deployment record

Deployed and verified on 2026-12-19.

- Bot: https://t.me/pee_tracker_bot
- Worker: https://personal-urination-tracker.as8998013.workers.dev
- Version: 9212c845-c18c-4c7d-b748-db9a4823633a
- D1 database: urination-tracker (binding DB)
- Initial migration applied remotely and locally.
- Cron Trigger: every minute.
- Three credentials uploaded as Worker secrets; local credentials in ignored .dev.vars with mode 0600.
- Health endpoint returned `ok`.
- Telegram confirmed webhook registration, with zero pending updates and no reported delivery error.
- Remote D1 verification found one configured user and four processed update receipts.
- Type checking, 12 integration tests and Worker build passed before deployment.

Daily reports default to off. Enable in Telegram with `/report 21:00`. The configured timezone defaults to Asia/Kolkata.

Interactive tap-to-log verification should be performed using a real visit; no synthetic health records were created during deployment verification.

## 6 AM session update (2026-12-19)

Deployed version `60d60dfe-3b52-48b7-9b9f-1e9dee291df8`. Sessions now use the current local 6 AM–6 AM window and include existing logs in that window. No active remote session required conversion. Type checking and 14 integration tests passed, including exact 6 AM boundaries and DST.

## Automatic 6 AM totals (2026-12-19)

Deployed version `20d125ba-b3f3-483f-9b88-37fa9a2debf0`. Visit confirmations, water confirmations and Statistics show current 6 AM–6 AM totals even without a session. Fifteen integration tests, type checking and Worker build passed before deployment.

## Daily 6 AM IST schedule (2026-12-19)

Deployed version `be0481ff-e4bb-45fb-8a2e-821d7f12124d`. Cloudflare confirmed Cron Trigger `30 0 * * *` (once daily at 6 AM IST), replacing the minutely trigger. Optional reports are enabled with `/report on`, disabled with `/report off`, and cover the last completed local 6 AM–6 AM window. Custom report times are no longer supported. Existing report opt-in is preserved. Type checking, 16 integration tests and Worker build passed.
