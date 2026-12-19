CREATE TABLE `confirmations` (
	`token` text PRIMARY KEY NOT NULL,
	`user_id` integer NOT NULL,
	`action` text NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `notifications` (
	`key` text PRIMARY KEY NOT NULL,
	`user_id` integer NOT NULL,
	`claimed_at` integer NOT NULL,
	`delivered_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `processed_updates` (
	`update_id` integer PRIMARY KEY NOT NULL,
	`processed_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `tracking_sessions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`started_at` integer NOT NULL,
	`scheduled_end_at` integer NOT NULL,
	`ended_at` integer,
	`status` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `one_active_session` ON `tracking_sessions` (`user_id`) WHERE "tracking_sessions"."status" = 'active';--> statement-breakpoint
CREATE INDEX `session_user_time` ON `tracking_sessions` (`user_id`,`started_at`);--> statement-breakpoint
CREATE TABLE `urination_logs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`telegram_update_id` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `urination_logs_telegram_update_id_unique` ON `urination_logs` (`telegram_update_id`);--> statement-breakpoint
CREATE INDEX `pee_user_time` ON `urination_logs` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` integer PRIMARY KEY NOT NULL,
	`telegram_user_id` integer NOT NULL,
	`telegram_chat_id` integer NOT NULL,
	`timezone` text DEFAULT 'Asia/Kolkata' NOT NULL,
	`daily_report_enabled` integer DEFAULT 0 NOT NULL,
	`daily_report_time` text DEFAULT '21:00' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_telegram_user_id_unique` ON `users` (`telegram_user_id`);--> statement-breakpoint
CREATE TABLE `water_logs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`amount_ml` integer NOT NULL,
	`telegram_update_id` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "water_positive" CHECK("water_logs"."amount_ml" between 1 and 10000)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `water_logs_telegram_update_id_unique` ON `water_logs` (`telegram_update_id`);--> statement-breakpoint
CREATE INDEX `water_user_time` ON `water_logs` (`user_id`,`created_at`);