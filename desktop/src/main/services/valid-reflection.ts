import type { DailyReflection } from '../../shared/study';

export default function validReflection(raw: unknown): DailyReflection {
  if (!raw || typeof raw !== 'object')
    throw new Error('Please answer every reflection question.');
  const candidate = raw as Partial<DailyReflection>;
  const ratings = [
    candidate.q1,
    candidate.q2,
    candidate.q3,
    candidate.q4,
    candidate.q5,
  ];
  const responses = [candidate.q6, candidate.q7, candidate.q8];
  if (
    ratings.some(
      (rating) =>
        !Number.isInteger(rating) || Number(rating) < 1 || Number(rating) > 5,
    ) ||
    responses.some(
      (response) =>
        typeof response !== 'string' ||
        !response.trim() ||
        response.trim().length > 5000,
    )
  )
    throw new Error('Please answer every reflection question.');
  return {
    q1: Number(candidate.q1),
    q2: Number(candidate.q2),
    q3: Number(candidate.q3),
    q4: Number(candidate.q4),
    q5: Number(candidate.q5),
    q6: candidate.q6!.trim(),
    q7: candidate.q7!.trim(),
    q8: candidate.q8!.trim(),
  };
}
