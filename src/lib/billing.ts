// src/lib/billing.ts
import { randomUUID, createHmac, timingSafeEqual } from "crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { subscriptions, payments } from "@/db/schema";
import { PLANS, TRIAL_DAYS, planForKobo } from "@/lib/plans";

const DAY_MS = 24 * 60 * 60 * 1000;

// Checks a webhook signature (HMAC of the raw request body).
export function verifyHmac(
  rawBody: string,
  signature: string | null,
  secret: string | undefined,
  algorithm: "sha512" | "sha256" = "sha512",
): boolean {
  if (!secret || !signature) return false;
  const expected = createHmac(algorithm, secret).update(rawBody).digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signature, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

// Creates the free trial the first time a user is seen. Never creates a second one.
export async function ensureSubscription(userId: string) {
  const [existing] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.userId, userId))
    .limit(1);
  if (existing) return existing;

  const now = new Date();
  await db
    .insert(subscriptions)
    .values({
      id: randomUUID(),
      userId,
      plan: "trial",
      accessUntil: new Date(now.getTime() + TRIAL_DAYS * DAY_MS),
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing({ target: subscriptions.userId });

  const [row] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.userId, userId))
    .limit(1);
  if (!row) throw new Error("Could not create subscription row.");
  return row;
}

export async function getAccess(userId: string) {
  const sub = await ensureSubscription(userId);
  return {
    subscribed: sub.accessUntil > new Date(),
    plan: sub.plan as "trial" | "paid",
    accessUntil: sub.accessUntil,
  };
}

// Records a payment once and extends access by the plan's days.
// The amount decides the plan. Any other amount is saved as "unmatched" with no access.
export async function recordPaymentAndGrant(input: {
  userId: string;
  provider: "paystack" | "monnify";
  reference: string;
  amountKobo: number;
}) {
  await ensureSubscription(input.userId);

  const plan = planForKobo(input.amountKobo);
  const status = plan ? "paid" : "unmatched";

  return db.transaction(async (tx) => {
    const claimed = await tx
      .insert(payments)
      .values({
        id: randomUUID(),
        userId: input.userId,
        provider: input.provider,
        reference: input.reference,
        amountKobo: input.amountKobo,
        plan,
        status,
        createdAt: new Date(),
      })
      .onConflictDoNothing({ target: payments.reference })
      .returning({ id: payments.id });

    if (claimed.length === 0) return "duplicate" as const;
    if (!plan) return "unmatched" as const;

    const [sub] = await tx
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.userId, input.userId))
      .limit(1);
    if (!sub) throw new Error("Subscription row missing.");

    // Paying early stacks the new days onto the current end date
    const now = new Date();
    const base = sub.accessUntil > now ? sub.accessUntil : now;
    await tx
      .update(subscriptions)
      .set({
        plan: "paid",
        accessUntil: new Date(base.getTime() + PLANS[plan].days * DAY_MS),
        updatedAt: now,
      })
      .where(eq(subscriptions.userId, input.userId));

    return "paid" as const;
  });
}