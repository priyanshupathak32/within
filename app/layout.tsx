import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import "@fontsource-variable/schibsted-grotesk";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Within: spend inside your limits", template: "%s | Within" },
  description: "Set a monthly limit for each kind of spending, log what you spend, and see at month end how you did.",
};
export const viewport: Viewport = { themeColor: "#3b1c46" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  await connection(); // Rendered per request: the content security policy uses a fresh nonce.
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
