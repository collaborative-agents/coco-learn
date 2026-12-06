import { createTutoringAccessRefresher, tutoringAccessFromPolicy } from './tutoring-access';
import type { StudyState } from '../../shared/study';

function setup(initiallyAllowed = false) {
  let allowed = initiallyAllowed;
  const deps = {
    canRefresh: () => true,
    isAllowed: () => allowed,
    fetchPolicy: jest.fn(async () => true),
    applyPolicy: (policy: boolean) => {
      allowed = policy;
    },
    activate: jest.fn(async (_policy: boolean) => {}),
    deactivate: jest.fn(async () => {}),
    setAllowed: (value: boolean) => {
      allowed = value;
    },
    isAuthorizationError: (error: unknown) => error === 'unauthorized',
    unavailable: jest.fn(),
    settled: jest.fn(),
  };
  return { deps, refresh: createTutoringAccessRefresher(deps) };
}

it.each([false, true])(
  'preserves access=%s on a network failure and retries',
  async (allowed) => {
    const { deps, refresh } = setup(allowed);
    deps.fetchPolicy.mockRejectedValueOnce(new Error('network timeout'));
    await refresh();
    expect(deps.isAllowed()).toBe(allowed);
    expect(deps.deactivate).not.toHaveBeenCalled();
    expect(deps.activate).not.toHaveBeenCalled();
    await refresh();
    expect(deps.isAllowed()).toBe(true);
    expect(deps.fetchPolicy).toHaveBeenCalledTimes(2);
    expect(deps.activate).toHaveBeenCalledTimes(allowed ? 0 : 1);
  },
);

it('stops tutoring for an explicit policy denial and resumes after approval', async () => {
  const { deps, refresh } = setup(true);
  deps.fetchPolicy.mockResolvedValueOnce(false);
  await refresh();
  expect(deps.isAllowed()).toBe(false);
  expect(deps.deactivate).toHaveBeenCalledTimes(1);
  await refresh();
  expect(deps.activate).toHaveBeenCalledTimes(1);
});

it('revokes access when the server rejects authentication', async () => {
  const { deps, refresh } = setup(true);
  deps.fetchPolicy.mockRejectedValueOnce('unauthorized');
  await refresh();
  expect(deps.isAllowed()).toBe(false);
  expect(deps.deactivate).toHaveBeenCalledTimes(1);
});

it('continues polling after cleanup fails', async () => {
  const { deps, refresh } = setup(true);
  deps.fetchPolicy.mockResolvedValueOnce(false);
  deps.deactivate.mockRejectedValueOnce(new Error('cleanup failed'));
  await refresh();
  await refresh();
  expect(deps.fetchPolicy).toHaveBeenCalledTimes(2);
  expect(deps.isAllowed()).toBe(true);
  expect(deps.activate).toHaveBeenCalledTimes(1);
});

it('retries credential activation instead of enabling incomplete services', async () => {
  const { deps, refresh } = setup();
  deps.activate.mockRejectedValueOnce(new Error('credential request failed'));
  await refresh();
  expect(deps.isAllowed()).toBe(false);
  await refresh();
  expect(deps.activate).toHaveBeenCalledTimes(2);
  expect(deps.isAllowed()).toBe(true);
});

it('does not overlap access checks', async () => {
  const { deps, refresh } = setup(true);
  let resolve!: (policy: boolean) => void;
  deps.fetchPolicy.mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    }),
  );
  const pending = refresh();
  await refresh();
  expect(deps.fetchPolicy).toHaveBeenCalledTimes(1);
  resolve(true);
  await pending;
  await refresh();
  expect(deps.fetchPolicy).toHaveBeenCalledTimes(2);
});

it('keeps AI available before and after assessments', async () => {
  const { deps } = setup();
  const policy = {
    tutoring_allowed: true,
    pre_assessments_complete: false,
    post_assessment_complete: false,
    role: 'participant',
  } as StudyState;
  const refresh = createTutoringAccessRefresher({
    ...deps,
    fetchPolicy: async () => policy,
    applyPolicy: (value: StudyState) => deps.setAllowed(tutoringAccessFromPolicy(value).tutoring_allowed),
    activate: jest.fn(async (_value: StudyState) => {}),
  });
  await refresh();
  expect(deps.isAllowed()).toBe(true);
  policy.pre_assessments_complete = true;
  policy.post_assessment_complete = true;
  await refresh();
  expect(deps.isAllowed()).toBe(true);
  expect(deps.deactivate).not.toHaveBeenCalled();
});


it.each([undefined, true, false])(
  'keeps manual help available when proactive policy is %s',
  (proactiveAllowed) => {
    const access = tutoringAccessFromPolicy({
      tutoring_allowed: true,
      proactive_allowed: proactiveAllowed,
    } as StudyState);
    expect(access.tutoring_allowed).toBe(true);
    expect(access.proactive_allowed).toBe(proactiveAllowed !== false);
  },
);

it('applies and awaits proactive policy changes while tutoring stays allowed', async () => {
  let proactiveAllowed = true;
  const deps = {
    ...setup(true).deps,
    fetchPolicy: jest.fn(async () => ({ tutoring_allowed: true, proactive_allowed: false })),
    applyPolicy: jest.fn(async (policy: { proactive_allowed: boolean }) => {
      await Promise.resolve();
      proactiveAllowed = policy.proactive_allowed;
    }),
    activate: jest.fn(async () => {}),
    settled: jest.fn(() => expect(proactiveAllowed).toBe(false)),
  };
  const refresh = createTutoringAccessRefresher(deps);
  await refresh();
  expect(deps.applyPolicy).toHaveBeenCalledTimes(1);
  expect(deps.activate).not.toHaveBeenCalled();
  expect(deps.deactivate).not.toHaveBeenCalled();
  expect(deps.settled).toHaveBeenCalledTimes(1);
});
