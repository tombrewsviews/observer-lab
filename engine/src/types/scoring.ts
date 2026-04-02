// OQ (Observation Quality) score types.

export interface OQScore {
  total: number // 0-100
  breakdown: {
    layerCoverage: number       // 0-20: how many of 6 layers have data
    specificity: number         // 0-20: anti-pattern flags, technique detail
    humanDepth: number          // 0-20: narration density, claim count, contrastive statements
    perceptualRichness: number  // 0-20: Ramachandran principles, movement refs, literary parallels
    enrichmentQuality: number   // 0-20: NEW — knowledge base grounding, implementation reasoning, hard negative viability
  }
}

// ─── Benchmark Types ───

export interface BenchmarkConfig {
  model: string
  evalSetPath: string
  baseModelPath?: string
  loraAdapterPath?: string
  benchmarkType:
    | 'intent-interpretation'
    | 'pattern-implementation'
    | 'composition-cohesion'
    | 'layer-ablation'     // v4: which layers contribute most
    | 'format-ablation'    // v4: which training format works best
}

export interface BenchmarkMetrics {
  classificationAccuracy?: { base: number; lora: number; delta: number }
  perceptualDepth?: { base: number; lora: number; delta: number; maxScore: number }
  poeticFactualCoherence?: { base: number; lora: number; delta: number; maxScore: number }
  humanPreference?: {
    baseWins: number
    loraWins: number
    ties: number
    loraWinRate: number
  }
  codeCorrectness?: { base: number; lora: number; delta: number }
  techniqueFidelity?: { base: number; lora: number; delta: number }
  performanceAwareness?: { base: number; lora: number; delta: number }
  tensionIdentification?: { base: number; lora: number; delta: number }
  qualityDiscrimination?: { base: number; lora: number; delta: number }
  spearmanRho?: { base: number; lora: number; delta: number }
  // v4: Contrastive discrimination — can the model tell hard negatives from correct descriptions?
  contrastiveDiscrimination?: { base: number; lora: number; delta: number; pairsEvaluated: number }
  // v4: LLM-as-judge coherence
  designCoherence?: { base: number; lora: number; delta: number; maxScore: 5 }
}

export interface BenchmarkReport {
  benchmark: string
  date: string
  baseModel: string
  loraAdapter: string
  trainingPairs: number
  evalPairs: number
  results: BenchmarkMetrics
  passesThreshold: boolean // LoRA outperforms base on >= 3 of 4 metrics
}
