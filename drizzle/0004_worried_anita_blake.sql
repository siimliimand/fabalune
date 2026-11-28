CREATE TABLE `language_revenue` (
	`month` text NOT NULL,
	`lang` text NOT NULL,
	`net_micros` integer NOT NULL,
	`source` text NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	PRIMARY KEY(`month`, `lang`)
);
--> statement-breakpoint
CREATE TABLE `listen_events` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`user_id` text,
	`chapter_i18n_id` text NOT NULL,
	`type` text NOT NULL,
	`seconds` integer NOT NULL,
	`at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `listen_events_at_idx` ON `listen_events` (`at`);--> statement-breakpoint
CREATE TABLE `listen_rollups` (
	`day` text NOT NULL,
	`chapter_i18n_id` text NOT NULL,
	`story_id` text NOT NULL,
	`chapter_id` text NOT NULL,
	`lang` text NOT NULL,
	`starts` integer DEFAULT 0 NOT NULL,
	`completions` integer DEFAULT 0 NOT NULL,
	`seconds` integer DEFAULT 0 NOT NULL,
	`paywall_views` integer DEFAULT 0 NOT NULL,
	`checkout_starts` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`day`, `chapter_i18n_id`)
);
--> statement-breakpoint
CREATE TABLE `listen_user_days` (
	`day` text NOT NULL,
	`user_id` text NOT NULL,
	`lang` text NOT NULL,
	`starts` integer DEFAULT 0 NOT NULL,
	`seconds` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`day`, `user_id`, `lang`)
);
