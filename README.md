# Personal Telegram Urination Tracker

A private Telegram bot for recording urination visits and water intake with a single tap. It shows how many visits you have logged during the current **6:00 AM–6:00 AM window**, using **Asia/Kolkata** by default.

Built with TypeScript, Cloudflare Workers, Cloudflare D1, Drizzle ORM and the Telegram Bot API.

## Architecture

```mermaid
flowchart TD
    User[Telegram private chat] -->|Message or button tap| Telegram[Telegram Bot API]
    Telegram -->|HTTPS webhook| Worker[Cloudflare Worker]
    Worker --> Auth[Validate webhook secret and authorized user]
    Auth --> Handlers[Bot handlers]
    Handlers --> Services[Logging, statistics and sessions]
    Services <-->|Read and write| DB[(Cloudflare D1 / SQLite)]
    Services --> Reply[Telegram HTTP client]
    Reply --> Telegram
    Cron[Cloudflare Cron Trigger / daily at 6 AM IST] --> Scheduled[Complete sessions and send daily reports]
    Scheduled <--> DB
    Scheduled --> Reply
```

| Component          | Responsibility                                                               |
| ------------------ | ---------------------------------------------------------------------------- |
| Cloudflare Worker  | Receives webhook requests and scheduled events.                              |
| Bot handlers       | Interpret messages, commands and inline button actions.                      |
| Services           | Calculate statistics, manage sessions and send Telegram replies.             |
| D1 database        | Stores user settings, timestamped logs, sessions and delivery receipts.      |
| Drizzle ORM        | Defines the database schema and provides typed read queries.                 |
| Atomic SQL batches | Commit changes and their update receipts together to prevent duplicates.     |
| Cron Trigger       | Checks session completion and daily report schedules once daily at 6 AM IST. |

The bot calls Telegram directly over HTTP. There are no bot frameworks, queues, AI integrations or analytics services.

### Code layout

```text
src/
├── index.ts              # Webhook entry point, validation and scheduled handler
├── bot/
│   ├── handlers/         # Message and callback actions
│   ├── keyboards/        # Persistent and inline keyboards
│   └── commands/         # Help text and command reference
├── services/             # Statistics, sessions, scheduling and Telegram HTTP calls
├── db/
│   ├── schema.ts         # Drizzle table definitions
│   └── queries/          # Reads and atomic, idempotent mutations
├── utils/                # Timezones, timestamps and 6 AM window calculations
└── types/                # Worker environment and Telegram payload types
migrations/               # Generated D1 schema migrations
scripts/                  # Webhook registration, inspection and removal
tests/                   # D1 integration tests
```

## How it works

### Record a visit

Tap **💧 Log Pee**. The bot stores the current UTC timestamp and replies with:

- Visit count for the current 6 AM–6 AM window, including the new entry.
- The window's start and end dates, plus water consumed in that window.
- Rolling 24-hour and calendar-day visit counts.
- Time since the previous visit and active session details, when applicable.

Each Telegram update has a unique ID. The database records that ID in the same transaction as the log entry, so a webhook retry cannot record the visit twice.

### The 6 AM–6 AM window

The tracking window follows your configured timezone:

| Current local time   | Window used                                 |
| -------------------- | ------------------------------------------- |
| December 19, 3:00 PM | December 19, 6:00 AM → December 20, 6:00 AM |
| December 20, 2:00 AM | December 19, 6:00 AM → December 20, 6:00 AM |
| December 20, 6:00 AM | December 20, 6:00 AM → December 21, 6:00 AM |

An entry exactly at 6 AM belongs to the new window. Counts come from timestamp queries; no records are deleted and no stored counter is reset at the boundary.

**You do not need to start a session to see this count.** Visit confirmations and Statistics calculate it automatically. Rolling 24-hour totals cover the preceding 24 hours, while calendar-day totals cover midnight onward.

Timestamps are stored in UTC and displayed in your timezone. The default Asia/Kolkata window lasts 24 hours; zones with daylight-saving changes can have a 23- or 25-hour window.

### Track water

Tap **🥛 Log Water**, then choose **100 ml**, **250 ml** or **500 ml**. For a custom amount, send `/water 300`. Whole-number amounts from 1 to 10,000 ml are accepted.

