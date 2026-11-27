CREATE TABLE `collection_i18n` (
	`collection_id` text NOT NULL,
	`lang` text NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	PRIMARY KEY(`collection_id`, `lang`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `collection_i18n_lang_slug_unique` ON `collection_i18n` (`lang`,`slug`);--> statement-breakpoint
CREATE TABLE `collections` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `story_cast` (
	`story_id` text NOT NULL,
	`lang` text NOT NULL,
	`character` text NOT NULL,
	`voice_id` text NOT NULL,
	PRIMARY KEY(`story_id`, `lang`, `character`)
);
--> statement-breakpoint
CREATE TABLE `story_collections` (
	`story_id` text NOT NULL,
	`collection_id` text NOT NULL,
	PRIMARY KEY(`story_id`, `collection_id`)
);
--> statement-breakpoint
CREATE TABLE `story_restrictions` (
	`story_id` text NOT NULL,
	`lang` text NOT NULL,
	`restricted_until` integer NOT NULL,
	PRIMARY KEY(`story_id`, `lang`)
);
--> statement-breakpoint
CREATE TABLE `voices` (
	`id` text PRIMARY KEY NOT NULL,
	`provider` text NOT NULL,
	`provider_voice_id` text NOT NULL,
	`lang` text NOT NULL,
	`display_name` text NOT NULL,
	`settings_json` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `voices_provider_voice_unique` ON `voices` (`provider`,`provider_voice_id`);--> statement-breakpoint
ALTER TABLE `audio_assets` ADD `lufs` real;--> statement-breakpoint
ALTER TABLE `audio_assets` ADD `provider` text;--> statement-breakpoint
ALTER TABLE `audio_assets` ADD `model` text;--> statement-breakpoint
ALTER TABLE `audio_assets` ADD `timings_json` text;--> statement-breakpoint
ALTER TABLE `audio_assets` ADD `cost_micros_usd` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `audio_assets_chapter_version_unique` ON `audio_assets` (`chapter_i18n_id`,`version`);--> statement-breakpoint
CREATE UNIQUE INDEX `audio_assets_r2_key_unique` ON `audio_assets` (`r2_key`);--> statement-breakpoint
ALTER TABLE `chapter_i18n` ADD `script_json` text;--> statement-breakpoint
ALTER TABLE `chapter_i18n` ADD `est_minutes` integer;--> statement-breakpoint
ALTER TABLE `chapter_i18n` ADD `text_version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `chapter_i18n` ADD `similarity_flag` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `chapter_i18n` ADD `similarity_note` text;--> statement-breakpoint
ALTER TABLE `story_i18n` ADD `seo_title` text;--> statement-breakpoint
ALTER TABLE `story_i18n` ADD `seo_desc` text;--> statement-breakpoint
CREATE INDEX `story_i18n_lang_status_idx` ON `story_i18n` (`lang`,`status`);