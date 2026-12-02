// src/app/api/account/summary/route.ts
import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { payments } from "@/db/schema";
import { getCurrentUser } from "@/lib/access";
import { getAccess } from "@/lib/billing";
import { PLANS, TRIAL_DAYS, type PlanKey } from "@/lib/plans";

export const dynamic = "force-dynamic";

const DAY_MS = 24 * 60 * 60 * 1000;

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { error: "Please log in to continue." },
      { status: 401 },
    );
  }

  const access = await getAccess(user.id);

  // The most recent successful payment tells us which pass the user bought
  const [lastPaid] = await db
    .select({ plan: payments.plan })
    .from(payments)
    .where(and(eq(payments.userId, user.id), eq(payments.status, "paid")))
    .orderBy(desc(payments.createdAt))
    .limit(1);

  const paidPlan = (lastPaid?.plan ?? null) as PlanKey | null;

  const daysLeft = Math.max(
    0,
    Math.ceil((access.accessUntil.getTime() - Date.now()) / DAY_MS),
  );

  const totalDays =
    access.plan === "trial"
      ? TRIAL_DAYS
      : paidPlan
        ? PLANS[paidPlan].days
        : 0;

  const planLabel = !access.subscribed
    ? "No active plan"
    : access.plan === "trial"
      ? "Free trial"
      : paidPlan
        ? PLANS[paidPlan].label
        : "Paid";

  return NextResponse.json({
    name: user.name,
    email: user.email,
    planLabel,
    subscribed: access.subscribed,
    accessUntil: access.accessUntil.toISOString(),
    daysLeft,
    totalDays,
  });
}