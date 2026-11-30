"use client";

import { useSlip } from "./slip-store";

export default function ToastHost() {
  const { toasts } = useSlip();
  if (toasts.length === 0) return null;
  return (
    <div className="pointer-events-none fixed bottom-5 left-1/2 z-[90] flex -translate-x-1/2 flex-col items-center gap-1.5">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`rounded-full border px-3.5 py-1.5 text-xs font-medium shadow-md backdrop-blur-md ${
            t.tone === "err"
              ? "border-alert/40 bg-panel text-alert"
              : t.tone === "warn"
                ? "border-gold/40 bg-panel text-gold"
                : "border-line2 bg-panel text-white"
          }`}
        >
          {t.msg}
        </div>
      ))}
    </div>
  );
}
