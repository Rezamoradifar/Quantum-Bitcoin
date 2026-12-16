import type { Metadata } from "next";
import "@fontsource-variable/manrope";
import "./globals.css";
import "./explorer.css";
import "./pulse.css";
import "./core-explorer.css";
import "./domains.css";
import "./quantum.css";

export const metadata: Metadata = {
  title: "QBX • Quantum Bitcoin Testnet",
  description:
    "A private test network for ML-DSA-87 transfers, proof of work and independent block verification.",
  icons: { icon: "/favicon.svg" },
  robots: { index: false, follow: false },
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
