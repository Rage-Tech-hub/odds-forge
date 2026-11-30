import { NextResponse } from "next/server";
import { buildSmartSlip } from "@/lib/queries";
import type { BuilderProfile } from "@/lib/engine";

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      profile?: BuilderProfile;
      targetOdds?: number;
    };
    const profile: BuilderProfile =
      body.profile && ["SAFE", "BALANCED", "RISKY"].includes(body.profile)
        ? body.profile
        : "BALANCED";
    const result = await buildSmartSlip(profile, body.targetOdds);
    if (result.legs.length === 0) {
      return NextResponse.json(
        { error: "No selections match that profile today." },
        { status: 404 },
      );
    }
    return NextResponse.json(result);
  } catch (err) {
    console.error("Builder failed", err);
    return NextResponse.json(
      { error: "The builder could not run right now." },
      { status: 500 },
    );
  }
}
