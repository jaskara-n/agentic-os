import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Instrument_Sans } from "next/font/google";
import { Suspense } from "react";
import "./globals.css";
import { Nav } from "@/components/nav";

const display = Bricolage_Grotesque({ variable: "--font-display", subsets: ["latin"] });
const body = Instrument_Sans({ variable: "--font-body", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Agentic OS",
  description: "Your agents, tasks and memory in one place",
  appleWebApp: { capable: true, title: "Agentic OS" },
};

export const viewport: Viewport = { themeColor: "#14213d" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable}`}>
      <body className="min-h-screen font-sans antialiased lg:flex">
        <Suspense>
          <Nav />
        </Suspense>
        <main className="mx-auto w-full max-w-5xl flex-1 px-5 pb-24 pt-8 sm:pt-10 lg:px-10">
          {children}
        </main>
      </body>
    </html>
  );
}
