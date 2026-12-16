CREATE TABLE `accounts` (
	`address` text PRIMARY KEY NOT NULL,
	`balance` integer NOT NULL,
	`nonce` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `blocks` (
	`height` integer PRIMARY KEY NOT NULL,
	`hash` text NOT NULL,
	`time` integer NOT NULL,
	`bits` integer NOT NULL,
	`work` integer NOT NULL,
	`supply` integer NOT NULL,
	`miner` text NOT NULL,
	`txid` text,
	`sender` text,
	`recipient` text,
	`amount` integer,
	`body` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `blocks_hash_unique` ON `blocks` (`hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `blocks_txid_unique` ON `blocks` (`txid`);--> statement-breakpoint
CREATE INDEX `miner_idx` ON `blocks` (`miner`);--> statement-breakpoint
CREATE INDEX `sender_idx` ON `blocks` (`sender`);--> statement-breakpoint
CREATE INDEX `recipient_idx` ON `blocks` (`recipient`);