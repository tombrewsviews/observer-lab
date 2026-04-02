// src/knowledgeBase/registry.ts
//
// Canonical concept registry — loads ontology YAML files and maintains
// a lookup table of concept IDs for graph linking.

import * as fs from 'fs'
import * as path from 'path'
import yaml from 'js-yaml'
import { createLogger } from '../util/logger.js'
import type { OntologyEntry, CanonicalConcept } from './types.js'

const log = createLogger('registry')

export class ConceptRegistry {
  private concepts = new Map<string, CanonicalConcept>()
  private ontologyEntries = new Map<string, OntologyEntry>()
  private ontologyDir: string

  constructor(ontologyDir: string) {
    this.ontologyDir = ontologyDir
  }

  /**
   * Load all YAML ontology files from the ontology directory.
   */
  async loadOntology(): Promise<void> {
    const categories = ['movements', 'patterns', 'vocabulary', 'philosophy']
    let loaded = 0

    for (const category of categories) {
      const dir = path.join(this.ontologyDir, category)
      if (!fs.existsSync(dir)) continue

      const files = fs.readdirSync(dir).filter((f) => f.endsWith('.yaml') || f.endsWith('.yml'))

      for (const file of files) {
        try {
          const content = fs.readFileSync(path.join(dir, file), 'utf-8')
          const entry = yaml.load(content) as OntologyEntry

          if (!entry.id || !entry.name || !entry.category) {
            log.warn(`Skipping invalid ontology entry: ${file}`)
            continue
          }

          this.ontologyEntries.set(entry.id, entry)
          this.concepts.set(entry.id, {
            id: entry.id,
            name: entry.name,
            tier: 'ontology',
            category: entry.category,
            source: `ontology/${category}/${file}`,
            license: 'CC-BY-4.0',
          })
          loaded++
        } catch (err) {
          log.error(`Failed to load ontology file ${file}: ${err}`)
        }
      }
    }

    log.info(`Loaded ${loaded} ontology entries from ${this.ontologyDir}`)
  }

  /**
   * Register an indexed (Tier 2) concept from external sources.
   */
  registerIndexed(concept: CanonicalConcept): void {
    this.concepts.set(concept.id, concept)
  }

  /**
   * Get a concept by ID.
   */
  getConcept(id: string): CanonicalConcept | undefined {
    return this.concepts.get(id)
  }

  /**
   * Get the full ontology entry for a concept.
   */
  getOntologyEntry(id: string): OntologyEntry | undefined {
    return this.ontologyEntries.get(id)
  }

  /**
   * Get all concepts, optionally filtered by category.
   */
  getAllConcepts(category?: string): CanonicalConcept[] {
    const all = Array.from(this.concepts.values())
    if (category) return all.filter((c) => c.category === category)
    return all
  }

  /**
   * Get all ontology entries, optionally filtered by category.
   */
  getAllOntologyEntries(category?: string): OntologyEntry[] {
    const all = Array.from(this.ontologyEntries.values())
    if (category) return all.filter((e) => e.category === category)
    return all
  }

  /**
   * Find contrasts for a given concept from its ontology entry.
   */
  getContrasts(conceptId: string): Array<{ conceptId: string; dimension: string }> {
    const entry = this.ontologyEntries.get(conceptId)
    if (!entry?.contrasts) return []

    return Object.entries(entry.contrasts).map(([id, dimension]) => ({
      conceptId: id,
      dimension,
    }))
  }

  /**
   * Find concepts that contrast with the given concept (reverse lookup).
   */
  getContrastingConcepts(conceptId: string): Array<{ conceptId: string; dimension: string }> {
    const results: Array<{ conceptId: string; dimension: string }> = []

    for (const [id, entry] of this.ontologyEntries) {
      if (entry.contrasts && conceptId in entry.contrasts) {
        results.push({ conceptId: id, dimension: entry.contrasts[conceptId] })
      }
    }

    return results
  }

  /**
   * Get "neverDoes" list for a concept — what it would never do.
   */
  getNeverDoes(conceptId: string): string[] {
    return this.ontologyEntries.get(conceptId)?.neverDoes || []
  }

  /**
   * Get all first principles for a movement concept.
   */
  getFirstPrinciples(conceptId: string): string[] {
    return this.ontologyEntries.get(conceptId)?.firstPrinciples || []
  }

  get size(): number {
    return this.concepts.size
  }

  get ontologySize(): number {
    return this.ontologyEntries.size
  }
}
