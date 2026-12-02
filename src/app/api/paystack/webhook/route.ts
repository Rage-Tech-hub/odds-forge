// src/app/api/paystack/webhook/route.ts
import { NextResponse } from "next/server";
import { recordPaymentAndGrant, verifyHmac } from "@/lib/billing";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const raw = await req.text();

  // Paystack signs the raw body with HMAC-SHA512 using the secret key
  if (
    !verifyHmac(
      raw,
      req.headers.get("x-paystack-signature"),
      process.env.PAYSTACK_SECRET_KEY,
      "sha512",
    )
  ) {
    return new NextResponse("Invalid signature", { status: 401 });
  }

  const event = JSON.parse(raw);
  if (event.event !== "charge.success") {
    return NextResponse.json({ ok: true, ignored: true });
  }

  const d = event.data;
  if (d?.status !== "success" || d?.currency !== "NGN") {
    return NextResponse.json({ ok: true, ignored: true });
  }

  const userId = d.metadata?.userId;
  if (!userId || !d.reference) {
    return NextResponse.json({ ok: true, ignored: true });
  }

  const result = await recordPaymentAndGrant({
    userId,
    provider: "paystack",
    reference: d.reference,
    amountKobo: Number(d.amount),
  });

  return NextResponse.json({ ok: true, result });
}