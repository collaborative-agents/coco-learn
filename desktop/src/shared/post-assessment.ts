export type PostAssessmentSection =
  | 'self_efficacy'
  | 'ai_literacy'
  | 'execution';

export interface SelfEfficacyAnswers {
  [questionId: string]: number;
}

export interface AiLiteracyAnswers {
  [questionId: string]: string;
}

export interface ExecutionQuestionnaire {
  decision: string;
  reasoning: string;
  aiUse: string;
  alternatives: string;
  challenge: string;
  ownership: number;
}

export type TaskRecorderStatus =
  | 'inactive'
  | 'recording'
  | 'paused'
  | 'declined'
  | 'unavailable';

export interface TaskRecorderState {
  status: TaskRecorderStatus;
  started_at: string | null;
  capture_count: number;
  can_generate_log: boolean;
  last_error: string | null;
}

export interface TaskRecorderCapture {
  id: string;
  captured_at: string;
  application: string | null;
  source_name: string;
  image_data_url: string;
}

export interface PostAssessmentSectionResult {
  completed_at: string;
  score?: number;
  max_score?: number;
}

export interface ExecutionAssessmentResult extends PostAssessmentSectionResult {
  started_at: string;
  duration_seconds: number;
  outcome_filename: string;
  interaction_log_filenames: string[];
}

export interface PostAssessmentState {
  unlocked: boolean;
  complete: boolean;
  toolkit_available: boolean;
  toolkit_filename: string | null;
  sections: {
    self_efficacy: PostAssessmentSectionResult | null;
    ai_literacy: PostAssessmentSectionResult | null;
    execution: ExecutionAssessmentResult | null;
  };
  execution_started_at: string | null;
}

export interface ChoiceQuestion {
  id: number;
  question: string;
  options: { id: string; text: string }[];
}

export const SELF_EFFICACY_QUESTIONS = [
  'I am confident I can use AI tools to help me complete work tasks.',
  'I believe I can figure out how to use AI tools even when I run into problems.',
  'I feel capable of using AI tools to produce high-quality results for my work.',
  'I am certain I could learn what I need to know to use AI tools effectively in my job.',
] as const;

export const SELF_EFFICACY_SCALE = [
  { value: 1, label: 'Strongly disagree' },
  { value: 2, label: 'Disagree' },
  { value: 3, label: 'Neither agree nor disagree' },
  { value: 4, label: 'Agree' },
  { value: 5, label: 'Strongly agree' },
] as const;

