import { sql } from "drizzle-orm";
import {
  sqliteTable,
  integer,
  text,
  index,
  uniqueIndex,
  check,
} from "drizzle-orm/sqlite-core";
export const users = sqliteTable("users", {
  id: integer("id").primaryKey(),
  telegramUserId: integer("telegram_user_id").notNull().unique(),
  telegramChatId: integer("telegram_chat_id").notNull(),
  timezone: text("timezone").notNull().default("Asia/Kolkata"),
  dailyReportEnabled: integer("daily_report_enabled").notNull().default(0),
  dailyReportTime: text("daily_report_time").notNull().default("21:00"),
  createdAt: integer("created_at").notNull(),
});
export const urinationLogs = sqliteTable(
  "urination_logs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    telegramUpdateId: integer("telegram_update_id").notNull().unique(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("pee_user_time").on(t.userId, t.createdAt)],
);
export const waterLogs = sqliteTable(
  "water_logs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    amountMl: integer("amount_ml").notNull(),
    telegramUpdateId: integer("telegram_update_id").notNull().unique(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    index("water_user_time").on(t.userId, t.createdAt),
    check("water_positive", sql`${t.amountMl} between 1 and 10000`),
  ],
);
export const trackingSessions = sqliteTable(
  "tracking_sessions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    startedAt: integer("started_at").notNull(),
    scheduledEndAt: integer("scheduled_end_at").notNull(),
    endedAt: integer("ended_at"),
    status: text("status", {
      enum: ["active", "completed", "ended"],
    }).notNull(),
  },
  (t) => [
    uniqueIndex("one_active_session")
      .on(t.userId)
      .where(sql`${t.status} = 'active'`),
    index("session_user_time").on(t.userId, t.startedAt),
  ],
);
export const processedUpdates = sqliteTable("processed_updates", {
  updateId: integer("update_id").primaryKey(),
  processedAt: integer("processed_at").notNull(),
});
// Persistent claims provide at-most-once delivery attempts for scheduled notifications.
export const notifications = sqliteTable("notifications", {
  key: text("key").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  claimedAt: integer("claimed_at").notNull(),
  deliveredAt: integer("delivered_at"),
});
export const confirmations = sqliteTable("confirmations", {
  token: text("token").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  action: text("action").notNull(),
  expiresAt: integer("expires_at").notNull(),
});
