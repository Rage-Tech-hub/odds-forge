import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";

// Returns the signed-in user, or a 401 response to send back.
export async function requireUser(): Promise<
  { ok: true; userId: string } | { ok: false; response: NextResponse }
> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Please log in to continue." },
        { status: 401 },
      ),
    };
  }
  return { ok: true, userId: session.user.id };
}

// Protects admin-only routes such as /api/sync with a shared secret.
export function requireSyncSecret(req: Request): NextResponse | null {
  const expected = process.env.SYNC_SECRET;
  if (!expected) {
    return NextResponse.json(
      { error: "SYNC_SECRET is not set on the server." },
      { status: 500 },
    );
  }
  if (req.headers.get("x-sync-secret") !== expected) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  return null;
}