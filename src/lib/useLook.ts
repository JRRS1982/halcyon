"use client";

import { useSyncExternalStore } from "react";
import { LOOKS, type Look } from "./look";

// PREVIEW ONLY — see look.ts.
const isLook = (value: string | null | undefined): value is Look =>
  LOOKS.some((look) => look === value);

const subscribe = (onChange: () => void) => {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-look"],
  });
  return () => observer.disconnect();
};

const read = (): Look | null => {
  const value = document.documentElement.getAttribute("data-look");
  return isLook(value) ? value : null;
};

/** The active preview look, or null for the #289 baseline (and on the server). */
export function useLook(): Look | null {
  return useSyncExternalStore(subscribe, read, () => null);
}
