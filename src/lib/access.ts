// src/lib/access.ts
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { getAccess } from "@/lib/billing";

export type CurrentUser = { id: string; email: string; name: string };

export async function getCurrentUser(): Promise<CurrentUser | null> {
  const session = await auth.api.getSession({ headers: await headers() });
  const u = session?.user;
  if (!u?.id) return null;
  return { id: u.id, email: u.email, name: u.name ?? "" };
}

export type Viewer = {
  userId: string | null;
  signedIn: boolean;
  subscribed: boolean;
  plan: "trial" | "paid" | null;
  accessUntil: Date | null;
};

export async function getViewer(): Promise<Viewer> {
  const user = await getCurrentUser();
  if (!user) {
    return {
      userId: null,
      signedIn: false,
      subscribed: false,
      plan: null,
      accessUntil: null,
    };
  }
  const access = await getAccess(user.id);
  return {
    userId: user.id,
    signedIn: true,
    subscribed: access.subscribed,
    plan: access.plan,
    accessUntil: access.accessUntil,
  };
}