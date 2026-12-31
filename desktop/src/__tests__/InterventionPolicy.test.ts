import { shouldOfferInstantSuggestion, shouldSurfaceObservation } from '../main/services/intervention-policy';

const opportunity = {
  type: 'opportunity', status: 'progress',
  observer_report: {
    need_support: 'yes' as const,
    candidate_tasks: ['Compare the uploaded bundle against the export'],
    evidence: ['10:20 Canva shows v10 after Codex exported v13.'],
  },
};

it('routes an observer opportunity during productive work without a Judge or session', () => {
  expect(shouldOfferInstantSuggestion('ai_upskilling', opportunity)).toBe(true);
});

it.each(['progress', 'stuck', 'inefficient', 'observing', 'task_suggested'])(
  'does not turn raw %s status into a generic help button', status => {
    const event = { type: 'snapshot', status };
    expect(shouldOfferInstantSuggestion('ai_upskilling', event)).toBe(false);
    expect(shouldSurfaceObservation(event, 'ai_upskilling')).toBe(false);
  },
);

it.each([
  { need_support: 'no' as const },
  { candidate_tasks: [] },
  { evidence: [] },
])('rejects declined or incomplete opportunities: %s', patch => {
  expect(shouldOfferInstantSuggestion('ai_upskilling', {
    ...opportunity, observer_report: { ...opportunity.observer_report, ...patch },
  })).toBe(false);
});

it('preserves other scenarios', () => {
  expect(shouldOfferInstantSuggestion('everyday_support', { status: 'inefficient' })).toBe(true);
  expect(shouldOfferInstantSuggestion('everyday_support', { status: 'progress' })).toBe(false);
});
