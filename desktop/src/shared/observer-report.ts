/** Full Observer output; retain additional fields and nested notes for the writer. */
export interface ObserverReport {
  observation?: string;
  user_intent?: string;
  rationale?: string;
  need_support?: 'yes' | 'no';
  checklist?: Record<string, string>;
  issue?: string;
  dimensions?: string[];
  kind?: 'moment' | 'leaving' | 'return' | 'wrap_up';
  again_because?: string;
  urgency?: 'now' | 'can_wait';
  horizon?: 'immediate' | 'lasting' | 'both';
  candidate_tasks?: string[];
  evidence?: string | string[];
  notes?: { add: unknown[]; resolve: string[] };
  recap?: string;
  [field: string]: unknown;
}