Each entry stores the amount and timestamp. The reply shows visit and water totals for the current 6 AM window, rolling water intake and active session details.

### View statistics and history

**📊 Statistics** shows the current 6 AM window first: visit count, water intake, visit timestamps, first and last visits, and average, shortest and longest intervals. It also shows rolling 24-hour totals, today's count, time since the last visit and active session statistics. Interval calculations require at least two visits in the selected period.

**📅 History** offers Today, Yesterday, Last 7 days, Last 30 days and Previous sessions. Date filters group entries by calendar day and display daily visit and water totals. Days without records are omitted. Previous sessions shows the latest 30 sessions.

### Start a session

Tap **⏱ Session → Start Session** to monitor the current 6 AM–6 AM window explicitly. Entries already logged within that window are included, even if you start the session later in the day.

Only one session can be active. The bot displays its start, end, elapsed time, remaining time and totals. You can end it manually, or let it complete at the ending 6 AM. The daily scheduled check sends a summary after completion. Sessions do not automatically restart.

### Undo or delete entries

**↩️ Undo** removes the most recent visit or water entry. Statistics and session summaries reflect the change.

History deletion removes visit logs, water logs and sessions. Full personal-data deletion also removes settings and notification claims. Both require a single-use confirmation that expires after five minutes. Minimal processed-update receipts remain to prevent old Telegram updates from replaying deleted actions.

### Daily reports

Send `/report on` to enable a daily report at **6 AM IST**, or `/report off` to disable it. Reports are off by default. Custom report times are not supported.

The Cron Trigger uses `30 0 * * *`: once daily at 00:30 UTC, which is 6 AM IST. It completes sessions and sends enabled reports, with at most one report per completed window. Reports cover the **last completed 6 AM–6 AM window**, including visit count, water total, average interval, and first and last visit times. An entry exactly at the ending 6 AM belongs to the next report.

The schedule stays fixed at 6 AM IST even if you change the display timezone. Window boundaries use the configured timezone; in another timezone, scheduled completion and reporting occur at the next daily run after the window ends. Incoming messages also complete expired sessions.
Notification claims are stored before sending, which prevents repeated delivery attempts when scheduled executions retry. If Telegram fails after a claim is stored, that notification may be missed; the underlying logs remain available in Statistics and History. A recorded entry also remains saved if its confirmation reply fails.

## Telegram controls

| Button        | Action                                                   |
| ------------- | -------------------------------------------------------- |
| 💧 Log Pee    | Record a visit and show updated totals.                  |
| 🥛 Log Water  | Choose an amount or enter a custom amount.               |
| 📊 Statistics | View the current 6 AM window and additional statistics.  |
| 📅 History    | View daily totals and previous sessions.                 |
| ⏱ Session     | Start, inspect or end a session.                         |
| ↩️ Undo       | Remove the latest visit or water entry.                  |
| ⚙️ Settings   | View report and timezone settings; access data deletion. |
| ❓ Help       | Show usage and commands.                                 |

| Command                  | Action                                                 |
| ------------------------ | ------------------------------------------------------ |
| `/start`                 | Show the persistent keyboard and help.                 |
| `/stats`                 | Display statistics.                                    |
| `/water 300`             | Record 300 ml of water.                                |
| `/timezone Asia/Kolkata` | Change the display and tracking timezone.              |
| `/report on`             | Enable the daily report at 6 AM IST.                   |
| `/report off`            | Disable daily reports.                                 |
| `/delete`                | Request full personal-data deletion with confirmation. |

## Data and privacy

The database contains user settings, urination logs, water logs, tracking sessions, processed-update receipts, notification claims and deletion confirmations. Logs are indexed by user and timestamp for window-based queries, and a unique index allows only one active session per user.

Webhook requests must carry the configured Telegram secret and come from the authorized user in a private chat. Credentials live in Cloudflare Worker secrets. The application does not log message bodies or send data to analytics services.

Deleting bot data does not delete messages already held by Telegram or database backups retained by Cloudflare. The bot provides a personal record of activity and does not make medical diagnoses.
