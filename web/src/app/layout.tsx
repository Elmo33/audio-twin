import type { Metadata, Viewport } from "next";
import { Figtree } from "next/font/google";
import { BetaBanner, Footer, Header } from "@/components/SiteChrome";
import { WebAnalytics } from "@/components/WebAnalytics";
import { PUBLIC_ORIGIN } from "@/lib/site";
import "./globals.css";

const figtree = Figtree({ variable: "--font-figtree", subsets: ["latin", "latin-ext"], weight: ["400", "600", "700", "800", "900"] });

export const metadata: Metadata = {
  metadataBase: new URL(PUBLIC_ORIGIN),
  title: "Audio Twin Finder — find the listener Wrapped matched you with",
  description:
    "Wrapped 2026 gave you an Audio Twin but no way to reach them. Enter what your card shows and find each other.",
};

export const viewport: Viewport = { themeColor: "#121212" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${figtree.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <BetaBanner />
        <Header />
        <main className="flex flex-1 flex-col">{children}</main>
        <Footer />
        <WebAnalytics />
      </body>
    </html>
  );
}
