"use client";

import { SETTINGS_PANEL_ID } from "@/components/settings-panel";
import { SettingsIcon, SparkleIcon } from "@/components/icons";
import { LogoTile } from "@/components/logo-mark";
import { useShell } from "@/components/shell-context";

const rowButton =
  "flex h-9 items-center justify-center gap-1.5 rounded-[9px] border border-side-card-button-line bg-side-card-button px-0 text-[13.5px] text-side-card-button-fg touch:h-11";

/**
 * The card at the bottom of the sidebar. For now it says eRecall runs in local
 * mode; sign-in takes its place once there are accounts. Its Settings button
 * opens the Settings panel just above it. In short windows the card keeps
 * only what it needs, so the conversation list and the panel have room.
 *
 * `compact` is set while Settings is open in the sidebar: the card keeps only
 * its Settings and Upgrade buttons, side by side, and the rest comes back when
 * Settings closes.
 */
export function SidebarCard({ compact = false }: { compact?: boolean }) {
  const { settingsOpen, openSettings, closeSettings } = useShell();

  return (
    <section
      aria-labelledby="local-mode-heading"
      className={`side-card relative mx-[12px] mb-[12px] flex shrink-0 overflow-hidden rounded-[18px] border border-side-card-line ${
        compact
          ? "flex-row items-center gap-2 p-2"
          : "flex-col items-center px-[14px] pt-4 pb-[14px] short:pt-[14px]"
      }`}
    >
      {!compact && <LogoTile size="card" className="shorter:hidden" />}
      <h2
        id="local-mode-heading"
        className={
          compact
            ? "sr-only"
            : "mt-2 text-[19px] leading-[26px] font-medium shorter:mt-0 tiny:sr-only"
        }
      >
        Local mode
      </h2>
      {!compact && (
        <p className="mt-[3px] px-[6px] text-center text-[13.5px] leading-[17px] text-side-card-text short:hidden">
          Your memories are kept in your own database.
        </p>
      )}
      <button
        type="button"
        data-settings-button
        onClick={() => (settingsOpen ? closeSettings() : openSettings())}
        aria-haspopup="dialog"
        aria-expanded={settingsOpen}
        aria-controls={settingsOpen ? SETTINGS_PANEL_ID : undefined}
        className={`flex items-center justify-center gap-2 rounded-[10px] bg-side-card-main font-medium text-side-card-main-fg transition-opacity hover:opacity-90 touch:h-11 ${
          compact
            ? "h-9 min-w-0 flex-1 text-[14px]"
            : "mt-[11px] h-[41px] w-full text-[15px] tiny:mt-0"
        }`}
      >
        <SettingsIcon size={15} />
        Settings
      </button>
      <div className={compact ? "flex min-w-0 flex-1" : "mt-[9px] flex w-full tiny:hidden"}>
        <button
          type="button"
          aria-disabled="true"
          aria-describedby="upgrade-soon"
          className={`${rowButton} w-full cursor-not-allowed`}
        >
          <SparkleIcon size={13} />
          Upgrade
          <span
            id="upgrade-soon"
            className="rounded-[8px] bg-side-card-tag px-1.5 text-[10.5px] leading-4 text-side-card-tag-fg"
          >
            Soon
          </span>
        </button>
      </div>
    </section>
  );
}
