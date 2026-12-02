// src/db/billing-schema.ts
import { pgTable, text, timestamp, integer } from "drizzle-orm/pg-core";

export const subscriptions = pgTable("subscriptions", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().unique(),
  plan: text("plan").notNull(), // "trial" | "paid"
  accessUntil: timestamp("access_until", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
});

export const payments = pgTable("payments", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  provider: text("provider").notNull(), // "paystack" | "monnify"
  reference: text("reference").notNull().unique(),
  amountKobo: integer("amount_kobo").notNull(),
  plan: text("plan"), // "daily" | "weekly" | "monthly", null if unmatched
  status: text("status").notNull(), // "paid" | "unmatched"
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
});

export const reservedAccounts = pgTable("reserved_accounts", {
  userId: text("user_id").primaryKey(),
  accountReference: text("account_reference").notNull().unique(),
  accountNumber: text("account_number").notNull(),
  bankName: text("bank_name").notNull(),
  accountName: text("account_name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
});