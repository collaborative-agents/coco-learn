import {
  shouldOfferInstantSuggestion,
  shouldSurfaceObservation,
} from '../main/services/intervention-policy';

describe('AI Upskilling opportunity policy', () => {
  it.each([false, true])('offers a Judge-approved opportunity with sessionActive=%s', (active) => {
    expect(shouldOfferInstantSuggestion('ai_upskilling', active, {
      type: 'opportunity', status: 'progress', intervention_source: 'judge',
    })).toBe(true);
  });

  it.each(['progress', 'stuck', 'inefficient', 'observing', 'task_suggested'])(
    'keeps raw %s observations from bypassing the Judge or showing help buttons', (status) => {
      const event = { type: 'snapshot', status };
      expect(shouldOfferInstantSuggestion('ai_upskilling', false, event)).toBe(false);
      expect(shouldOfferInstantSuggestion('ai_upskilling', true, event)).toBe(false);
      expect(shouldSurfaceObservation(event, 'ai_upskilling')).toBe(false);
    },
  );

  it('keeps legacy Judge-approved events compatible', () => {
    expect(shouldOfferInstantSuggestion('ai_upskilling', false, {
      type: 'discernment_opportunity', status: 'discernment_opportunity',
    })).toBe(true);
  });

  it('preserves other scenarios and keeps unapproved progress quiet', () => {
    expect(shouldSurfaceObservation({ status: 'progress' }, 'everyday_support')).toBe(false);
    expect(shouldSurfaceObservation({ status: 'observing' }, 'everyday_support')).toBe(true);
    expect(shouldOfferInstantSuggestion('everyday_support', false, {
      type: 'snapshot', status: 'inefficient',
    })).toBe(true);
    expect(shouldOfferInstantSuggestion('everyday_support', true, {
      type: 'snapshot', status: 'progress',
    })).toBe(false);
  });
});
