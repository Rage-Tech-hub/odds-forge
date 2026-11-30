import { syncFromSportyBet } from "../../src/lib/sync";

export const config = {
  schedule: "*/15 * * * *",
};

export default async function scheduledSync() {
  const result = await syncFromSportyBet({ deepResearchLimit: 50 });

  if (!result.ok) {
    console.error("[scheduled-sync] SportyBet refresh failed:", result.message);
    return Response.json(result, { status: 502 });
  }

  return Response.json(result);
}
