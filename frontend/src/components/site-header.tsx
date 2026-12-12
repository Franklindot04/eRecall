"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { MouseEvent, Ref } from "react";

import { BackendStatus } from "@/components/backend-status";
import { useConversations } from "@/components/conversations-context";
import { BulbIcon, MenuIcon, MoreIcon, SettingsIcon, UserIcon } from "@/components/icons";
import { LogoTile } from "@/components/logo-mark";
import { MenuButton } from "@/components/menu-button";
import { useProfile } from "@/components/profile-context";
import { type PanelName, useShell } from "@/components/shell-context";
import { panelId } from "@/components/top-bar-panels";
import { iconButton } from "@/components/ui";
import { SUGGESTED_PROMPTS } from "@/components/welcome";

type SiteHeaderProps = {
  drawerOpen: boolean;
  onOpenSidebar: () => void;
  /** Opens the sidebar, or the drawer on phones, with Settings open just above the account row. */
  onOpenSettings: () => void;
  menuButtonRef: Ref<HTMLButtonElement>;
};

const navText =
  "relative block text-[15px] leading-[22px] transition-colors touch:min-w-11 touch:py-[11px] touch:text-center";

// The menu button keeps focus after an item is chosen, so a panel opened from
// the menu returns focus to it.
function focusedElement(): HTMLElement | null {
  return document.activeElement instanceof HTMLElement ? document.activeElement : null;
}

/** The initials from the profile name, or a person icon while no name is set. */
function AccountMark() {
  const { initials } = useProfile();
  if (initials === null) {
    return <UserIcon size={19} />;
  }
  return <span aria-hidden="true">{initials}</span>;
}

/** The line under the current page's link. */
function Underline() {
  return (
    <span
      aria-hidden="true"
      className="nav-underline absolute top-[28px] -right-0.5 -left-0.5 h-0.5 rounded-[2px] touch:top-[39px]"
    />
  );
}

