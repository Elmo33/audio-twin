"use client";

import { useEffect } from "react";
import { OutageNotice } from "@/components/OutageNotice";

// Catches errors in pages (mostly the DB being down or overloaded) and keeps the site header and footer.
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return <OutageNotice error={error} retry={retry} />;
}
