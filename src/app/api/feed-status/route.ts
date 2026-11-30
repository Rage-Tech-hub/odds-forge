import { NextResponse } from "next/server";
import { getFeedStatus } from "@/lib/sync";

export const dynamic = "force-dynamic";

export async function GET() {
  const status = await getFeedStatus();
  return NextResponse.json(status);
}