export function SiteHeader({
  drawerOpen,
  onOpenSidebar,
  onOpenSettings,
  menuButtonRef,
}: SiteHeaderProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { sending, select } = useConversations();
  const { panel, openPanel, closePanel, requestPrompt } = useShell();
  const { name, email, isGuest } = useProfile();
  const accountLabel = isGuest ? "Guest" : (name ?? email ?? "Account");

  // Home is the home screen: a new conversation.
  function goHome(event?: MouseEvent) {
    event?.preventDefault();
    if (!sending) {
      select(null);
    }
    if (pathname !== "/") {
      router.push("/");
    }
  }

  function togglePanel(name: PanelName, opener: HTMLElement | null) {
    if (panel === name) {
      closePanel();
    } else {
      openPanel(name, opener);
    }
  }

  function pickPrompt(prompt: string) {
    requestPrompt(prompt);
    if (pathname !== "/") {
      router.push("/");
    }
  }

  // Guests have no memories, so they get no link to them.
  const pages = [
    { href: "/", label: "Home", onClick: goHome },
    ...(isGuest ? [] : [{ href: "/memories", label: "Memories", onClick: undefined }]),
  ];
  const helpOpen = panel === "help";
  // While the sidebar, and with it the account row, is out of sight (the
  // drawer on phones, or the icon strip), the account button opens a menu that
  // holds Settings, which opens the sidebar with the Settings panel in it.
  const sidebarHidden = "md:sidebar-expanded:hidden";
  const sidebarShown = "hidden md:sidebar-expanded:block";
  const avatar =
    "avatar flex h-[41px] w-[41px] shrink-0 touch:h-11 touch:w-11 items-center justify-center rounded-full border-2 border-[var(--avatar-line)] text-[15px] font-semibold text-avatar-fg";

  return (
    <header className="relative z-20 flex h-[60px] shrink-0 items-center gap-2 pt-2 pr-3 pl-3 md:h-[60px] md:pt-[19px] md:pr-[37px] md:pl-5">
      {/* Opens the drawer on phones; from 768 px up the strip has its own button. */}
      <button
        type="button"
        ref={menuButtonRef}
        data-sidebar-opener
        onClick={onOpenSidebar}
        aria-controls="sidebar"
        aria-expanded={drawerOpen}
        aria-label="Open sidebar"
        title="Open sidebar"
        className={`${iconButton} md:hidden`}
      >
        <MenuIcon />
      </button>
      <span className="flex items-center gap-2.5 md:hidden">
        <LogoTile size="small" />
        <span className="text-[19px] leading-7 font-normal">eRecall</span>
      </span>

      <nav aria-label="Main" className="ml-auto hidden md:mr-[80px] md:block">
        <ul className="flex items-center gap-4">
          {pages.map((page) => {
            const current = pathname === page.href;
            return (
              <li key={page.href}>
                <Link
                  href={page.href}
                  onClick={page.onClick}
                  aria-current={current ? "page" : undefined}
                  className={`${navText} rounded ${
                    current ? "text-nav-fg-active" : "text-nav-fg hover:text-nav-fg-active"
                  }`}
                >
                  {page.label}
                  {current && <Underline />}
                </Link>
              </li>
            );
          })}
          {/* Help opens a panel; only the current page's link is underlined. */}
          <li>
            <button
              type="button"
              data-panel-opener
              onClick={(event) => togglePanel("help", event.currentTarget)}
              aria-haspopup="dialog"
              aria-expanded={helpOpen}
              aria-controls={helpOpen ? panelId("help") : undefined}
              className={`${navText} rounded text-nav-fg hover:text-nav-fg-active`}
            >
              Help
            </button>
          </li>
        </ul>
      </nav>

      <div className="ml-auto flex items-center gap-2.5 md:ml-0">
        <BackendStatus />
        <MenuButton
          label="Tips"
          title="Tips: suggested prompts"
          heading="Suggested prompts"
          items={SUGGESTED_PROMPTS.map((prompt) => ({
            label: prompt,
            onSelect: () => pickPrompt(prompt),
          }))}
          menuClassName="w-[min(20rem,calc(100vw-1.5rem))]"
          buttonClassName="flex h-[39px] w-[39px] items-center justify-center rounded-full touch:h-11 touch:w-11 bg-tips-bg text-tips-fg transition-opacity hover:opacity-85"
        >
          <BulbIcon size={16} />
        </MenuButton>
        <div className={sidebarShown}>
          <button
            type="button"
            data-panel-opener
            onClick={(event) => togglePanel("account", event.currentTarget)}
            aria-haspopup="dialog"
            aria-expanded={panel === "account"}
            aria-controls={panel === "account" ? panelId("account") : undefined}
            aria-label={`Account: ${accountLabel}`}
            title={accountLabel}
            className={avatar}
          >
            <AccountMark />
          </button>
        </div>
        <div className={sidebarHidden}>
          <MenuButton
            label="Account and settings"
            title="Account and settings"
            items={[
              {
                label: "Settings",
                icon: <SettingsIcon size={15} />,
                onSelect: onOpenSettings,
              },
              {
                label: "Account",
                icon: <UserIcon size={15} />,
                onSelect: () => openPanel("account", focusedElement()),
              },
            ]}
            buttonClassName={avatar}
          >
            <AccountMark />
          </MenuButton>
        </div>
        {/* On phones the page links and Help share one menu. */}
        <div className="md:hidden">
          <MenuButton
            label="Pages and help"
            items={[
              { label: "Home", onSelect: () => goHome() },
              ...(isGuest
                ? []
                : [{ label: "Memories", onSelect: () => router.push("/memories") }]),
              { label: "Help", onSelect: () => openPanel("help", focusedElement()) },
            ]}
            buttonClassName={iconButton}
          >
            <MoreIcon />
          </MenuButton>
        </div>
      </div>
    </header>
  );
}
