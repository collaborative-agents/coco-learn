import type { ObserverReport } from '../../shared/observer-report';

export interface InterventionEvent {
  status?: string;
  type?: string;
  observer_report?: ObserverReport;
}

const ACTIONABLE_STATUSES = new Set([
  'stuck', 'mistake', 'inefficient', 'ai_struggle', 'discernment_opportunity',
]);

export function isActionableObservation(event: InterventionEvent): boolean {
  return Boolean(event.status && ACTIONABLE_STATUSES.has(event.status));
}

/** Sensing applies evidence and cooldown checks; progress can contain support. */
export function shouldOfferInstantSuggestion(
  scenario: string,
  event: InterventionEvent,
): boolean {
  if (scenario !== 'ai_upskilling') return isActionableObservation(event);
  const report = event.observer_report;
  const evidence = report?.evidence;
  return event.type === 'opportunity' && report?.need_support === 'yes' &&
    Array.isArray(report.candidate_tasks) &&
    report.candidate_tasks.some(task => typeof task === 'string' && task.trim()) &&
    (typeof evidence === 'string' ? Boolean(evidence.trim()) :
      Array.isArray(evidence) && evidence.some(item => typeof item === 'string' && item.trim()));
}

export function shouldSurfaceObservation(event: InterventionEvent, scenario?: string): boolean {
  // AI Upskilling shows the writer's useful advice, never a generic help button.
  if (scenario === 'ai_upskilling') return false;
  return event.status !== 'progress';
}
