"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { storeApi } from "./api";
import { useSession } from "./session";
import { readStored, writeStored } from "./storage";

/**
 * Saved items: kept in this browser while signed out, in the account (saved_items) once
 * signed in. Signing in merges what was saved on this device into the account.
 */
interface SavedContextValue {
  savedIds: string[];
  ready: boolean;
  isSaved: (productId: string) => boolean;
  toggle: (productId: string) => void;
  save: (productId: string) => void;
}

const STORAGE_KEY = "sidi.saved.v1";
const SavedContext = createContext<SavedContextValue | null>(null);

export function SavedProvider({ children }: { children: ReactNode }) {
  const { shopper } = useSession();
  const signedIn = shopper !== null;
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  const syncedFor = useRef<string | null>(null);

  useEffect(() => {
    if (!signedIn) {
      syncedFor.current = null;
      setSavedIds(readStored<string[]>(STORAGE_KEY, []));
      setReady(true);
      return;
    }
    if (syncedFor.current === shopper.id) return;
    syncedFor.current = shopper.id;
    const local = readStored<string[]>(STORAGE_KEY, []);
    storeApi
      .mergeSaved(local)
      .then((ids) => {
        setSavedIds(ids);
        writeStored(STORAGE_KEY, []);
      })
      .catch(() => setSavedIds(local))
      .finally(() => setReady(true));
  }, [signedIn, shopper]);

  useEffect(() => {
    if (ready && !signedIn) writeStored(STORAGE_KEY, savedIds);
  }, [savedIds, ready, signedIn]);

  const value = useMemo<SavedContextValue>(() => {
    const set = (productId: string, saved: boolean) => {
      setSavedIds((current) =>
        saved
          ? current.includes(productId)
            ? current
            : [productId, ...current]
          : current.filter((id) => id !== productId),
      );
      if (signedIn) {
        (saved ? storeApi.save(productId) : storeApi.unsave(productId)).catch(() => {
          // Put it back if the account didn't take the change.
          setSavedIds((current) =>
            saved
              ? current.filter((id) => id !== productId)
              : current.includes(productId)
                ? current
                : [productId, ...current],
          );
        });
      }
    };
    return {
      savedIds,
      ready,
      isSaved: (productId) => savedIds.includes(productId),
      toggle: (productId) => set(productId, !savedIds.includes(productId)),
      save: (productId) => set(productId, true),
    };
  }, [savedIds, ready, signedIn]);

  return <SavedContext.Provider value={value}>{children}</SavedContext.Provider>;
}

export function useSaved(): SavedContextValue {
  const context = useContext(SavedContext);
  if (!context) throw new Error("useSaved must be used inside <SavedProvider>");
  return context;
}
