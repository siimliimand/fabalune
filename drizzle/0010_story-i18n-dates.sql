ALTER TABLE `story_i18n` ADD `published_at` integer;--> statement-breakpoint
ALTER TABLE `story_i18n` ADD `updated_at` integer;
--> statement-breakpoint
-- Backfill: versions that already exist inherit the master story's dates, so
-- sitemaps and structured data keep their current values until the next publish.
UPDATE `story_i18n` SET `published_at` = (SELECT `created_at` FROM `stories` WHERE `stories`.`id` = `story_i18n`.`story_id`), `updated_at` = (SELECT `updated_at` FROM `stories` WHERE `stories`.`id` = `story_i18n`.`story_id`) WHERE `status` IN ('published', 'beta');
