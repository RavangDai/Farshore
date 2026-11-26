// Interface sounds from anywhere in the menus (a glass drawer opening, a
// difficulty chosen, an answer judged) without each component knowing the
// audio engine: the app connects the sink once; until then requests are
// simply dropped. Each sound names its purpose (voyage-audio.ts UI_SOUNDS).

import type { UiSound } from "./voyage-audio.ts";

let sink: ((name: UiSound) => void) | null = null;

export function setUiSink(next: ((name: UiSound) => void) | null) { sink = next; }

export function uiSound(name: UiSound) { sink?.(name); }
