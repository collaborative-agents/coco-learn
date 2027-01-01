export interface InterventionEvent {
  status?: string;
  type?: string;
  intervention_source?: string;
}

const ACTIONABLE_STATUSES = new Set([
  'stuck',
  'mistake',
  'inefficient',
  'ai_struggle',
  'discernment_opportunity',
]);

export function isActionableObservation(event: InterventionEvent): boolean {
  return Boolean(event.status && ACTIONABLE_STATUSES.has(event.status));
}

export function isJudgeApprovedIntervention(event: InterventionEvent): boolean {
  if (event.intervention_source === 'judge') return true;
  // Compatibility with a sensing process started just before this desktop
  // update: these two event types are emitted only by ProgressDetector._fire.
  return event.type === 'struggle' || event.type === 'discernment_opportunity';
}

/**
 * AI Upskilling surfaces Judge-approved opportunities during productive work
 * as well as friction, whether or not a Coco chat session exists.
 */
export function shouldOfferInstantSuggestion(
  scenario: string,
  _sessionActive: boolean,
  event: InterventionEvent,
): boolean {
  if (scenario === 'ai_upskilling') return isJudgeApprovedIntervention(event);
  return isActionableObservation(event);
}

/** Progress remains in activity history without interrupting the user. */
export function shouldSurfaceObservation(event: InterventionEvent, scenario?: string): boolean {
  // Raw classifications are context for the Judge, not another help popup.
  if (scenario === 'ai_upskilling') return false;
  return event.status !== 'progress';
}
