// src/app/api/billing/monnify/account/route.ts
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { reservedAccounts } from "@/db/schema";
import { getCurrentUser } from "@/lib/access";
import { createReservedAccount } from "@/lib/monnify";

export const dynamic = "force-dynamic";

export async function POST() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { error: "Please log in to continue." },
      { status: 401 },
    );
  }

  // Each user keeps one account for all future payments
  const [existing] = await db
    .select()
    .from(reservedAccounts)
    .where(eq(reservedAccounts.userId, user.id))
    .limit(1);

  if (existing) {
    return NextResponse.json({
      account: {
        bankName: existing.bankName,
        accountNumber: existing.accountNumber,
        accountName: existing.accountName,
      },
    });
  }

  try {
    const acct = await createReservedAccount({
      email: user.email,
      name: user.name,
    });

    await db.insert(reservedAccounts).values({
      userId: user.id,
      accountReference: acct.accountReference,
      accountNumber: acct.accountNumber,
      bankName: acct.bankName,
      accountName: acct.accountName,
      createdAt: new Date(),
    });

    return NextResponse.json({
      account: {
        bankName: acct.bankName,
        accountNumber: acct.accountNumber,
        accountName: acct.accountName,
      },
    });
  } catch (err) {
    console.error("Monnify reserved account failed", err);
    return NextResponse.json(
      {
        error:
          "Could not create your transfer account right now. Try again shortly.",
      },
      { status: 502 },
    );
  }
}