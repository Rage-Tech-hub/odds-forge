import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Inter, JetBrains_Mono } from "next/font/google";
import Providers from "@/components/providers";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  weight: ["400", "500", "600", "700"],
});

const jb = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jb",
  weight: ["400", "500", "600"],
});

export const metadata: Metadata = {
  title: "Oddsforge — Smart Picks & SportyBet Codes",
  description:
    "Today's matches analysed in plain language, combined to your instructions and turned into real SportyBet booking codes.",
};

export const viewport: Viewport = {
  themeColor: "#0c0d10",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className={`${inter.variable} ${jb.variable} antialiased`}>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
