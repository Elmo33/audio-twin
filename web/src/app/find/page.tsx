import type { Metadata } from "next";
import { Suspense } from "react";
import { FindFlow } from "./FindFlow";
import { currentUser, getProfiles } from "@/lib/data";

export const metadata: Metadata = { title: "Find my Audio Twin" };

export default function FindPage() {
  return (
    <Suspense fallback={<FindFlow />}>
      <Prefilled />
    </Suspense>
  );
}

async function Prefilled() {
  const user = await currentUser();
  const profiles = user ? await getProfiles(user.id) : null;
  if (!user || !profiles) return <FindFlow />;
  return (
    <FindFlow
      initial={{ ...profiles, alias: user.alias, contact: user.contact, isAdult: user.is_adult }}
    />
  );
}
