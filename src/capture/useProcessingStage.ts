import { useEffect, useState } from 'react';

import { processingStage, type ProcessingSource, type ProcessingStage } from '@/capture/processing-stage';

/** Null while nothing is in flight. Otherwise the stage for the copy on screen. */
export function useProcessingStage(active: boolean, source: ProcessingSource = 'voice'): ProcessingStage | null {
  const [elapsed, setElapsed] = useState(0);
  const [tracked, setTracked] = useState(active);
  if (active !== tracked) {
    setTracked(active);
    setElapsed(0);
  }
  useEffect(() => {
    if (!active) return;
    const started = Date.now();
    const timer = setInterval(() => setElapsed(Date.now() - started), 250);
    return () => clearInterval(timer);
  }, [active]);
  if (!active) return null;
  return processingStage(elapsed, source);
}
