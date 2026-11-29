CREATE TABLE `cron_heartbeats` (
	`job` text NOT NULL,
	`day` text NOT NULL,
	`outcome` text NOT NULL,
	`finished_at` integer NOT NULL,
	PRIMARY KEY(`job`, `day`)
);
