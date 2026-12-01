/** Vertical space a bottom sheet may occupy without crossing the screen edges. */
export function sheetFrame(input: {
  windowHeight: number;
  screenHeight: number;
  topInset: number;
  bottomInset: number;
  keyboard: number;
}): { maxHeight: number; marginBottom: number } {
  const windowHeight = Math.max(0, input.windowHeight);
  const screenHeight = Math.max(windowHeight, input.screenHeight);
  const topInset = clampInset(input.topInset, windowHeight);
  const bottomInset = clampInset(input.bottomInset, windowHeight);
  const keyboard = Math.max(0, input.keyboard);
  // Android can shrink the window and also report a keyboard height. Subtracting both
  // pushes the sheet off the top, so a clearly shrunk window keeps only the safe-area gap.
  const shrunk = windowHeight < screenHeight * 0.85;
  const marginBottom = !shrunk && keyboard > 0 ? keyboard : Math.max(bottomInset, 12);
  const available = windowHeight - topInset - marginBottom - 8;
  return {
    marginBottom,
    maxHeight: Math.max(0, available),
  };
}

/** Tab bar block height. Labels stay one line; the bar is a little taller than the old two-line minimum. */
export function tabBarBlockHeight(fontScale: number): number {
  const scale = Number.isFinite(fontScale) && fontScale > 0 ? fontScale : 1;
  return 80 + Math.round((scale - 1) * 18);
}

/** Scroll padding that clears the floating tab bar and the mic that rises above it. */
export function contentClearance(bottomInset: number, fontScale: number): number {
  return Math.max(bottomInset, 10) + tabBarBlockHeight(fontScale) + 28 + 40;
}

/**
 * Width of the bottom-center record target. Prefer a gap around the orb, and
 * never let that gap push the neighboring tabs under a 44pt touch.
 */
export function recordClusterWidth(barWidth: number, orbSize = 112, tabCount = 4, minTab = 44): number {
  const width = Number.isFinite(barWidth) && barWidth > 0 ? barWidth : 0;
  const count = tabCount > 0 ? tabCount : 1;
  const floor = minTab > 0 ? minTab : 0;
  const orb = orbSize > 0 ? orbSize : 0;
  const preferred = orb + 32;
  const maxFit = width - floor * count;
  if (maxFit <= orb) return Math.max(0, Math.min(orb, width));
  return Math.min(preferred, maxFit);
}

function clampInset(value: number, frame: number) {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.min(value, frame);
}

/**
 * Top inset for an edge-to-edge Android modal. The modal often reports 0 from
 * safe-area context, so the status-bar height is the fallback. 24 is the last
 * resort when both are missing, which keeps the sheet below the status bar.
 */
export function sheetTopInset(reported: number, statusBarHeight: number, platform: string): number {
  const safe = Number.isFinite(reported) && reported > 0 ? reported : 0;
  const status = Number.isFinite(statusBarHeight) && statusBarHeight > 0 ? statusBarHeight : 0;
  const resolved = Math.max(safe, status);
  if (platform === 'android') return Math.max(resolved, 24);
  return resolved;
}
