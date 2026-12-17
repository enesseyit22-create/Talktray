import {
  AudioModule,
  AudioQuality,
  IOSOutputFormat,
  RecordingPresets,
  setAudioModeAsync,
  setIsAudioActiveAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { router } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { IOS_SPEECH_BIT_RATE, IOS_SPEECH_SAMPLE_RATE, speechRecordingCore } from '@/capture/speech-recording';
import { setCaptureBusy } from '@/capture/activity';
import { useApp } from '@/data/AppProvider';
import { useI18n } from '@/i18n';
import { errorText, RecordingKeptError, SilentTakeError } from '@/lib/errors';
import { loadFreeLimits, type FreeLimits } from '@/lib/free-limits';
import { PRO_MAX_SECONDS_PER_RECORDING, RECORDINGS_BEFORE_PAYWALL, shouldPresentPaywall } from '../../shared/parse/quota';

type PendingTake = {
  uri: string;
  durationMs: number;
  recordingId: string | null;
};

type CaptureValue = {
  isRecording: boolean;
  durationMillis: number;
  /** Longest allowed take in seconds for this account, or null for no limit. */
  maxSeconds: number | null;
  busy: boolean;
  error: string | null;
  /** True while recording when the microphone has heard nothing for a few seconds. */
  quiet: boolean;
  /** A take that failed after stop. Retry sends the same file again. */
  pending: PendingTake | null;
  /**
   * True when the take keeps going without a finger on the button: it was slid up to lock,
   * or started hands-free (a shortcut, a screen reader). A tap on the button then sends it.
   */
  locked: boolean;
  /** True for a moment after a tap that was too short to start a take, to show "hold to record". */
  holdHint: boolean;
  /** Starts a hands-free take that keeps going until stopAndSubmit. */
  start: () => Promise<void>;
  /** Starts a take that lasts while the button is held. */
  startHold: () => Promise<void>;
  /** Turns a held take into a hands-free one (slide up to lock). */
  lock: () => void;
  /** Throws a take away without sending it, after a tap too short to be a hold. */
  cancelTap: () => Promise<void>;
  stopAndSubmit: () => Promise<void>;
  retryPending: () => Promise<void>;
  toggle: () => Promise<void>;
};

/**
 * iOS records at 44.1 kHz mono AAC, 96 kbps. AVAudioRecorder can accept a 16 kHz
 * AAC request and still write near-silent audio on some iPhones. Android stays
 * at 16 kHz / 64 kbps from speechRecordingCore.
 */
const SPEECH_OPTIONS = {
  ...speechRecordingCore(),
  isMeteringEnabled: true,
  ios: {
    outputFormat: IOSOutputFormat.MPEG4AAC,
    audioQuality: AudioQuality.HIGH,
    sampleRate: IOS_SPEECH_SAMPLE_RATE,
    bitRate: IOS_SPEECH_BIT_RATE,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
};

const CaptureContext = createContext<CaptureValue | null>(null);

/** Stops a recorder left prepared or running by an earlier take. A no-op when it is idle. */
async function discardStaleTake(recorder: { getStatus: () => { canRecord: boolean; isRecording: boolean }; stop: () => Promise<void> }) {
  let stale = false;
  try {
    const status = recorder.getStatus();
    stale = status.canRecord || status.isRecording;
  } catch {
    stale = true;
  }
  if (stale) await recorder.stop().catch(() => undefined);
}

/** How long the "hold to record" hint stays up after a plain tap. */
const HOLD_HINT_MS = 2500;

/** Taps shorter than this are treated as accidental and never sent or counted. */
const MIN_RECORDING_MS = 1000;

/**
 * Loudest level (dBFS) a take must reach to count as heard. Speech near the phone is
 * about -35 to -10. A take that never rises above this is silence or a dead microphone:
 * it is not sent, so it never costs a recording or comes back as a made-up transcript.
 */
const SILENT_PEAK_DB = -58;
/** Metering samples needed before a take can be judged silent (about 1.5 s at 200 ms). */
const SILENT_MIN_SAMPLES = 8;
/** How long a capture note stays on screen before it clears itself. */
export const ERROR_VISIBLE_MS = 4500;

/**
 * Hands the microphone back to the system after a take. Switching the mode to playback
 * releases the input, so the orange microphone indicator goes off.
 *
 * The session is left active on purpose, the same way the long-text screen does it.
 * Deactivating it here (setIsAudioActiveAsync(false)) made every home-screen take start
 * from a cold session on iPhone: the input took up to a second to come back, short takes
 * were recorded mostly silent, and Whisper sent back STT_SILENT. The long-text screen,
 * which never deactivates, did not have the problem.
 */
async function releaseMicrophone() {
  await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false }).catch(() => undefined);
}

