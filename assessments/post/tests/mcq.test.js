import test from 'node:test';
import assert from 'node:assert/strict';
import {gradeAnswers, answerKey} from '../lib/mcq.js';
const env = {MCQ_ANSWER_KEY: JSON.stringify({pre: 'ABCDABCDAB', post: 'DCBADCBADC'})};
test('grades each question against the key for that assessment', () => {
  const g = gradeAnswers('pre', 'ABCDABCDAA'.split(''), env);
  assert.equal(g.correct, 9); assert.equal(g.total, 10);
  assert.deepEqual(g.results.map(Number), [1,1,1,1,1,1,1,1,1,0]);
  assert.equal(gradeAnswers('post', 'DCBADCBADC'.split(''), env).correct, 10);
});
test('returns null when the key is missing or malformed', () => {
  assert.equal(gradeAnswers('pre', 'ABCDABCDAB'.split(''), {}), null);
  assert.equal(answerKey('pre', {MCQ_ANSWER_KEY: 'nope'}), null);
  assert.equal(gradeAnswers('pre', ['A'], env), null);
});
