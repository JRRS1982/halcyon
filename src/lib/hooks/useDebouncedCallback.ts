"use client";

import { useCallback, useEffect, useRef } from "react";

// Calls that don't supply `keyOf` share this key, so they keep coalescing
// into one pending write — the pre-existing, correct behaviour for a call
// like Ledger's single search value. A Symbol so it can never collide with
// a real key `keyOf` returns.
const DEFAULT_KEY = Symbol("useDebouncedCallback.defaultKey");

// Returns a stable callback that delays invoking `fn` until `delay` ms have
// passed without another call sharing the same key. Pass `keyOf` to
// identify which pending edit a call belongs to (e.g. an item id), so
// per-item calls debounce independently instead of cancelling each other's
// pending writes. Without `keyOf`, every call shares one key and continues
// to coalesce into the latest call — the original single-timer behaviour.
// The latest `fn` reference is always used. Unmounting cancels every pending
// call, which suits a search or a suggestion nobody is left to see. A save is
// different: pass `flushOnUnmount` and each pending call runs at once instead,
// so leaving the page inside the delay does not lose what was typed.
//
// biome-ignore lint/suspicious/noExplicitAny: generic callback type
export function useDebouncedCallback<T extends (...args: any[]) => void>(
  fn: T,
  delay: number,
  keyOf?: (...args: Parameters<T>) => string | number,
  { flushOnUnmount = false }: { flushOnUnmount?: boolean } = {},
): (...args: Parameters<T>) => void {
  const pendingRef = useRef(
    new Map<
      string | number | typeof DEFAULT_KEY,
      { timeout: ReturnType<typeof setTimeout>; args: Parameters<T> }
    >(),
  );
  const fnRef = useRef(fn);
  const keyOfRef = useRef(keyOf);

  useEffect(() => {
    fnRef.current = fn;
  }, [fn]);

  useEffect(() => {
    keyOfRef.current = keyOf;
  }, [keyOf]);

  useEffect(() => {
    const pending = pendingRef.current;
    return () => {
      for (const { timeout, args } of pending.values()) {
        clearTimeout(timeout);
        if (flushOnUnmount) fnRef.current(...args);
      }
      pending.clear();
    };
  }, [flushOnUnmount]);

  return useCallback(
    (...args: Parameters<T>) => {
      const key = keyOfRef.current ? keyOfRef.current(...args) : DEFAULT_KEY;
      const existing = pendingRef.current.get(key);
      if (existing) clearTimeout(existing.timeout);
      const timeout = setTimeout(() => {
        pendingRef.current.delete(key);
        fnRef.current(...args);
      }, delay);
      pendingRef.current.set(key, { timeout, args });
    },
    [delay],
  );
}
