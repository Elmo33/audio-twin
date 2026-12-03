"use client";

import { useFormStatus } from "react-dom";
import { t } from "@/lib/copy";

export function DeleteButton() {
  const { pending } = useFormStatus();

  return (
    <button type="submit" disabled={pending} className="btn btn-danger w-full">
      {pending ? t.matches.deletePending : t.matches.deleteConfirm}
    </button>
  );
}
