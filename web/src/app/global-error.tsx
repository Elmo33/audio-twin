"use client";

import { useEffect } from "react";
import { OutageNotice } from "@/components/OutageNotice";
import { t } from "@/lib/copy";
import "./globals.css";

// Only used when the root layout itself fails, so it renders its own document.
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <html lang="en" className="h-full antialiased">
      <body className="flex min-h-full flex-col">
        <title>{t.outage.title}</title>
        <main className="flex flex-1 flex-col">
          <OutageNotice error={error} retry={retry} />
        </main>
      </body>
    </html>
  );
}
