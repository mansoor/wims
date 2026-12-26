CREATE TABLE `account` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` integer,
	`refresh_token_expires_at` integer,
	`scope` text,
	`password` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `account_user` ON `account` (`user_id`);--> statement-breakpoint
CREATE TABLE `accounts` (
	`user_id` text PRIMARY KEY NOT NULL,
	`is_admin` integer DEFAULT false NOT NULL,
	`disabled` integer DEFAULT false NOT NULL,
	`prefs` text DEFAULT '{}' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `ai_usage` (
	`month` text PRIMARY KEY NOT NULL,
	`photos` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `applied_ops` (
	`op_id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`result` text NOT NULL,
	`at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `invitations` (
	`id` text PRIMARY KEY NOT NULL,
	`token_hash` text NOT NULL,
	`email` text DEFAULT '' NOT NULL,
	`emailed` integer DEFAULT false NOT NULL,
	`grants` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`used_at` integer,
	`used_by` text,
	`revoked_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `invitations_token` ON `invitations` (`token_hash`);--> statement-breakpoint
CREATE TABLE `jobs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`payload` text NOT NULL,
	`run_at` integer NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`locked_at` integer,
	`done_at` integer,
	`error` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `jobs_waiting` ON `jobs` (`done_at`,`run_at`);--> statement-breakpoint
CREATE TABLE `one_time_tokens` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`token_hash` text NOT NULL,
	`user_id` text NOT NULL,
	`data` text DEFAULT '' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`used_at` integer
);
--> statement-breakpoint
CREATE INDEX `one_time_tokens_hash` ON `one_time_tokens` (`token_hash`);--> statement-breakpoint
CREATE INDEX `one_time_tokens_user` ON `one_time_tokens` (`user_id`);--> statement-breakpoint
CREATE TABLE `session` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`token` text NOT NULL,
	`expires_at` integer NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `session_token_unique` ON `session` (`token`);--> statement-breakpoint
CREATE INDEX `session_user` ON `session` (`user_id`);--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`secret` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE `user` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`email_verified` integer DEFAULT false NOT NULL,
	`image` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_email_unique` ON `user` (`email`);--> statement-breakpoint
