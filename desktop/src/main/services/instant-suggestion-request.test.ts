import { buildInstantSuggestionRequest } from './instant-suggestion-request';

it('passes every observer field and visual reference through JSON to the writer', () => {
  const report = {
    observation: 'The preview still shows v10.', user_intent: 'Review the latest update',
    need_support: 'yes' as const, rationale: 'The AI export is v13.', status: 'progress',
    issue: 'Preview uses an older bundle', dimensions: ['judgment'],
    candidate_tasks: ['Compare the uploaded bundle against the export'],
    evidence: ['10:20 Canva shows v10.'], urgency: 'can_wait' as const,
    horizon: 'both' as const, kind: 'moment' as const,
    checklist: { judgment: 'Version mismatch' },
    notes: { add: [{ kind: 'todo', text: 'Verify preview' }], resolve: [] },
    additional_field: { retained: true },
  };
  const request = JSON.parse(JSON.stringify(buildInstantSuggestionRequest({
    observation: JSON.stringify(report), observer_report: report,
    image_paths: ['current.png'], scenario: 'ai_upskilling',
  }, 'everyday_support')));
  expect(request.observer_report).toEqual(report);
  expect(request.image_paths).toEqual(['current.png']);
  expect(request.scenario).toBe('ai_upskilling');
  expect(request).not.toHaveProperty('ai_tools');
  expect(request).not.toHaveProperty('approved_opportunity');
});

it('preserves the raw observation instead of sending an empty parsed report', () => {
  const observation = 'Useful facts in malformed observer JSON: {"observation": "old preview"';
  const request = JSON.parse(JSON.stringify(buildInstantSuggestionRequest({
    observation, observer_report: {}, image_paths: ['current.png'],
  }, 'ai_upskilling')));
  expect(request.observation).toBe(observation);
  expect(request).not.toHaveProperty('observer_report');
});
