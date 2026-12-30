import type { SuggestionObservation } from '../proactive-types';

/** Preserve the Observer's report through the desktop HTTP handoff. */
export function buildInstantSuggestionRequest(event: SuggestionObservation, scenario: string) {
  return {
    observation: event.observation ?? '',
    image_paths: event.image_paths?.length ? event.image_paths : null,
    task_label: event.task_label ?? null,
    scenario: event.scenario || scenario,
    observer_report: event.observer_report && Object.keys(event.observer_report).length
      ? event.observer_report : undefined,
  };
}
