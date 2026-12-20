"use client";

import { useSyncExternalStore } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";

function subscribe(update: () => void) {
  const media = window.matchMedia(QUERY);
  media.addEventListener("change", update);
  return () => media.removeEventListener("change", update);
}

function read() {
  return window.matchMedia(QUERY).matches;
}

export function useSystemReducedMotion() {
  return useSyncExternalStore(subscribe, read, () => false);
}