export function CaptureProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const { usage, recordings, processThought } = useApp();
  const recorder = useAudioRecorder(SPEECH_OPTIONS);
  const state = useAudioRecorderState(recorder, 200);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setCaptureBusy(state.isRecording || busy);
  }, [busy, state.isRecording]);
  useEffect(() => () => setCaptureBusy(false), []);
  const [error, setError] = useState<string | null>(null);
  // Notes like "Ses alınamadı" are a nudge, not a state: they fade out by themselves.
  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => setError(null), ERROR_VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [error]);
  const [pending, setPending] = useState<PendingTake | null>(null);
  const [limits, setLimits] = useState<FreeLimits | null>(null);
  const session = useRef<'idle' | 'starting' | 'live' | 'stopping'>('idle');
  const stopAfterStart = useRef(false);
  const discardAfterStart = useRef(false);
  const [locked, setLocked] = useState(false);
  const [holdHint, setHoldHint] = useState(false);
  const holdHintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (holdHintTimer.current) clearTimeout(holdHintTimer.current);
  }, []);
  const capping = useRef(false);
  const peakDb = useRef<number | null>(null);
  const meterSamples = useRef(0);
  const [quiet, setQuiet] = useState(false);

  useEffect(() => {
    if (!state.isRecording) return;
    const level = state.metering;
    if (typeof level !== 'number' || !Number.isFinite(level)) return;
    meterSamples.current += 1;
    peakDb.current = peakDb.current == null ? level : Math.max(peakDb.current, level);
    const heardNothing = meterSamples.current >= SILENT_MIN_SAMPLES * 2 && peakDb.current < SILENT_PEAK_DB;
    setQuiet((previous) => (previous === heardNothing ? previous : heardNothing));
  }, [state.isRecording, state.metering]);

  const completedEver = recordings.filter((recording) => recording.status !== 'failed').length;
  const maxSeconds = usage.isPro
    ? PRO_MAX_SECONDS_PER_RECORDING
    : completedEver < RECORDINGS_BEFORE_PAYWALL
      ? null
      : limits?.free_max_seconds_per_recording ?? null;

  useEffect(() => {
    if (usage.isPro) return;
    let active = true;
    void loadFreeLimits().then((next) => {
      if (active) setLimits(next);
    });
    return () => {
      active = false;
    };
  }, [usage.isPro]);

  const finish = useCallback(
    async (durationMs: number, recordingId: string | null = null) => {
      const uri = recorder.uri;
      try {
        const result = await processThought({ audioUri: uri, durationMs, recordingId });
        setPending(null);
        if (result === 'commands') return;
        const seen = recordings.filter((recording) => recording.status !== 'failed').length;
        if (result === 'quota') {
          if (shouldPresentPaywall(seen, usage.isPro)) router.push('/paywall');
          else setError(t(usage.isPro ? 'errors.quotaPro' : 'errors.quota'));
          return;
        }
        router.push('/review');
      } catch (caught) {
        if (caught instanceof SilentTakeError) {
          setPending(null);
          setError(caught.message);
          return;
        }
        const keptId = caught instanceof RecordingKeptError ? caught.recordingId : recordingId;
        if (uri) setPending({ uri, durationMs, recordingId: keptId });
        setError(t('record.failedKept'));
      }
    },
    [processThought, recorder, recordings, t, usage.isPro],
  );

  const stopAndSubmit = useCallback(async () => {
    if (session.current === 'starting') {
      stopAfterStart.current = true;
      return;
    }
    if (session.current !== 'live') return;
    session.current = 'stopping';
    setLocked(false);
    setBusy(true);
    setError(null);
    const durationMs = state.durationMillis;
    const silent =
      meterSamples.current >= SILENT_MIN_SAMPLES && peakDb.current != null && peakDb.current < SILENT_PEAK_DB;
    setQuiet(false);
    try {
      await recorder.stop();
      await releaseMicrophone();
      if (durationMs < MIN_RECORDING_MS) {
        setError(t('record.tooShort'));
        return;
      }
      if (silent) {
        setError(t('record.silent'));
        return;
      }
      await finish(durationMs);
    } catch (caught) {
      setError(errorText(caught, t('errors.generic')));
    } finally {
      session.current = 'idle';
      setBusy(false);
    }
  }, [finish, recorder, state.durationMillis, t]);

  const begin = useCallback(async (hold: boolean) => {
    if (session.current !== 'idle' || busy) return;
    stopAfterStart.current = false;
    discardAfterStart.current = false;
    session.current = 'starting';
    setLocked(!hold);
    setHoldHint(false);
    setError(null);
    try {
      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (!permission.granted) {
        session.current = 'idle';
        setLocked(false);
        setError(t('record.permission'));
        return;
      }
      await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: true });
      // Make sure the session is on before preparing (another app or a call may have
      // deactivated it), or iOS can hand the recorder a deactivated input.
      await setIsAudioActiveAsync(true).catch(() => undefined);
      if (session.current !== 'starting') {
        setLocked(false);
        await releaseMicrophone();
        return;
      }
      // A take that was prepared but never stopped (a very short hold, an error mid-start) leaves
      // Android's recorder "already prepared", and the next prepare is rejected. Clear it first.
      await discardStaleTake(recorder);
      // Passing the preset makes a fresh file for every take instead of reusing the last one.
      try {
        await recorder.prepareToRecordAsync(SPEECH_OPTIONS);
      } catch {
        await recorder.stop().catch(() => undefined);
        try {
          await recorder.prepareToRecordAsync(SPEECH_OPTIONS);
        } catch {
          // Some devices reject 16 kHz, or the recorder was left prepared. The high preset still records.
          await recorder.prepareToRecordAsync(RecordingPresets.HIGH_QUALITY);
        }
      }
      if (discardAfterStart.current || stopAfterStart.current || session.current !== 'starting') {
        session.current = 'idle';
        setLocked(false);
        await recorder.stop().catch(() => undefined);
        await releaseMicrophone();
        return;
      }
      peakDb.current = null;
      meterSamples.current = 0;
      setQuiet(false);
      recorder.record();
      session.current = 'live';
      setPending(null);
      if (stopAfterStart.current) await stopAndSubmit();
    } catch (caught) {
      session.current = 'idle';
      setLocked(false);
      await recorder.stop().catch(() => undefined);
      await releaseMicrophone();
      setError(errorText(caught, t('errors.generic')));
    }
  }, [busy, recorder, stopAndSubmit, t]);

  const start = useCallback(() => begin(false), [begin]);
  const startHold = useCallback(() => begin(true), [begin]);

  const lock = useCallback(() => {
    if (session.current === 'starting' || session.current === 'live') setLocked(true);
  }, []);

  const cancelTap = useCallback(async () => {
    setHoldHint(true);
    if (holdHintTimer.current) clearTimeout(holdHintTimer.current);
    holdHintTimer.current = setTimeout(() => setHoldHint(false), HOLD_HINT_MS);
    if (session.current === 'starting') {
      discardAfterStart.current = true;
      return;
    }
    if (session.current !== 'live') return;
    session.current = 'stopping';
    setLocked(false);
    setQuiet(false);
    try {
      await recorder.stop();
    } catch {
      // The take is thrown away either way.
    }
    await releaseMicrophone();
    session.current = 'idle';
  }, [recorder]);

  const retryPending = useCallback(async () => {
    if (!pending || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await processThought({
        audioUri: pending.uri,
        durationMs: pending.durationMs,
        recordingId: pending.recordingId,
      });
      setPending(null);
      if (result === 'commands') return;
      const seen = recordings.filter((recording) => recording.status !== 'failed').length;
      if (result === 'quota') {
        if (shouldPresentPaywall(seen, usage.isPro)) router.push('/paywall');
        else setError(t(usage.isPro ? 'errors.quotaPro' : 'errors.quota'));
        return;
      }
      router.push('/review');
    } catch (caught) {
      if (caught instanceof SilentTakeError) {
        setPending(null);
        setError(caught.message);
        return;
      }
      const keptId = caught instanceof RecordingKeptError ? caught.recordingId : pending.recordingId;
      setPending({ ...pending, recordingId: keptId });
      setError(t('record.failedKept'));
    } finally {
      setBusy(false);
    }
  }, [busy, pending, processThought, recordings, t, usage.isPro]);

  const toggle = useCallback(async () => {
    if (session.current === 'live' || state.isRecording) await stopAndSubmit();
    else await start();
  }, [start, state.isRecording, stopAndSubmit]);

  useEffect(() => {
    if (session.current !== 'live' || maxSeconds == null || capping.current) return;
    if (state.durationMillis < maxSeconds * 1000) return;
    capping.current = true;
    const timer = setTimeout(() => {
      void stopAndSubmit().finally(() => {
        capping.current = false;
      });
    }, 0);
    return () => clearTimeout(timer);
  }, [maxSeconds, state.durationMillis, stopAndSubmit]);

  const value = useMemo<CaptureValue>(
    () => ({
      isRecording: state.isRecording,
      durationMillis: state.durationMillis,
      maxSeconds,
      busy,
      error,
      quiet,
      pending,
      locked,
      holdHint,
      start,
      startHold,
      lock,
      cancelTap,
      stopAndSubmit,
      retryPending,
      toggle,
    }),
    [
      busy,
      cancelTap,
      error,
      holdHint,
      lock,
      locked,
      maxSeconds,
      pending,
      quiet,
      retryPending,
      start,
      startHold,
      state.durationMillis,
      state.isRecording,
      stopAndSubmit,
      toggle,
    ],
  );

  return <CaptureContext.Provider value={value}>{children}</CaptureContext.Provider>;
}

export function useCapture() {
  const value = useContext(CaptureContext);
  if (!value) throw new Error('useCapture must be used within CaptureProvider');
  return value;
}
