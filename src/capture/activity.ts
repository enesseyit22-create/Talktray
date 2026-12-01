let active = false;
const listeners = new Set<(active: boolean) => void>();

/** True while a take is recording or the audio is still being sent. */
export function isCaptureBusy(): boolean {
  return active;
}

export function setCaptureBusy(next: boolean) {
  if (active === next) return;
  active = next;
  listeners.forEach((listener) => listener(next));
}

export function subscribeCaptureBusy(listener: (active: boolean) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
