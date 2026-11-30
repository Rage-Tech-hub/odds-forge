import { requireUser } from "@/lib/require-user";
import { NextResponse } from "next/server";
import { getBoard } from "@/lib/queries";
import { ensureFreshBoard } from "@/lib/sync";
import { interpretPrompt, selectLegsAsync } from "@/lib/prompt-engine";

export const maxDuration = 40;

export async function POST(req: Request) {const gate = await requireUser();
if (!gate.ok) return gate.response;
  try {
    const body = (await req.json().catch(() => ({}))) as { prompt?: string };
    const prompt = (body.prompt ?? "").trim();
    if (prompt.length < 2) {
      return NextResponse.json(
        { error: "Type what kind of bet or match research you want." },
        { status: 400 },
      );
    }
    if (prompt.length > 500) {
      return NextResponse.json(
        { error: "Please keep instructions under 500 characters." },
        { status: 400 },
      );
    }

    // Never stall warm queries — only await if DB is empty
    await ensureFreshBoard();
    const board = await getBoard();
    if (board.length === 0) {
      return NextResponse.json(
        {
          error:
            "Matches are refreshing from SportyBet — please try again in a few seconds.",
        },
        { status: 503 },
      );
    }

    const rawPlan = interpretPrompt(prompt, board);
    const result = await selectLegsAsync(rawPlan, board);

    return NextResponse.json({
      ...result,
      boardSize: board.length,
    });
  } catch (err) {
    console.error("Prompt engine failed", err);
    return NextResponse.json(
      { error: "Could not process that request right now. Please try again." },
      { status: 500 },
    );
  }
}
