import { sqliteTable, integer, text, index } from "drizzle-orm/sqlite-core";
export const blocks = sqliteTable(
  "blocks",
  {
    height: integer("height").primaryKey(),
    hash: text("hash").notNull().unique(),
    time: integer("time").notNull(),
    bits: integer("bits").notNull(),
    work: integer("work").notNull(),
    supply: integer("supply").notNull(),
    miner: text("miner").notNull(),
    txid: text("txid").unique(),
    sender: text("sender"),
    recipient: text("recipient"),
    amount: integer("amount"),
    body: text("body").notNull(),
  },
  (b) => [
    index("miner_idx").on(b.miner),
    index("sender_idx").on(b.sender),
    index("recipient_idx").on(b.recipient),
  ],
);
export const accounts = sqliteTable("accounts", {
  address: text("address").primaryKey(),
  balance: integer("balance").notNull(),
  nonce: integer("nonce").notNull(),
});
