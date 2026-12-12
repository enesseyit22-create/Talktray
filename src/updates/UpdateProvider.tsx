import Constants from 'expo-constants';
import * as SplashScreen from 'expo-splash-screen';
import * as Updates from 'expo-updates';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';

import { isCaptureBusy, subscribeCaptureBusy } from '@/capture/activity';
import { UpdateOverlay } from '@/updates/UpdateOverlay';
import {
  CHECK_TIMEOUT_MS,
  openMoment,
  PENDING_RELOAD_DELAY_MS,
  settleWithin,
  shouldApplyPending,
  shouldCheckForUpdate,
  type UpdateReason,
} from '@/updates/update-policy';

export type UpdateStatus = 'idle' | 'checking' | 'ready' | 'current' | 'unavailable' | 'error';
type ApplyPhase = 'download' | 'restart';

type UpdateValue = {
  status: UpdateStatus;
  version: string;
  updateId: string;
  channel: string | null;
  runtimeVersion: string | null;
  check: (force?: boolean) => Promise<void>;
  restart: () => Promise<void>;
};

const UpdateContext = createContext<UpdateValue | null>(null);

/** When this copy of the app started running. */
const LAUNCHED_AT = Date.now();

function updatesOn() {
  return Platform.OS !== 'web' && Updates.isEnabled;
}

/**
 * Updates download quietly in the background and never interrupt someone who is
 * using the app. A downloaded update is applied only while the app is opening
 * (launch, or coming back after a while), behind the logo and "Updating" screen.
 * There is no "restart to update" card.
 */
export function UpdateProvider({ children }: { children: ReactNode }) {
  const native = Updates.useUpdates();
  const [status, setStatus] = useState<UpdateStatus>(updatesOn() && !__DEV__ ? 'idle' : 'unavailable');
  const [phase, setPhase] = useState<ApplyPhase | null>(null);
  const backgroundedAt = useRef<number | null>(null);
  const lastCheckAt = useRef<number | null>(null);
  const pending = useRef(false);
  const deferred = useRef<UpdateReason | null>(null);
  const applying = useRef(false);
  const checking = useRef(false);
  const fetching = useRef(false);

  const showOverlay = useCallback((next: ApplyPhase) => {
    setPhase(next);
    SplashScreen.hideAsync().catch(() => undefined);
  }, []);

  const reloadNow = useCallback(async () => {
    if (applying.current || isCaptureBusy()) return;
    applying.current = true;
    showOverlay('restart');
    await new Promise((resolve) => setTimeout(resolve, PENDING_RELOAD_DELAY_MS));
    if (isCaptureBusy()) {
      applying.current = false;
      setPhase(null);
      return;
    }
    try {
      await Updates.reloadAsync();
    } catch {
      applying.current = false;
      setPhase(null);
      setStatus('error');
    }
  }, [showOverlay]);

  /** Restart into the downloaded update, but only while the app is opening. */
  const applyIfOpening = useCallback(
    async (resuming: boolean) => {
      const decision = shouldApplyPending({
        enabled: updatesOn(),
        dev: __DEV__,
        captureActive: isCaptureBusy(),
        updatePending: pending.current,
        moment: openMoment({
          now: Date.now(),
          launchedAt: LAUNCHED_AT,
          backgroundedAt: backgroundedAt.current,
          resuming,
        }),
      });
      if (decision === 'reload') await reloadNow();
    },
    [reloadNow],
  );

  /** Download with no screen; the user keeps using the app. */
  const fetchQuietly = useCallback(async () => {
    if (fetching.current || applying.current) return;
    fetching.current = true;
    try {
      const fetched = await Updates.fetchUpdateAsync();
      if (fetched.isNew) {
        pending.current = true;
        setStatus('ready');
        await applyIfOpening(false);
      } else if (!pending.current) {
        setStatus('current');
      }
    } catch {
      setStatus('error');
    } finally {
      fetching.current = false;
    }
  }, [applyIfOpening]);

  /** Settings button: the user asked, so download with the updating screen and open it. */
  const downloadAndReload = useCallback(async () => {
    if (applying.current) return;
    applying.current = true;
    showOverlay('download');
    try {
      const fetched = await Updates.fetchUpdateAsync();
      if (!fetched.isNew && !pending.current) {
        applying.current = false;
        setPhase(null);
        setStatus('current');
        return;
      }
      if (isCaptureBusy()) {
        applying.current = false;
        pending.current = true;
        setPhase(null);
        setStatus('ready');
        return;
      }
      setPhase('restart');
      await Updates.reloadAsync();
    } catch {
      applying.current = false;
      setPhase(null);
      setStatus('error');
    }
  }, [showOverlay]);

  const check = useCallback(
    async (reason: UpdateReason) => {
      const decision = shouldCheckForUpdate({
        enabled: updatesOn(),
        dev: __DEV__,
        captureActive: isCaptureBusy(),
        reason,
        now: Date.now(),
        lastCheckAt: lastCheckAt.current,
      });
      if (decision === 'skip') {
        if (!updatesOn() || __DEV__) setStatus('unavailable');
        return;
      }
      if (decision === 'defer') {
        deferred.current = reason;
        return;
      }
      if (reason === 'manual' && pending.current) {
        await reloadNow();
        return;
      }
      if (checking.current || applying.current) return;
      checking.current = true;
      setStatus('checking');
      try {
        const result = await settleWithin(Updates.checkForUpdateAsync(), CHECK_TIMEOUT_MS);
        if (result.status === 'timeout') {
          setStatus(pending.current ? 'ready' : 'idle');
          return;
        }
        lastCheckAt.current = Date.now();
        if (result.status === 'error') {
          setStatus('error');
          return;
        }
        if (!result.value.isAvailable) {
          setStatus(pending.current ? 'ready' : 'current');
          return;
        }
        if (reason === 'manual') await downloadAndReload();
        else void fetchQuietly();
      } finally {
        checking.current = false;
      }
    },
    [downloadAndReload, fetchQuietly, reloadNow],
  );

  useEffect(() => {
    if (!native.isUpdatePending) return;
    pending.current = true;
    void applyIfOpening(false);
  }, [applyIfOpening, native.isUpdatePending]);

  useEffect(() => {
    const start = setTimeout(() => void check('cold'), 0);
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background') {
        backgroundedAt.current = Date.now();
        return;
      }
      if (next !== 'active') return;
      void (async () => {
        await applyIfOpening(true);
        if (!applying.current) await check('foreground');
      })();
    });
    const stop = subscribeCaptureBusy((active) => {
      if (active) return;
      const waiting = deferred.current;
      if (!waiting) return;
      deferred.current = null;
      void check(waiting);
    });
    return () => {
      clearTimeout(start);
      sub.remove();
      stop();
    };
  }, [applyIfOpening, check]);

  const value = useMemo<UpdateValue>(
    () => ({
      status,
      version: Constants.expoConfig?.version ?? '1.0.0',
      updateId: Updates.updateId ?? 'embedded',
      channel: Updates.channel,
      runtimeVersion: Updates.runtimeVersion,
      check: (force) => check(force ? 'manual' : 'foreground'),
      restart: async () => {
        if (!updatesOn() || __DEV__) return;
        await reloadNow();
      },
    }),
    [check, reloadNow, status],
  );

  return (
    <UpdateContext.Provider value={value}>
      {children}
      {phase ? <UpdateOverlay phase={phase} progress={native.downloadProgress} /> : null}
    </UpdateContext.Provider>
  );
}

export function useUpdates() {
  const value = useContext(UpdateContext);
  if (!value) throw new Error('useUpdates must be used within UpdateProvider');
  return value;
}
