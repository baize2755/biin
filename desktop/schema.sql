CREATE TABLE `ledger_audit` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`at` text NOT NULL,
	`action` text NOT NULL,
	`record_id` text NOT NULL,
	`before` text,
	`after` text
);
--> statement-breakpoint
CREATE INDEX `audit_owner_idx` ON `ledger_audit` (`owner`,`at`);--> statement-breakpoint
CREATE TABLE `ledger_meta` (
	`owner` text PRIMARY KEY NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	`token` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE `ledger_records` (
	`owner` text NOT NULL,
	`id` text NOT NULL,
	`kind` text NOT NULL,
	`data` text NOT NULL,
	`updated` text NOT NULL,
	PRIMARY KEY(`owner`, `id`)
);
--> statement-breakpoint
CREATE INDEX `ledger_kind_idx` ON `ledger_records` (`owner`,`kind`);--> statement-breakpoint
CREATE TABLE `ledger_uploads` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`name` text NOT NULL,
	`mime` text NOT NULL,
	`size` integer NOT NULL,
	`object_key` text NOT NULL,
	`at` text NOT NULL
);

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS ledger_sequences (owner text PRIMARY KEY NOT NULL, project integer NOT NULL DEFAULT 0);
