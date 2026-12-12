"use client";

import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import { useAuth } from "@/components/use-auth";
import { type Profile, getProfile, updateProfile } from "@/lib/api";
import { firstName } from "@/lib/greeting";

/** How long the greeting waits for the profile before it shows without the name. */
const PROFILE_WAIT_MS = 1500;

type ProfileState = {
  /** The display name, or null while no name is set or the profile is unknown. */
  name: string | null;
  initials: string | null;
  /** The name the account came with, such as the GitHub name. Null for guests. */
  accountName: string | null;
  /** The first word of the profile name, else of the account's name, to greet with. */
  greetingName: string | null;
  /** The account's email. Null for guests. */
  email: string | null;
  isGuest: boolean;
  /**
   * False until the profile has arrived, failed, or taken too long. The
   * greeting stays hidden, with its space kept, until then.
   */
  settled: boolean;
  /** Saves a new name and returns the saved profile. Throws when saving fails. */
  saveName: (name: string) => Promise<Profile>;
};

const ProfileContext = createContext<ProfileState | null>(null);

export function ProfileProvider({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [settled, setSettled] = useState(false);

  useEffect(() => {
    let active = true;
    const wait = window.setTimeout(() => setSettled(true), PROFILE_WAIT_MS);
    getProfile()
      .then((loaded) => {
        if (active) {
          setProfile(loaded);
        }
      })
      .catch(() => {
        // Without the profile the page greets without a name.
      })
      .finally(() => {
        if (active) {
          window.clearTimeout(wait);
          setSettled(true);
        }
      });
    return () => {
      active = false;
      window.clearTimeout(wait);
    };
  }, []);

  const saveName = useCallback(async (name: string) => {
    const saved = await updateProfile(name);
    setProfile(saved);
    setSettled(true);
    return saved;
  }, []);

  const user = auth.status === "user" ? auth : null;
  const value = useMemo(() => {
    const name = profile?.display_name ?? null;
    const accountName = user?.displayName ?? null;
    return {
      name,
      initials: profile?.initials ?? null,
      accountName,
      greetingName: firstName(name) ?? firstName(accountName),
      email: user?.email ?? profile?.email ?? null,
      isGuest: auth.status === "guest" || profile?.is_guest === true,
      settled,
      saveName,
    };
  }, [profile, settled, saveName, user, auth.status]);

  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>;
}

export function useProfile(): ProfileState {
  const state = useContext(ProfileContext);
  if (state === null) {
    throw new Error("useProfile must be used inside ProfileProvider");
  }
  return state;
}
