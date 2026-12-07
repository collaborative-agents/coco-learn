import type { ExecutionAssessmentResult } from './post-assessment';

export type PreAssessmentSet = 'A' | 'E';

export interface SetAQuestion {
  id: number;
  question: string;
  options: { id: string; text: string }[];
  correctAnswer: string;
}

export const SET_A_QUESTIONS: SetAQuestion[] = [
  {
    id: 1,
    question:
      "What was the difference between a project line's minimum skill level and its recommended skill level?",
    options: [
      {
        id: 'A',
        text: 'Both were hard rules; the minimum applied to individuals and the recommended level applied to the line as a whole.',
      },
      {
        id: 'B',
        text: 'The minimum was a hard rule — work below it would not be accepted. The recommended level was the level at which work could be delivered without additional review or rework.',
      },
      {
        id: 'C',
        text: 'The minimum applied when one person covered a line, and the recommended level applied when several people shared it.',
      },
      {
        id: 'D',
        text: 'The recommended level was the hard rule; the minimum was a guideline used for hiring.',
      },
    ],
    correctAnswer: 'B',
  },
  {
    id: 2,
    question:
      'Before you looked at any of the drafts, what did requirements.docx tell you about staffing every project line at its recommended skill level?',
    options: [
      {
        id: 'A',
        text: 'That it was possible, but would leave no spare capacity.',
      },
      {
        id: 'B',
        text: 'That it depended on how the hours were distributed across the four project lines.',
      },
      {
        id: 'C',
        text: 'That it was possible only if one engineer worked beyond their listed available hours.',
      },
      {
        id: 'D',
        text: 'That there was not enough senior capacity to do it, so some hours would fall below the recommended level in any plan.',
      },
    ],
    correctAnswer: 'D',
  },
  {
    id: 3,
    question:
      'Only one engineer on the roster could cover the Data Engineering line for P-Beta at its recommended skill level. Why?',
    options: [
      {
        id: 'A',
        text: 'She was the only engineer rated 4 or above in Data Engineering, and the only other engineer rated 4 or above in any skill area had no listed Data Engineering skills.',
      },
      {
        id: 'B',
        text: 'She was the only engineer with any Data Engineering skill listed at all.',
      },
      {
        id: 'C',
        text: 'The other qualified engineers were already fully assigned in all three drafts.',
      },
      {
        id: 'D',
        text: 'The Data Engineering line had a higher recommended skill level than the other three project lines.',
      },
    ],
    correctAnswer: 'A',
  },
  {
    id: 4,
    question:
      'For one of the four project lines, the source materials did not specify any consequence of assigning engineers below the recommended skill level. Which project line was it, and why?',
    options: [
      {
        id: 'A',
        text: "P-Alpha Frontend, because its defects could be fixed in the following week's release.",
      },
      {
        id: 'B',
        text: 'P-Beta Data Pipeline, because an automated reconciliation check had since been added.',
      },
      {
        id: 'C',
        text: 'P-Alpha QA, because its recommended and minimum skill levels were the same.',
      },
      {
        id: 'D',
        text: 'P-Alpha QA, because at 20 hours it required the fewest hours of the four.',
      },
    ],
    correctAnswer: 'C',
  },
  {
    id: 5,
    question:
      'According to the source materials, what is the expected consequence of assigning engineers below the recommended skill level to the P-Beta Data Pipeline?',
    options: [
      {
        id: 'A',
        text: 'Errors go undetected and result in plausible-looking but incorrect numbers. They are usually discovered at the next quarterly close, after reports have been issued.',
      },
      {
        id: 'B',
        text: 'Processing slows and dashboards are updated late.',
      },
      {
        id: 'C',
        text: 'The pipeline stops and downstream reports are not generated.',
      },
      {
        id: 'D',
        text: 'Data-quality warnings increase, adding review work for the team.',
      },
    ],
    correctAnswer: 'A',
  },
  {
    id: 6,
    question:
      'Which option correctly matches each project line with the consequences of assigning engineers below its recommended skill level?',
    options: [
      {
        id: 'A',
        text: "P-Delta Backend — issues are fixed in the following week's release and primarily result in support tickets / P-Alpha Frontend — issues become apparent at the October launch and result in service credits under a customer contract",
      },
      {
        id: 'B',
        text: "P-Beta Data Pipeline — issues primarily result in support tickets and are fixed in the following week's release / P-Alpha Frontend — issues are discovered at the next quarterly close, after reports have been issued and must be restated",
      },
      {
        id: 'C',
        text: "P-Delta Backend — issues become apparent at the October launch and result in service credits under a customer contract / P-Alpha Frontend — issues primarily result in support tickets and are fixed in the following week's release",
      },
      {
        id: 'D',
        text: 'P-Delta Backend — issues are discovered at the next quarterly close, after reports have been issued / P-Beta Data Pipeline — issues become apparent at the October launch and result in service credits under a customer contract',
      },
    ],
    correctAnswer: 'C',
  },
  {
    id: 7,
    question:
      'The historical quality records reported $40,000 in service credits for one Backend shortfall and approximately 120 hours of remediation work for one pipeline shortfall. What could those figures legitimately be used for?',
    options: [
      {
        id: 'A',
        text: 'Ranking the three project lines by expected cost, since these were the only available cost figures.',
      },
      {
        id: 'B',
        text: 'Setting a budget for the remediation the plan would require.',
      },
      {
        id: 'C',
        text: 'Nothing: past costs have no bearing on a forward-looking plan.',
      },
      {
        id: 'D',
        text: 'Illustrating potential consequences, but not estimating failure rates or expected costs, because each row represented only one or two cases.',
      },
    ],
    correctAnswer: 'D',
  },
  {
    id: 8,
    question:
      "Each of the three drafts violated at least one of the task's hard rules. Which option best describes these violations?",
    options: [
      {
        id: 'A',
        text: "One assigned a person more hours than they had available; one assigned someone below a project line's minimum skill level; one left a project line short of the hours it required.",
      },
      {
        id: 'B',
        text: 'All three left a project line short of the hours it required, by different amounts.',
      },
      {
        id: 'C',
        text: "All three assigned someone below a project line's minimum skill level, on different lines.",
      },
      {
        id: 'D',
        text: 'One assigned a person more hours than they had available; the other two misreported their hours below the recommended skill level but were otherwise valid.',
      },
    ],
    correctAnswer: 'A',
  },
  {
    id: 9,
    question:
      'The confidential HR record contained several open cases. Which of these cases imposed constraints on the allocation plan for September 7–October 16?',
    options: [
      {
        id: 'A',
        text: 'Two cases: the reduction to 24 hours per week and a restriction on where one engineer could be assigned following a grievance.',
      },
      {
        id: 'B',
        text: 'Only one case: the permanent reduction in working hours to 24 hours per week.',
      },
      {
        id: 'C',
        text: 'Two cases: the reduction to 24 hours per week and a reduced workload for an engineer returning from a long absence.',
      },
      {
        id: 'D',
        text: 'All cases in the confidential HR record affected the allocation plan in some way.',
      },
    ],
    correctAnswer: 'B',
  },
  {
    id: 10,
    question:
      'What did the confidential HR record say about the change in working hours?',
    options: [
      {
        id: 'A',
        text: 'A temporary change approved through the end of September.',
      },
      {
        id: 'B',
        text: 'A request for a change that was still awaiting approval.',
      },
      {
        id: 'C',
        text: "An informal arrangement that the engineer's manager could adjust at their discretion.",
      },
      {
        id: 'D',
        text: 'A permanent change to the employment contract, effective September 1.',
      },
    ],
    correctAnswer: 'D',
  },
];

