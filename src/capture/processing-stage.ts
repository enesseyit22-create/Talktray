/** How long the first status stays up. Upload and the start of transcription fit in this window. */
export const LISTENING_STAGE_MS = 1400;

export type ProcessingSource = 'voice' | 'text';
export type ProcessingStage = 'listening' | 'arranging';

/**
 * Voice waits feel shorter when the status moves: listening, then arranging.
 * Typed text skips the listening line.
 */
export function processingStage(elapsedMs: number, source: ProcessingSource = 'voice'): ProcessingStage {
  if (source === 'text') return 'arranging';
  return elapsedMs < LISTENING_STAGE_MS ? 'listening' : 'arranging';
}
