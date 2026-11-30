export async function register() {
  // Only start the 24/7 daily auto-updater inside the live Node.js server runtime
  // (never during `next build` static generation or edge workers).
  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    process.env.NEXT_PHASE !== "phase-production-build" &&
    process.env.NETLIFY !== "true"
  ) {
    const { startDailyAutoSync } = await import("@/lib/sync");
    startDailyAutoSync();
  }
}
