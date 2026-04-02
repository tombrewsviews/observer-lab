// src/knowledgeBase/types.ts

/**
 * Ontology entry — human-authored YAML files describing movements, patterns, vocabulary, philosophy.
 */
export interface OntologyEntry {
  id: string
  name: string
  category: 'movement' | 'pattern' | 'vocabulary' | 'philosophy'
  // Common fields
  description?: string
  // Movement-specific
  era?: string
  firstPrinciples?: string[]
  visualSignals?: string[]
  contrasts?: Record<string, string> // conceptId → contrast dimension
  neverDoes?: string[]
  // Pattern-specific
  aliases?: string[]
  designRationale?: string
  useCases?: string[]
  relatedPatterns?: string[]
  // Vocabulary-specific
  distinction?: { positive: string; negative: string; why: string }
  examples?: string[]
  // Philosophy-specific
  principle?: string
  technicalImplications?: string[]
  // Metadata
  tags?: string[]
}

/**
 * Result from knowledge base retrieval.
 */
export interface RetrievalResult {
  conceptId: string
  source: 'ontology' | 'mdn' | 'framework' | 'wikidata' | 'gutenberg'
  license: string
  content: string
  relevanceScore: number
  metadata: Record<string, string>
}

/**
 * Canonical concept in the registry — links KB entries to graph nodes.
 */
export interface CanonicalConcept {
  id: string
  name: string
  tier: 'ontology' | 'indexed'
  category: string
  source: string
  license: string
}

/**
 * ChromaDB document for indexing.
 */
export interface IndexedDocument {
  id: string
  content: string
  metadata: {
    source: string
    license: string
    domain: string
    topic: string
    category: string
    [key: string]: string
  }
}
