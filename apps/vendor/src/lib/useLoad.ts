"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Loads data for a page and reloads when `key` changes. `reload()` re-fetches without
 * blanking the page; `setData` applies a response from an action straight away.
 */
export function useLoad<T>(load: () => Promise<T>, key: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const loadRef = useRef(load);
  loadRef.current = load;
  const request = useRef(0);

  const run = useCallback(async () => {
    const id = ++request.current;
    setLoading(true);
    try {
      const result = await loadRef.current();
      if (id !== request.current) return;
      setData(result);
      setError(null);
    } catch (caught) {
      if (id !== request.current) return;
      setError(caught instanceof Error ? caught.message : "Something went wrong.");
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void run();
  }, [key, run]);

  return { data, error, loading, reload: run, setData };
}
