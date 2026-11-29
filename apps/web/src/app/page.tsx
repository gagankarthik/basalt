import type { Metadata } from "next";
import localFont from "next/font/local";
import Landing from "@/components/Landing";

const display = localFont({ src: "../fonts/InterDisplay-Medium.woff2", weight: "500", variable: "--font-inter-display" });

export const metadata: Metadata = {
  title: "Basalt: zero-impact PostgreSQL analytics",
  description: "Copy PostgreSQL to a fast columnar warehouse on one server, with personal data masked before it is stored and real-time sync that never slows production.",
};

export default function Page() {
  return <div className={display.variable}><Landing /></div>;
}

