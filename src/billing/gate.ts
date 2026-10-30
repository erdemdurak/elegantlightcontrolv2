import type { AmbientMode } from "../types";

/**
 * Which parts of the app a free install may use.
 *
 * The whole app used to sit behind the paywall, so the first thing a new owner saw was a price
 * for something they had no way of knowing worked with their kit. Free now covers everything
 * needed to prove the controller responds and to live with it day to day: connect, power,
 * colour, brightness and four presets. Paid is animation and automation — the other twelve
 * presets, the effect modes, saved cabins, the schedule, the cycle, Siri and CarPlay.
 *
 * One module, because a split spread across the UI drifts. It is also published to the native
 * side: CarPlay rows and Siri intents write to the controller with no JS runtime involved, so
 * they have to gate on the same lists rather than a Swift copy of them. See publishEntitlement.
 */

/** Four of the sixteen: the amber that matches the dash, the cluster pair, a blue and a pastel. */
export const FREE_THEME_IDS = ["burmester", "amg", "night-drive", "ice"];

/** Static colour only — the animated modes are the thing worth paying for. */
export const FREE_MODES: AmbientMode[] = ["monochrome"];

export function isThemeFree(id: string): boolean {
  return FREE_THEME_IDS.includes(id);
}

export function isModeFree(mode: AmbientMode): boolean {
  return FREE_MODES.includes(mode);
}
