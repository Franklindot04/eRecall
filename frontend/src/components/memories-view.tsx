"use client";

import Link from "next/link";

import { LogoTile } from "@/components/logo-mark";
import { MemoryList } from "@/components/memory-list";
import { useProfile } from "@/components/profile-context";
import { primaryButton } from "@/components/ui";
import { signInPath } from "@/lib/auth";

/** The Memories page: the list for an account, and a note to sign in for a guest. */
export function MemoriesView() {
  const { isGuest } = useProfile();
  if (!isGuest) {
    return <MemoryList />;
  }
  return (
    <div className="mx-auto flex w-full max-w-[520px] flex-col items-center gap-4 px-6 pt-[clamp(24px,10vh,96px)] pb-10 text-center">
      <LogoTile size="home" />
      <h1 className="text-[26px] leading-9 font-normal">Memories are off for guests</h1>
      <p className="text-[14.5px] leading-6 text-fg-muted">
        Sign in to have eRecall remember facts, preferences, events and goals from your
        conversations, and to see, edit or export them here.
      </p>
      <Link href={signInPath("/memories")} className={primaryButton}>
        Sign in
      </Link>
    </div>
  );
}
