CREATE TABLE `voice_sample_days` (
	`day` text NOT NULL,
	`sample_id` text NOT NULL,
	`lang` text NOT NULL,
	`starts` integer DEFAULT 0 NOT NULL,
	`completions` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`day`, `sample_id`)
);
--> statement-breakpoint
CREATE TABLE `voice_samples` (
	`id` text PRIMARY KEY NOT NULL,
	`lang` text NOT NULL,
	`source_audio_asset_id` text NOT NULL,
	`start_ms` integer NOT NULL,
	`end_ms` integer NOT NULL,
	`r2_key` text NOT NULL,
	`bytes` integer NOT NULL,
	`duration_s` integer NOT NULL,
	`lufs` real,
	`status` text NOT NULL,
	`approved_by` text,
	`approved_at` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `voice_samples_r2_key_unique` ON `voice_samples` (`r2_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `voice_samples_lang_live_unique` ON `voice_samples` (`lang`) WHERE "voice_samples"."status" = 'live';