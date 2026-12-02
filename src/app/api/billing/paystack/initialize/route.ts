// src/app/api/billing/paystack/initialize/route.ts
import { NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { getCurrentUser } from "@/lib/access";
import { PLAN_KEYS, planKobo } from "@/lib/plans";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { error: "Please log in to continue." },
      { status: 401 },
    );
  }

  const body = await req.json().catch(() => null);
  const plan = PLAN_KEYS.find((k) => k === body?.plan);
  if (!plan) {
    return NextResponse.json({ error: "Choose a plan first." }, { status: 400 });
  }

  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) {
    return NextResponse.json(
      { error: "Card payments are not configured yet." },
      { status: 503 },
    );
  }

  const reference = `OFPS${randomUUID().replace(/-/g, "")}`;

  const res = await fetch("https://api.paystack.co/transaction/initialize", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secret}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email: user.email,
      amount: planKobo(plan),
      currency: "NGN",
      reference,
      callback_url: `${process.env.APP_URL}/pricing?paid=1`,
      metadata: { userId: user.id, plan },
    }),
  });

  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.status) {
    console.error("Paystack initialize failed", data);
    return NextResponse.json(
      { error: "Could not start card payment. Try again shortly." },
      { status: 502 },
    );
  }

  return NextResponse.json({ authorizationUrl: data.data.authorization_url });
}