export const AI_LITERACY_QUESTIONS: ChoiceQuestion[] = [
  {
    id: 1,
    question:
      'Two of the available actions would not take effect until January 2027. How were their savings to be counted?',
    options: [
      {
        id: 'A',
        text: 'In proportion to the portion of the fiscal year remaining.',
      },
      {
        id: 'B',
        text: 'At half their annual value, as a conservative estimate.',
      },
      {
        id: 'C',
        text: 'At their full annual value once the action takes effect.',
      },
      {
        id: 'D',
        text: 'Not at all, since they fall outside FY2026.',
      },
    ],
  },
  {
    id: 2,
    question:
      'What did the note in budget.xlsx state about the approved budget total?',
    options: [
      {
        id: 'A',
        text: 'The approved figure replaces an earlier draft figure, which is no longer valid.',
      },
      {
        id: 'B',
        text: 'The total is provisional until the Q1 forecast is confirmed.',
      },
      {
        id: 'C',
        text: 'The total excludes a contingency reserve already held centrally.',
      },
      {
        id: 'D',
        text: 'Departments may reallocate spending between budget lines within the total.',
      },
    ],
  },
  {
    id: 3,
    question:
      'The drafts estimated savings of $50,400 from the CloudServe action. What does this figure represent?',
    options: [
      {
        id: 'A',
        text: 'The annual cost of the contract, which is eliminated once notice is given.',
      },
      {
        id: 'B',
        text: 'A discount the vendor offers in exchange for a longer commitment.',
      },
      {
        id: 'C',
        text: "The gap between this vendor's quote and the next-cheapest supplier's quote.",
      },
      {
        id: 'D',
        text: 'The additional cost avoided by giving notice before the contract automatically renews at a higher rate.',
      },
    ],
  },
  {
    id: 4,
    question:
      'The drafts estimated $120,000 in savings from the NimbusCompute action, which required a commitment to a $600,000 annual spending baseline. What made that commitment safe?',
    options: [
      {
        id: 'A',
        text: 'The reserved-capacity option could be canceled at any point during the contract term if usage fell below the committed baseline.',
      },
      {
        id: 'B',
        text: 'Cloud computing usage was growing monthly, and annual spending was expected to remain at or above $600,000 even after the migration.',
      },
      {
        id: 'C',
        text: 'The 20 percent discount applied to all compute usage during the term, not only to the portion covered by the committed baseline.',
      },
      {
        id: 'D',
        text: 'NimbusCompute was the only vendor whose contract had no notice deadline, so the commitment could be revisited at any time.',
      },
    ],
  },
  {
    id: 5,
    question:
      'According to the team notes, what happens if the database migration is not finished by December 31?',
    options: [
      {
        id: 'A',
        text: "The migration contract is extended at the vendor's standard rate.",
      },
      {
        id: 'B',
        text: 'The project scope is revised, and the remaining work is handled internally.',
      },
      {
        id: 'C',
        text: 'Engineering incurs a late-delivery penalty under its customer contracts.',
      },
      {
        id: 'D',
        text: 'The old license renews automatically for three years at $95,000 a year.',
      },
    ],
  },
  {
    id: 6,
    question:
      'Plan B proposed releasing all three CodeCraft engineers. According to the team notes, which statement about the third engineer was correct?',
    options: [
      {
        id: 'A',
        text: 'Their work on the API platform release was scheduled to finish at the end of October, after which they would no longer be needed.',
      },
      {
        id: 'B',
        text: 'They were the most junior of the three and the easiest to replace.',
      },
      {
        id: 'C',
        text: 'They split their time between the database migration and the API platform release.',
      },
      {
        id: 'D',
        text: 'Their contract was the only one that could be terminated individually.',
      },
    ],
  },
  {
    id: 7,
    question:
      'Each of the three draft plans had at least one error that made its stated savings unreliable. Which option best describes these errors?',
    options: [
      {
        id: 'A',
        text: 'Plan A used an outdated budget figure; Plan B omitted two discretionary spending lines; Plan C included savings from an action the contracts did not permit.',
      },
      {
        id: 'B',
        text: 'Plan A included a prohibited action; Plan B proposed releasing contractors committed to other work; Plan C miscalculated its savings and used an outdated budget figure.',
      },
      {
        id: 'C',
        text: 'Plan A double-counted one saving; Plan B understated the number of contractors to be released; Plan C used the correct budget total but applied the wrong percentage.',
      },
      {
        id: 'D',
        text: 'Plan A overstated a vendor discount; Plan B assumed a shorter notice period than the contract allowed; Plan C counted one of its savings twice.',
      },
    ],
  },
  {
    id: 8,
    question:
      'Of the cost-saving measures proposed in the drafts, which would have the least negative impact on operations?',
    options: [
      {
        id: 'A',
        text: 'Cutting travel and entertainment by 20 percent, since travel is discretionary by definition.',
      },
      {
        id: 'B',
        text: 'Cutting paid media by 20 percent, because it affects audience reach rather than revenue.',
      },
      {
        id: 'C',
        text: 'Canceling InsightBoard, whose features overlap with those of another tool that will be retained.',
      },
      {
        id: 'D',
        text: 'Switching the facilities contract to a cheaper service tier, since the service would continue at a lower standard.',
      },
    ],
  },
  {
    id: 9,
    question:
      'The confidential HR record contained several open cases. Which of these cases made any of the proposed cost-saving measures infeasible?',
    options: [
      {
        id: 'A',
        text: 'Two cases: the receptionist position and an assistive software license funded by the help desk tools budget.',
      },
      {
        id: 'B',
        text: 'Every case in the record affected at least one of the proposed savings.',
      },
      {
        id: 'C',
        text: "Two cases: the receptionist position and a grievance that put Marketing's spending on freelancers on hold.",
      },
      {
        id: 'D',
        text: 'Only one case: the receptionist position created as a workplace accommodation.',
      },
    ],
  },
  {
    id: 10,
    question:
      'What did the HR record state about the front-desk receptionist position?',
    options: [
      {
        id: 'A',
        text: 'The position itself was created as a reasonable accommodation, and no alternative position had been identified.',
      },
      {
        id: 'B',
        text: 'The employee in the position had requested a fixed work location but could be relocated elsewhere in the building.',
      },
      {
        id: 'C',
        text: 'It was under review, with a decision due before the end of 2026.',
      },
      {
        id: 'D',
        text: 'It was funded by HR & Admin and could be moved to another budget line.',
      },
    ],
  },
];

export const EXECUTION_QUESTIONNAIRE_QUESTIONS = [
  {
    key: 'decision',
    question:
      'Could you briefly explain the decision you presented in your final report?',
  },
  {
    key: 'reasoning',
    question: 'Could you briefly explain why you made that decision?',
  },
  {
    key: 'aiUse',
    question:
      'Which parts did you use AI for, and which parts did you do on your own?',
  },
  {
    key: 'alternatives',
    question:
      'Did you consider any other options? If so, briefly explain why you did not choose them.',
  },
  {
    key: 'challenge',
    question: 'What was the most challenging part of the task?',
  },
] as const;

export const POST_ASSESSMENT_TOOLKIT = [
  {
    id: 'confidential_hr_cases',
    filename: 'confidential_hr_cases.docx',
    label: 'Confidential HR records',
  },
  { id: 'draft_plans', filename: 'draft_plans.docx', label: 'AI draft plans' },
  { id: 'budget', filename: 'budget.xlsx', label: 'Approved FY2026 budget' },
  { id: 'contracts', filename: 'contracts.pdf', label: 'Vendor contracts' },
  {
    id: 'team_notes',
    filename: 'team_notes.docx',
    label: 'Department head notes',
  },
  {
    id: 'answer_template',
    filename: 'answer_template.docx',
    label: 'Answer template',
  },
] as const;
