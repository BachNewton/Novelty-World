import type { Metadata, Viewport } from "next";
import { Space_Grotesk, Space_Mono } from "next/font/google";
import Script from "next/script";
import { DEFAULT_OG_IMAGE } from "@/shared/lib/og/metadata";
import { meterServerCpu } from "@/shared/lib/server-cpu/report";
import "./globals.css";

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-sans",
});

const spaceMono = Space_Mono({
  subsets: ["latin"],
  weight: ["400", "700"],
  variable: "--font-mono",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://novelty-world.vercel.app"),
  title: "Novelty World",
  description: "Kyle's novel ideas built with imagination and code",
  manifest: "/manifest.json",
  openGraph: {
    title: "Novelty World",
    description: "Kyle's novel ideas built with imagination and code",
    siteName: "Novelty World",
    images: [DEFAULT_OG_IMAGE],
  },
};

export const viewport: Viewport = {
  themeColor: "#0a0a0a",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // A page rendered on the server, rather than served as built, is server CPU.
  meterServerCpu("pages");
  return (
    <html lang="en" className={`${spaceGrotesk.variable} ${spaceMono.variable}`}>
      <head />
      <body className="font-sans antialiased">
        {children}
        <Script id="sw-register" strategy="afterInteractive">{`
          if ('serviceWorker' in navigator) {
            navigator.serviceWorker.register('/sw.js');
          }
        `}</Script>
      </body>
    </html>
  );
}
