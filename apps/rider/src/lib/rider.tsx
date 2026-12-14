"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { RiderHomeDto } from "@sidi/shared";
import { ApiError, api } from "./api";

const POLL_MS = 15_000;

interface RiderContextValue {
  home: RiderHomeDto;
  refresh: () => Promise<RiderHomeDto | null>;
  setHome: (home: RiderHomeDto) => void;
}

const RiderContext = createContext<RiderContextValue | null>(null);

export function useRider(): RiderContextValue {
  const value = useContext(RiderContext);
  if (!value) throw new Error("useRider outside RiderProvider");
  return value;
}

/** Rings (sound and vibration) when a new delivery is assigned. */
function ring() {
  // Browsers only allow sound and vibration after the rider has tapped the app once.
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
  try {
    navigator.vibrate?.([300, 150, 300]);
  } catch {
    // Not supported.
  }
  try {
    const Ctor =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    [0, 0.25, 0.5].forEach((delay, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = i % 2 ? 988 : 784;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + delay);
      gain.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + delay + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + delay + 0.22);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + delay);
      osc.stop(ctx.currentTime + delay + 0.25);
    });
  } catch {
    // Audio blocked until the rider taps the screen once.
  }
}

/** Loads the signed-in rider, polls for new deliveries and opens "New delivery" when one arrives. */
export function RiderProvider({
  children,
  fallback,
  Retry,
}: {
  children: ReactNode;
  fallback: ReactNode;
  Retry: (props: { message: string; onRetry: () => void }) => ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [home, setHome] = useState<RiderHomeDto | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const seen = useRef<string | null>(null);
  const pathRef = useRef(pathname);
  pathRef.current = pathname;

  const apply = useCallback(
    (next: RiderHomeDto) => {
      setHome(next);
      const incoming = next.incoming?.id ?? null;
      if (incoming && incoming !== seen.current) {
        seen.current = incoming;
        ring();
        // Not over "Confirm delivered": the rider is with a customer.
        if (!pathRef.current.startsWith("/new/") && !pathRef.current.endsWith("/delivered"))
          router.push(`/new/${incoming}`);
      }
    },
    [router],
  );

  const refresh = useCallback(async () => {
    try {
      const next = await api.home();
      apply(next);
      return next;
    } catch {
      return null;
    }
  }, [apply]);

  const load = useCallback(() => {
    setFailed(null);
    api
      .home()
      .then(apply)
      .catch((caught) => {
        if (caught instanceof ApiError && caught.status === 401) router.replace("/sign-in");
        else setFailed(caught instanceof Error ? caught.message : "Something went wrong.");
      });
  }, [apply, router]);

  useEffect(() => {
    load();
    const timer = window.setInterval(() => void refresh(), POLL_MS);
    const onVisible = () => document.visibilityState === "visible" && void refresh();
    const signedOut = () => router.replace("/sign-in");
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("sidi:signed-out", signedOut);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("sidi:signed-out", signedOut);
    };
  }, [load, refresh, router]);

  if (!home) return <>{failed ? <Retry message={failed} onRetry={load} /> : fallback}</>;
  return <RiderContext.Provider value={{ home, refresh, setHome: apply }}>{children}</RiderContext.Provider>;
}
