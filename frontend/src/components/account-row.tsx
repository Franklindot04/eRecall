"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { UserIcon } from "@/components/icons";
import { useProfile } from "@/components/profile-context";
import { SETTINGS_PANEL_ID } from "@/components/settings-panel";
import { useShell } from "@/components/shell-context";
import { accountLines } from "@/lib/account";
import { signInPath } from "@/lib/auth";
import { isUpgraded } from "@/lib/plan";

/**
 * The row at the bottom of the sidebar: the avatar or initials, the name (or
 * the email) and the email under it. Pressing it opens Settings just above it,
 * and pressing it again closes Settings. While the user has not upgraded, an
 * "Upgrade" pill sits at its end; it is not built yet, says so to screen
 * readers, and does nothing. A guest sees "Guest" and a "Sign in" button there
 * instead.
 */
export function AccountRow() {
  const { settingsOpen, openSettings, closeSettings } = useShell();
  const profile = useProfile();
  const { initials, isGuest } = profile;
  const lines = accountLines(profile);
  const pathname = usePathname();
  const upgraded = isUpgraded();

  return (
    <div className="shrink-0 border-t border-sidebar-line p-2">
      <div
        data-account-row
        className={`flex items-center gap-1 rounded-[12px] border transition-colors ${
          settingsOpen
            ? "border-line bg-surface-active"
            : "border-transparent hover:bg-surface-hover"
        }`}
      >
        <button
          type="button"
          data-settings-button
          onClick={() => (settingsOpen ? closeSettings(true) : openSettings())}
          aria-haspopup="dialog"
          aria-expanded={settingsOpen}
          aria-controls={settingsOpen ? SETTINGS_PANEL_ID : undefined}
          className="flex h-[50px] min-w-0 flex-1 items-center gap-2.5 rounded-[11px] pl-2 text-left"
        >
          <span
            aria-hidden="true"
            className="avatar flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[12.5px] font-semibold text-avatar-fg"
          >
            {initials ?? <UserIcon size={15} />}
          </span>
          <span className="flex min-w-0 flex-1 flex-col leading-[17px]">
            <span className="sr-only">Settings and account: </span>
            <span className="truncate text-[14px] text-fg">{lines.first}</span>
            {lines.second && (
              <span className="truncate text-[12px] text-fg-muted">{lines.second}</span>
            )}
          </span>
        </button>
        {isGuest && (
          <Link
            href={signInPath(pathname)}
            className="mr-2 inline-flex shrink-0 items-center rounded-[9px] border border-accent-line bg-accent-soft px-[9px] py-[3px] text-[12px] leading-4 text-accent-text hover:bg-surface-hover touch:min-h-11 touch:min-w-11 touch:justify-center"
          >
            Sign in
          </Link>
        )}
        {!isGuest && !upgraded && (
          <button
            type="button"
            aria-disabled="true"
            onClick={(event) => event.preventDefault()}
            className="mr-2 shrink-0 cursor-not-allowed rounded-[9px] border border-accent-line bg-accent-soft px-[9px] py-[3px] text-[12px] leading-4 text-accent-text touch:min-h-11 touch:min-w-11"
          >
            Upgrade<span className="sr-only">, Soon</span>
          </button>
        )}
      </div>
    </div>
  );
}
