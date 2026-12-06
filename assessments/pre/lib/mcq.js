// Server-side MCQ grading. The answer key lives only in the MCQ_ANSWER_KEY env var
// (JSON like {"pre":"ABCDABCDAB","post":"DCBADCBADC"}) so it is never shipped to the browser or the repo.
export function answerKey(assessment, env = process.env) {
  try {
    const key = JSON.parse(env.MCQ_ANSWER_KEY || '{}')[assessment];
    return typeof key === 'string' && /^[A-D]{10}$/.test(key) ? key : null;
  } catch { return null; }
}
export function gradeAnswers(assessment, answers, env = process.env) {
  const key = answerKey(assessment, env);
  if (!key || !Array.isArray(answers) || answers.length !== key.length) return null;
  const results = answers.map((a, i) => a === key[i]);
  return {correct: results.filter(Boolean).length, total: key.length, results};
}
