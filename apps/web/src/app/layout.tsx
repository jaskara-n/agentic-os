import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import "./globals.css";
import { Shell } from "@/components/shell";

const sans = Geist({ variable: "--font-geist", subsets: ["latin"] });
const mono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Agentic OS", template: "%s · Agentic OS" },
  description: "Your agents, tasks and memory in one place",
  appleWebApp: { capable: true, title: "Agentic OS", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5f6f8" },
    { media: "(prefers-color-scheme: dark)", color: "#0f1218" },
  ],
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body className="min-h-screen font-sans text-sm antialiased lg:flex">
        <Suspense fallback={<div className="hidden w-60 shrink-0 border-r border-line lg:block" />}>
          <Shell />
        </Suspense>
        <main className="canvas-grid min-h-screen min-w-0 flex-1">
          <div className="mx-auto w-full max-w-6xl px-4 pb-28 pt-6 sm:px-6 lg:px-10 lg:pb-16 lg:pt-8">
            {children}
          </div>
        </main>
      </body>
    </html>
  );
}