CREATE TABLE `verification` (
	`id` text PRIMARY KEY NOT NULL,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `conflicts` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`target_id` text NOT NULL,
	`mine_place_id` text,
	`theirs_place_id` text,
	`theirs_by` text,
	`at` integer NOT NULL,
	`resolved_at` integer,
	`rev` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `conflicts_user` ON `conflicts` (`user_id`);--> statement-breakpoint
CREATE TABLE `events` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`item_id` text,
	`place_id` text,
	`actor_id` text NOT NULL,
	`type` text NOT NULL,
	`at` integer NOT NULL,
	`received_at` integer NOT NULL,
	`from_place_id` text,
	`to_place_id` text,
	`data` text DEFAULT '{}' NOT NULL,
	`rev` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `events_item` ON `events` (`item_id`,`at`);--> statement-breakpoint
CREATE INDEX `events_place` ON `events` (`place_id`,`at`);--> statement-breakpoint
CREATE INDEX `events_ws` ON `events` (`workspace_id`,`at`);--> statement-breakpoint
CREATE INDEX `events_rev` ON `events` (`workspace_id`,`rev`);--> statement-breakpoint
CREATE TABLE `items` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`place_id` text,
	`name` text NOT NULL,
	`category` text DEFAULT '' NOT NULL,
	`color` text DEFAULT '' NOT NULL,
	`brand` text DEFAULT '' NOT NULL,
	`tags` text DEFAULT '[]' NOT NULL,
	`quantity` integer DEFAULT 1 NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`serial` text DEFAULT '' NOT NULL,
	`purchased_on` text DEFAULT '' NOT NULL,
	`value` real,
	`ownership` text DEFAULT 'owned' NOT NULL,
	`keywords` text DEFAULT '' NOT NULL,
	`in_use_by` text,
	`in_use_since` integer,
	`missing_by` text,
	`missing_since` integer,
	`transfer_id` text,
	`scan_id` text,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`field_times` text DEFAULT '{}' NOT NULL,
	`deleted_at` integer,
	`rev` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `items_place` ON `items` (`workspace_id`,`place_id`);--> statement-breakpoint
CREATE INDEX `items_transfer` ON `items` (`transfer_id`);--> statement-breakpoint
CREATE INDEX `items_rev` ON `items` (`workspace_id`,`rev`);--> statement-breakpoint
CREATE TABLE `loans` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`item_id` text NOT NULL,
	`person_id` text NOT NULL,
	`direction` text NOT NULL,
	`quantity` integer DEFAULT 1 NOT NULL,
	`returned_quantity` integer DEFAULT 0 NOT NULL,
	`start_on` text NOT NULL,
	`due_on` text,
	`closed_at` integer,
	`condition_out` text DEFAULT '' NOT NULL,
	`condition_back` text DEFAULT '' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`from_place_id` text,
	`remind` text DEFAULT '{"on":true,"daysBefore":1}' NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`deleted_at` integer,
	`rev` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `loans_item` ON `loans` (`item_id`);--> statement-breakpoint
CREATE INDEX `loans_person` ON `loans` (`person_id`);--> statement-breakpoint
CREATE INDEX `loans_ws` ON `loans` (`workspace_id`);--> statement-breakpoint
CREATE TABLE `memberships` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`user_id` text NOT NULL,
	`role` text NOT NULL,
	`created_at` integer NOT NULL,
	`removed_at` integer,
	`rev` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `memberships_ws_user` ON `memberships` (`workspace_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `memberships_user` ON `memberships` (`user_id`);--> statement-breakpoint
CREATE TABLE `notices` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`workspace_id` text,
	`type` text NOT NULL,
	`data` text DEFAULT '{}' NOT NULL,
	`created_at` integer NOT NULL,
	`read_at` integer,
	`reply` text,
	`rev` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `notices_user` ON `notices` (`user_id`,`rev`);--> statement-breakpoint
CREATE TABLE `outlines` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`place_id` text NOT NULL,
	`photo_id` text NOT NULL,
	`points` text NOT NULL,
	`deleted_at` integer,
	`rev` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `outlines_place` ON `outlines` (`place_id`);--> statement-breakpoint
CREATE INDEX `outlines_photo` ON `outlines` (`photo_id`);--> statement-breakpoint
CREATE TABLE `packing_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`list_id` text NOT NULL,
	`item_id` text NOT NULL,
	`packed_at` integer,
	`arrived_at` integer,
	`deleted_at` integer,
	`rev` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `packing_entries_list` ON `packing_entries` (`list_id`);--> statement-breakpoint
CREATE TABLE `packing_lists` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`name` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`deleted_at` integer,
	`rev` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `people` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`name` text NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`email` text DEFAULT '' NOT NULL,
	`deleted_at` integer,
	`rev` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `people_ws` ON `people` (`workspace_id`);--> statement-breakpoint
CREATE TABLE `photos` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`kind` text NOT NULL,
	`place_id` text,
	`item_id` text,
	`loan_id` text,
	`scan_id` text,
	`file_key` text,
	`width` integer DEFAULT 0 NOT NULL,
	`height` integer DEFAULT 0 NOT NULL,
	`source_photo_id` text,
	`crop` text,
	`sort` real DEFAULT 0 NOT NULL,
	`taken_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`deleted_at` integer,
	`rev` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `photos_place` ON `photos` (`place_id`);--> statement-breakpoint
CREATE INDEX `photos_item` ON `photos` (`item_id`);--> statement-breakpoint
CREATE INDEX `photos_scan` ON `photos` (`scan_id`);--> statement-breakpoint
CREATE INDEX `photos_rev` ON `photos` (`workspace_id`,`rev`);--> statement-breakpoint
CREATE TABLE `places` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`parent_id` text,
	`type` text NOT NULL,
	`name` text NOT NULL,
	`name_edited` integer DEFAULT false NOT NULL,
	`code` text NOT NULL,
	`sort` real DEFAULT 0 NOT NULL,
	`kind` text DEFAULT '' NOT NULL,
	`color` text DEFAULT '' NOT NULL,
	`wall` text DEFAULT '' NOT NULL,
	`side` text DEFAULT '' NOT NULL,
	`landmark` text DEFAULT '' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`private` integer DEFAULT false NOT NULL,
	`allowed_user_ids` text DEFAULT '[]' NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`transfer_id` text,
	`field_times` text DEFAULT '{}' NOT NULL,
	`deleted_at` integer,
	`rev` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `places_parent` ON `places` (`workspace_id`,`parent_id`);--> statement-breakpoint
CREATE INDEX `places_code` ON `places` (`workspace_id`,`code`);--> statement-breakpoint
CREATE INDEX `places_rev` ON `places` (`workspace_id`,`rev`);--> statement-breakpoint
CREATE TABLE `profiles` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`rev` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `scans` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`purpose` text NOT NULL,
	`place_id` text,
	`title` text DEFAULT '' NOT NULL,
	`status` text NOT NULL,
	`suggestions` text NOT NULL,
	`error` text DEFAULT '' NOT NULL,
	`applied` text DEFAULT '{}' NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `scans_ws` ON `scans` (`workspace_id`,`status`);--> statement-breakpoint
CREATE TABLE `tombstones` (
	`workspace_id` text NOT NULL,
	`table_name` text NOT NULL,
	`row_id` text NOT NULL,
	`rev` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`workspace_id`, `table_name`, `row_id`)
);
--> statement-breakpoint
CREATE INDEX `tombstones_rev` ON `tombstones` (`workspace_id`,`rev`);--> statement-breakpoint
CREATE TABLE `transfer_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`transfer_id` text NOT NULL,
	`kind` text NOT NULL,
	`target_id` text NOT NULL,
	`original_place_id` text,
	`split_from_id` text,
	`rev` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `transfer_entries_transfer` ON `transfer_entries` (`transfer_id`);--> statement-breakpoint
CREATE TABLE `transfers` (
	`id` text PRIMARY KEY NOT NULL,
	`source_id` text NOT NULL,
	`dest_id` text NOT NULL,
	`dest_place_id` text,
	`status` text NOT NULL,
	`temporary` integer DEFAULT false NOT NULL,
	`return_on` text,
	`summary` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`closed_by` text,
	`closed_at` integer,
	`rev` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `transfers_source` ON `transfers` (`source_id`);--> statement-breakpoint
CREATE INDEX `transfers_dest` ON `transfers` (`dest_id`);--> statement-breakpoint
CREATE TABLE `workspaces` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`address` text DEFAULT '' NOT NULL,
	`color` text NOT NULL,
	`icon` text DEFAULT 'home' NOT NULL,
	`cover_photo_id` text,
	`created_at` integer NOT NULL,
	`deleted_at` integer,
	`epoch` integer DEFAULT 1 NOT NULL,
	`rev` integer DEFAULT 0 NOT NULL
);
