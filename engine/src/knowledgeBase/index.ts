// src/knowledgeBase/index.ts
//
// Public API for the knowledge base module.

export { ConceptRegistry } from './registry.js'
export { KnowledgeIndexer } from './indexer.js'
export { KnowledgeRetriever } from './retriever.js'
export type {
  OntologyEntry,
  RetrievalResult,
  CanonicalConcept,
  IndexedDocument,
} from './types.js'

import * as path from 'path'
import { fileURLToPath } from 'url'
import { ConceptRegistry } from './registry.js'
import { KnowledgeIndexer } from './indexer.js'
import { KnowledgeRetriever } from './retriever.js'

/**
 * Initialize the full knowledge base stack:
 * 1. Load ontology YAML files
 * 2. Connect to ChromaDB
 * 3. Index ontology entries
 * 4. Return retriever ready for queries
 */
export async function initKnowledgeBase(options: {
  ontologyDir?: string
  chromaUrl?: string
} = {}): Promise<{
  registry: ConceptRegistry
  indexer: KnowledgeIndexer
  retriever: KnowledgeRetriever
}> {
  // Default ontology dir is relative to this file
  const defaultOntologyDir = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    'ontology'
  )
  const ontologyDir = options.ontologyDir || defaultOntologyDir

  // 1. Load ontology
  const registry = new ConceptRegistry(ontologyDir)
  await registry.loadOntology()

  // 2. Connect and index
  const indexer = new KnowledgeIndexer(registry, options.chromaUrl)
  await indexer.init()
  await indexer.indexOntology()

  // 3. Create retriever
  const retriever = new KnowledgeRetriever(registry, options.chromaUrl)
  await retriever.init()

  return { registry, indexer, retriever }
}
