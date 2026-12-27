CREATE TABLE `two_step` (
	`user_id` text PRIMARY KEY NOT NULL,
	`secret` text NOT NULL,
	`on_since` integer,
	`last_step` integer DEFAULT 0 NOT NULL,
	`codes` text DEFAULT '[]' NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `comments` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`item_id` text,
	`place_id` text,
	`text` text NOT NULL,
	`to_user_ids` text DEFAULT '[]' NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`deleted_at` integer,
	`rev` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `comments_item` ON `comments` (`item_id`);--> statement-breakpoint
CREATE INDEX `comments_place` ON `comments` (`place_id`);--> statement-breakpoint
CREATE INDEX `comments_rev` ON `comments` (`workspace_id`,`rev`);--> statement-breakpoint
ALTER TABLE `accounts` ADD `must_change` integer DEFAULT false NOT NULL;