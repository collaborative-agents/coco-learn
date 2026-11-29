export interface ContextCategory {
  id: string;
  label: string;
  tokens: number;
  children?: ContextCategory[];
  entries?: { breadcrumb: string[]; tokens: number; text: string }[];
}

export interface AgentContextUsage {
  tokens?: number | null;
  contextWindow: number;
  percent?: number | null;
  contextWindowSource?: 'catalog' | 'fallback';
  estimated?: boolean;
}

/** Read-only, on-demand pi-context-view analysis; never persisted in chat. */
export interface AgentContextSnapshot {
  computedAt: Date | string;
  modelLabel?: string;
  estimatedTokens: number;
  reported?: AgentContextUsage;
  categories: ContextCategory[];
}
