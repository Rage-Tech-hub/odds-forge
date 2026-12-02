// src/lib/require-subscriber.ts
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/access";
import { getAccess } from "@/lib/billing";

type Gate =
  | { ok: true; userId: string }
  | { ok: false; response: NextResponse };

export async function requireSubscriber(): Promise<Gate> {
  const user = await getCurrentUser();
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Please log in to continue." },
        { status: 401 },
      ),
    };
  }

  const access = await getAccess(user.id);
  if (!access.subscribed) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: "Your access has ended. Choose a plan to continue.",
          code: "SUBSCRIPTION_REQUIRED",
        },
        { status: 403 },
      ),
    };
  }

  return { ok: true, userId: user.id };
}