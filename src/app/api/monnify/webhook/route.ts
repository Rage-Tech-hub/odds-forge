// src/app/api/monnify/webhook/route.ts
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { reservedAccounts } from "@/db/schema";
import { recordPaymentAndGrant, verifyHmac } from "@/lib/billing";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const raw = await req.text();

  // Monnify signs the raw body with HMAC-SHA512 using the secret key
  if (
    !verifyHmac(
      raw,
      req.headers.get("monnify-signature"),
      process.env.MONNIFY_SECRET_KEY,
      "sha512",
    )
  ) {
    return new NextResponse("Invalid signature", { status: 401 });
  }

  const event = JSON.parse(raw);
  if (event.eventType !== "SUCCESSFUL_TRANSACTION") {
    return NextResponse.json({ ok: true, ignored: true });
  }

  const d = event.eventData;
  if (d?.paymentStatus !== "PAID") {
    return NextResponse.json({ ok: true, ignored: true });
  }

  const accountReference = d?.product?.reference;
  const reference = d?.transactionReference;
  if (!accountReference || !reference) {
    return NextResponse.json({ ok: true, ignored: true });
  }

  const [acct] = await db
    .select()
    .from(reservedAccounts)
    .where(eq(reservedAccounts.accountReference, accountReference))
    .limit(1);
  if (!acct) {
    return NextResponse.json({ ok: true, ignored: true });
  }

  // Monnify sends naira. Store and compare in kobo.
  const amountKobo = Math.round(Number(d.amountPaid) * 100);

  const result = await recordPaymentAndGrant({
    userId: acct.userId,
    provider: "monnify",
    reference,
    amountKobo,
  });

  return NextResponse.json({ ok: true, result });
}