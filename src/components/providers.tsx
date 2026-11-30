"use client";

import type { ReactNode } from "react";
import { SlipProvider } from "./slip-store";
import SlipDock from "./slip-dock";
import ToastHost from "./toast-host";

export default function Providers({ children }: { children: ReactNode }) {
  return (
    <SlipProvider>
      {children}
      <SlipDock />
      <ToastHost />
    </SlipProvider>
  );
}
