import type { Metadata } from "next";
import { Suspense } from "react";
import { FindFlow } from "./FindFlow";
import { currentUser, getProfiles } from "@/lib/data";

export const metadata: Metadata = { title: "Find my Audio Twin" };

export default function FindPage() {
  // The fallback must not be an interactive form: React swaps it out when Prefilled
  // resolves, and anything typed into it would be wiped.
  return (
    <Suspense fallback={<FormSkeleton />}>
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

function FormSkeleton() {
  return (
    <div className="mx-auto w-full max-w-xl px-4 pt-4 sm:px-5 sm:pt-6" aria-busy="true">
      <div className="h-80 animate-pulse rounded-2xl bg-gradient-to-br from-[#7b2ff7]/40 to-[#c23cc9]/40" />
    </div>
  );
}
