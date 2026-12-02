import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Figtree } from "next/font/google";
import "./globals.css";

const figtree = Figtree({ variable: "--font-figtree", subsets: ["latin"], weight: ["400", "600", "700", "900"] });

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.SITE_URL ??
      (process.env.VERCEL_PROJECT_PRODUCTION_URL
        ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
        : "http://localhost:3000"),
  ),
  title: "Audio Twin Finder — find the listener Wrapped matched you with",
  description:
    "Wrapped 2026 gave you an Audio Twin but no way to reach them. Enter what your card shows and find each other.",
};

export const viewport: Viewport = { themeColor: "#121212" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${figtree.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <header className="sticky top-0 z-20 flex items-center justify-between bg-base/80 px-5 py-4 backdrop-blur">
          <Link href="/" className="flex items-center gap-2 text-lg font-black tracking-tight">
            <Logo />
            audio twin
          </Link>
          <Link href="/matches" className="text-sm font-bold text-muted hover:text-white">
            My matches
          </Link>
        </header>
        <main className="flex flex-1 flex-col">{children}</main>
        <footer className="px-5 py-8 text-center text-xs text-muted">
          Not affiliated with Spotify. We store only the fields you type — never screenshots.
        </footer>
      </body>
    </html>
  );
}

function Logo() {
  return (
    <span className="relative inline-flex h-7 w-7 items-center justify-center">
      <span className="absolute left-0 h-5 w-5 rounded-full bg-accent mix-blend-screen" />
      <span className="absolute right-0 h-5 w-5 rounded-full bg-[#ff6ad5] mix-blend-screen" />
    </span>
  );
}
