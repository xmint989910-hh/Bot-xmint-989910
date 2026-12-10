import type { AgentId, ProviderId } from '../config/models';

export type RouteCategory =
  | 'crypto'
  | 'coding'
  | 'philosophy'
  | 'strategy'
  | 'task'
  | 'general'
  | 'chat';

export type RiskLevel = 'safe' | 'read_only' | 'blocked';

export interface RiskAssessment {
  level: RiskLevel;
  matchedRule: string | null;
  reason: string;
}

export interface RouteResult {
  category: RouteCategory;
  isFastPath: boolean;
  isAmbiguous: boolean;
  isPlanCommand: boolean;
  planGoal: string | null;
  matchedKeywords: string[];
}

export type LiveToolName =
  | 'weather'
  | 'news'
  | 'wikipedia'
  | 'fx'
  | 'crypto'
  | 'earthquake'
  | 'web_search';

export interface LiveToolResult {
  tool: LiveToolName;
  source: string;
  ok: boolean;
  summary: string;
  wrappedData: string;
  urls?: { title: string; uri: string }[];
  fetchedAt: string;
}

export type ClaimType = 'FACT' | 'INFERENCE' | 'RECOMMENDATION' | 'OPINION' | 'UNCERTAINTY';

export interface StructuredClaim {
  id: string;
  agentId: AgentId;
  providerUsed: ProviderId;
  modelUsed: string;
  claim: string;
  type: ClaimType;
  confidence: number; // 0..1
  evidence: string;
  action: string;
  uncertain: string;
  rawArbiterScore?: number;
  adjustedScore?: number;
  reputationShift?: number;
  critiqueNote?: string;
}

export interface CriticAttack {
  criticId: 'falsificationist' | 'assumption_checker';
  targetClaimId: string;
  severity: 'low' | 'medium' | 'high';
  attack: string;
}

export interface StepTiming {
  step: string;
  durationMs: number;
  skipped?: boolean;
  model?: string;
  failoverNote?: string;
  note?: string;
}

export interface DebateTrace {
  route: RouteCategory;
  mode: 'fast_path' | 'debate' | 'vision' | 'blocked' | 'plan_redirect';
  llmCallsUsed: number;
  llmCallBudget: number;
  hadRebuttal: boolean;
  rebuttalSkippedByTimeout?: boolean;
  hadSelfAssessment: boolean;
  selfAssessmentScore?: number;
  liveToolsUsed: LiveToolResult[];
  claims: StructuredClaim[];
  critiques: CriticAttack[];
  rebuttalSummary?: string;
  modelsUsed: string[];
  risk: RiskAssessment;
  calibrationOffsetApplied: number;
  durationMs: number;
  stepTimings?: StepTiming[];
}

export interface ConfidenceSummary {
  score: number; // 0..1
  percent: number; // 0..100
  verdict: string;
  isVerifiedByLiveData: boolean;
  unverifiedLabel: string | null;
  cappedByUnverified: boolean;
  loweredBySelfAssess: boolean;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  transcript?: string;
  imagePreview?: string;
  confidence?: ConfidenceSummary;
  trace?: DebateTrace;
  rating?: 'up' | 'down' | null;
}

export interface KnowledgeNote {
  id: string;
  title: string;
  content: string;
  tags: string[];
  createdAt: number;
  updatedAt: number;
}

export interface UserGoal {
  id: string;
  title: string;
  description: string;
  status: 'active' | 'done' | 'paused';
  createdAt: number;
  updatedAt: number;
}

export type PlanTaskStatus = 'pending' | 'running' | 'done' | 'failed' | 'blocked';

export interface PlanTask {
  id: string;
  title: string;
  description: string;
  priority: number; // 1..10 (10 = most urgent)
  dependencies: string[]; // task titles or IDs resolved to IDs
  status: PlanTaskStatus;
  attempts: number;
  result?: string;
  error?: string;
  risk: RiskLevel;
}

export interface TaskPlan {
  id: string;
  goal: string;
  createdAt: number;
  updatedAt: number;
  status: 'ready' | 'running' | 'completed' | 'partial' | 'blocked';
  removedCycleEdges: string[];
  tasks: PlanTask[];
}

export interface FeedbackEntry {
  id: string;
  messageId: string;
  rating: 'up' | 'down';
  route: RouteCategory;
  predictedConfidence: number;
  agentsInvolved: AgentId[];
  userPromptSnippet: string;
  assistantSnippet: string;
  createdAt: number;
}

export type AgentReputationMap = Record<AgentId, number>;

export interface PromptSuggestion {
  id: string;
  title: string;
  rationale: string;
  instructionDelta: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: number;
}

export type ThemePreference = 'auto' | 'light' | 'dark' | 'amoled';

export interface AppSettings {
  theme: ThemePreference;
  maxLlmCalls: number; // 1..12
  enableAmbiguityClassifier: boolean;
  userCoords: { lat: number; lon: number; label?: string } | null;
  activePromptAddons: string[];
}

export interface ServerConfigStatus {
  geminiConfigured: boolean;
  groqConfigured: boolean;
  serverTimeJakarta: string;
}

export interface ProviderTestResult {
  provider: ProviderId;
  ok: boolean;
  httpStatus: number;
  modelTested: string;
  latencyMs: number;
  message: string;
  testedAt: string;
}
