import type { Metadata, Viewport } from "next";
import { Figtree } from "next/font/google";
import { DevNotice } from "@/components/DevNotice";
import { Footer, Header } from "@/components/SiteChrome";
import { TimedAnalytics } from "@/components/TimedAnalytics";
import { HOME_DESCRIPTION, HOME_TITLE, INDEXABLE, NOINDEX } from "@/lib/seo";
import { PUBLIC_ORIGIN } from "@/lib/site";
import "./globals.css";

const figtree = Figtree({ variable: "--font-figtree", subsets: ["latin", "latin-ext"], weight: ["400", "600", "700", "800", "900"] });

const verification = process.env.GOOGLE_SITE_VERIFICATION;

export const metadata: Metadata = {
  metadataBase: new URL(PUBLIC_ORIGIN),
  title: { default: HOME_TITLE, template: "%s | Audio Twin" },
  description: HOME_DESCRIPTION,
  robots: INDEXABLE ? { index: true, follow: true } : NOINDEX,
  ...(verification ? { verification: { google: verification } } : {}),
};

export const viewport: Viewport = { themeColor: "#121212" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${figtree.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <DevNotice />
        <Header />
        <main className="flex flex-1 flex-col">{children}</main>
        <Footer />
        <TimedAnalytics />
      </body>
    </html>
  );
}
