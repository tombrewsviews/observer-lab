// Training dataset format types.

// ─── Alpaca Format (Model 1: Pattern Coder) ───

export interface AlpacaPair {
  instruction: string
  input: string
  output: string
}

// ─── ShareGPT Format (Models 2 & 3: Intent Interpreter, Compositor) ───

export interface ShareGPTMessage {
  from: 'human' | 'gpt'
  value: string
}

export interface ShareGPTPair {
  conversations: ShareGPTMessage[]
}

// ─── v4: DPO Preference Pair ───

export interface DPOPair {
  prompt: string
  chosen: string
  rejected: string
}

// ─── v4: Continued Pretraining Document ───

export interface PretrainingDocument {
  text: string
  metadata: {
    sessionId: string
    conceptGroup: string
    windowCount: number
  }
}

// ─── Unified Training Pair ───

export type TrainingPair = AlpacaPair | ShareGPTPair | DPOPair | PretrainingDocument

export type ModelType =
  | 'pattern-coder'       // Format B: Alpaca
  | 'intent-interpreter'  // Format B: ShareGPT multi-turn
  | 'compositor'          // Format D: ShareGPT
  | 'pretraining'         // Format A: continued pretraining corpus
  | 'dpo'                 // Format C: DPO preference pairs

export interface TrainingPairWithMeta {
  pair: TrainingPair
  model: ModelType
  sourceSessionDate: string
  sourceDomain: string
  sourceWindowId: string
  oqScore: number
}

// ─── Dataset Export ───

export interface ExportConfig {
  outputDir: string
  model: ModelType | 'all'
  trainSplitRatio: number // default 0.8
  minOqScore: number // default 40
  stratifyBy: ('artMovement' | 'techniqueType')[]
}

export interface DatasetExportResult {
  model: ModelType
  trainCount: number
  evalCount: number
  trainPath: string
  evalPath: string
  stratificationStats: Record<string, { train: number; eval: number }>
  filteredCount: number
  avgOqScore: number
}

// ─── Training Config ───

export interface TrainingConfig {
  baseModel: string
  datasetPath: string
  outputDir: string
  loraR: number
  loraAlpha: number
  epochs: number
  batchSize: number
  learningRate: number
  format: 'alpaca' | 'sharegpt'
  maxSeqLength?: number
  // v4: three-phase training
  phase?: 'pretrain' | 'sft' | 'dpo'
  pretrainingCorpusPath?: string
  dpoPreferencesPath?: string
  dpoBeta?: number // default 0.1
}

export interface TrainingStatus {
  status: 'starting' | 'training' | 'complete' | 'error'
  epoch?: number
  step?: number
  totalSteps?: number
  loss?: number
  learningRate?: number
  etaSeconds?: number
  outputDir?: string
  finalLoss?: number
  durationSeconds?: number
  error?: string
}
