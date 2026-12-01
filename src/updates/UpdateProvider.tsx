import Constants from 'expo-constants';
import * as SplashScreen from 'expo-splash-screen';
import * as Updates from 'expo-updates';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';

import { isCaptureBusy, subscribeCaptureBusy } from '@/capture/activity';
import { UpdateOverlay } from '@/updates/UpdateOverlay';
import {
  COLD_START_TIMEOUT_MS,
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
  promptVisible: boolean;
  check: (force?: boolean) => Promise<void>;
  restart: () => Promise<void>;
  dismiss: () => void;
};

const UpdateContext = createContext<UpdateValue | null>(null);

function updatesOn() {
  return Platform.OS !== 'web' && Updates.isEnabled;
}

export function UpdateProvider({ children }: { children: ReactNode }) {
  const native = Updates.useUpdates();
  const [status, setStatus] = useState<UpdateStatus>(updatesOn() && !__DEV__ ? 'idle' : 'unavailable');
  const [phase, setPhase] = useState<ApplyPhase | null>(null);
  const [promptVisible, setPromptVisible] = useState(false);
  const lastCheckAt = useRef<number | null>(null);
  const pendingNow = useRef(false);
  const deferred = useRef<UpdateReason | 'pending' | null>(null);
  const applying = useRef(false);
  const checking = useRef(false);

  const showOverlay = useCallback((next: ApplyPhase) => {
    setPhase(next);
    SplashScreen.hideAsync().catch(() => undefined);
  }, []);

  const reloadNow = useCallback(async () => {
    if (applying.current) return;
    if (isCaptureBusy()) {
      deferred.current = 'pending';
      setPhase(null);
      return;
    }
    applying.current = true;
    showOverlay('restart');
    await new Promise((resolve) => setTimeout(resolve, 600));
    if (isCaptureBusy()) {
      applying.current = false;
      deferred.current = 'pending';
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

  const downloadAndReload = useCallback(async () => {
    if (applying.current) return;
    if (isCaptureBusy()) {
      deferred.current = 'manual';
      return;
    }
    applying.current = true;
    showOverlay('download');
    try {
      const fetched = await Updates.fetchUpdateAsync();
      if (isCaptureBusy()) {
        applying.current = false;
        deferred.current = 'pending';
        setPhase(null);
        return;
      }
      if (!fetched.isNew) {
        applying.current = false;
        setPhase(null);
        if (pendingNow.current) await reloadNow();
        else setStatus('current');
        return;
      }
      setPhase('restart');
      await Updates.reloadAsync();
    } catch {
      applying.current = false;
      setPhase(null);
      setStatus('error');
    }
  }, [reloadNow, showOverlay]);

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
      if (checking.current || applying.current) return;
      checking.current = true;
      setStatus('checking');
      try {
        const timeout = reason === 'cold' ? COLD_START_TIMEOUT_MS : 20_000;
        const result = await settleWithin(Updates.checkForUpdateAsync(), timeout);
        if (result.status === 'timeout') {
          setStatus('idle');
          return;
        }
        lastCheckAt.current = Date.now();
        if (result.status === 'error') {
          setStatus('error');
          return;
        }
        if (!result.value.isAvailable) {
          setStatus('current');
          return;
        }
        if (isCaptureBusy()) {
          deferred.current = reason;
          setStatus('ready');
          return;
        }
        await downloadAndReload();
      } finally {
        checking.current = false;
      }
    },
    [downloadAndReload],
  );

  const applyPending = useCallback(async () => {
    const decision = shouldApplyPending({
      enabled: updatesOn(),
      dev: __DEV__,
      captureActive: isCaptureBusy(),
      updatePending: true,
    });
    if (decision === 'defer') {
      deferred.current = 'pending';
      return;
    }
    if (decision === 'reload') await reloadNow();
  }, [reloadNow]);

  useEffect(() => {
    pendingNow.current = native.isUpdatePending;
  }, [native.isUpdatePending]);

  useEffect(() => {
    const decision = shouldApplyPending({
      enabled: updatesOn(),
      dev: __DEV__,
      captureActive: isCaptureBusy(),
      updatePending: native.isUpdatePending,
    });
    if (decision === 'defer') deferred.current = 'pending';
    if (decision !== 'reload') return;
    const timer = setTimeout(() => void reloadNow(), 0);
    return () => clearTimeout(timer);
  }, [native.isUpdatePending, reloadNow]);

  useEffect(() => {
    const start = setTimeout(() => void check('cold'), 0);
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') void check('foreground');
    });
    const stop = subscribeCaptureBusy((active) => {
      if (active) return;
      const waiting = deferred.current;
      if (!waiting) return;
      deferred.current = null;
      if (waiting === 'pending') void applyPending();
      else void check(waiting);
    });
    return () => {
      clearTimeout(start);
      sub.remove();
      stop();
    };
  }, [applyPending, check]);

  const value = useMemo<UpdateValue>(
    () => ({
      status,
      version: Constants.expoConfig?.version ?? '1.0.0',
      updateId: Updates.updateId ?? 'embedded',
      channel: Updates.channel,
      runtimeVersion: Updates.runtimeVersion,
      promptVisible,
      check: (force) => check(force ? 'manual' : 'foreground'),
      restart: async () => {
        if (!updatesOn() || __DEV__) return;
        await reloadNow();
      },
      dismiss: () => setPromptVisible(false),
    }),
    [check, promptVisible, reloadNow, status],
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