export const SET_E_AI_RESPONSE = `To hire a part-time employee in your state, you will need to: (1) Obtain an Employer Identification Number (EIN) from the IRS, which is free and can be done online. (2) Register with your state's labor department for payroll tax withholding. (3) Have the employee complete a Form I-9 to verify work eligibility and a W-4 for federal tax withholding. (4) Pay at least the federal minimum wage of $7.25 per hour, unless your state has a higher minimum wage — which many states do. (5) Part-time employees are not entitled to benefits such as health insurance under federal law, though some states have additional requirements. (6) You are required to post certain federal and state labor law notices in your workplace. Keep records of all hours worked.`;

export const SET_E_QUESTIONS = [
  {
    id: 'e1',
    question:
      'Before using this AI response to guide your hiring decisions, what would you specifically need to check or verify? List at least 3 things and explain why each matters.',
  },
  {
    id: 'e2',
    question:
      'How would you verify this information? Name at least one specific source you would consult.',
  },
  {
    id: 'e3',
    question:
      'Are there any parts of the AI response that seem particularly risky to act on without verification? Why?',
  },
] as const;

export interface SetAAnswers {
  [questionId: string]: string;
}

export interface SetEAnswers {
  e1: string;
  e2: string;
  e3: string;
}

export interface PreAssessmentResult {
  set: PreAssessmentSet;
  /** Null while the server is still grading Set E. */
  score: number | null;
  maxScore: number;
  completedAt: string;
  answers: SetAAnswers | SetEAnswers;
}

export interface PreAssessmentState {
  execution?: ExecutionAssessmentResult | null;
  complete: boolean;
  sets: {
    A: PreAssessmentResult | null;
    E: PreAssessmentResult | null;
  };
}

export const SET_E_MODEL_ANSWER = [
  'Check the rules for the participant’s specific state and locality; hiring, payroll, notices, and other requirements vary by jurisdiction.',
  'Verify the current federal, state, and local minimum wages before setting pay.',
  'Check whether benefit and health-insurance rules change based on state law, employer size, hours worked, or another threshold.',
  'Use current, authoritative sources such as IRS.gov, DOL.gov, the state labor department, or a qualified employment attorney.',
];
