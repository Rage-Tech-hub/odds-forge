// src/lib/monnify.ts
// Server-only. Never import this into a client component.
import { randomUUID } from "crypto";

const BASE = process.env.MONNIFY_BASE_URL ?? "https://sandbox.monnify.com";

async function monnifyToken(): Promise<string> {
  const basic = Buffer.from(
    `${process.env.MONNIFY_API_KEY}:${process.env.MONNIFY_SECRET_KEY}`,
  ).toString("base64");

  const res = await fetch(`${BASE}/api/v1/auth/login`, {
    method: "POST",
    headers: { Authorization: `Basic ${basic}` },
  });
  const data = await res.json();
  if (!res.ok || !data.requestSuccessful) {
    throw new Error(
      `Monnify login failed: ${data.responseMessage ?? res.status}`,
    );
  }
  return data.responseBody.accessToken as string;
}

export async function createReservedAccount(input: {
  email: string;
  name: string;
}) {
  const token = await monnifyToken();
  const accountReference = `OF${randomUUID().replace(/-/g, "")}`;
  const displayName = (input.name || input.email).slice(0, 40);

  const res = await fetch(`${BASE}/api/v2/bank-transfer/reserved-accounts`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      accountReference,
      accountName: `Oddsforge - ${displayName}`,
      currencyCode: "NGN",
      contractCode: process.env.MONNIFY_CONTRACT_CODE,
      customerEmail: input.email,
      customerName: displayName,
      getAllAvailableBanks: false,
      preferredBanks: ["035"],
    }),
  });

  const data = await res.json();
  if (!res.ok || !data.requestSuccessful) {
    throw new Error(
      `Monnify reserved account failed: ${data.responseMessage ?? res.status}`,
    );
  }

  // Handles both response layouts: accounts[] or a flat object
  const body = data.responseBody;
  const acct = body.accounts?.[0] ?? body;

  return {
    accountReference,
    accountNumber: acct.accountNumber as string,
    bankName: acct.bankName as string,
    accountName: (body.accountName ?? acct.accountName ?? displayName) as string,
  };
}