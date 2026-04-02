import type { GraphStore } from './graphStore.js'

/**
 * Pre-built Cypher query helpers for common graph traversals.
 */
export class GraphQuery {
  private store: GraphStore

  constructor(store: GraphStore) {
    this.store = store
  }

  /**
   * Get all patterns that use a specific technique type (e.g., 'css_transition').
   */
  async getPatternsByTechnique(engine: string): Promise<Record<string, unknown>[]> {
    return this.store.query(
      `MATCH (p:Pattern)-[:USES_TECHNIQUE]->(t:Technique {engine: $engine})
       RETURN p.id AS id, p.patternId AS patternId, p.primaryCategory AS category,
              p.subcategory AS subcategory, p.behaviorSummary AS behavior,
              t.triggerMechanism AS trigger, t.easingFamily AS easing,
              t.performanceTier AS performanceTier`,
      { engine }
    )
  }

  /**
   * Get all styles that reference a specific art movement.
   */
  async getStylesByMovement(movement: string): Promise<Record<string, unknown>[]> {
    const normalized = movement.toLowerCase().replace(/\s+/g, '_')
    return this.store.query(
      `MATCH (s:Style)-[:REFERENCES_MOVEMENT]->(m:ArtMovement {name: $name})
       RETURN s.id AS id, s.primaryMovement AS primaryMovement,
              s.eraFeel AS eraFeel, s.sophisticationScore AS sophistication,
              s.playfulnessScore AS playfulness, s.colorMood AS colorMood`,
      { name: normalized }
    )
  }

  /**
   * Get observations with OQ score above a threshold.
   */
  async getObservationsWithHighOQ(
    minScore: number
  ): Promise<Record<string, unknown>[]> {
    return this.store.query(
      `MATCH (o:Observation)-[:HAS_QUALITY]->(q:Quality)
       WHERE q.oqScore >= $minScore
       RETURN o.id AS id, o.windowId AS windowId, o.sessionDate AS sessionDate,
              o.domain AS domain, o.humanNarration AS narration,
              o.narrationMode AS mode, o.keyClaims AS claims,
              q.oqScore AS oqScore, q.slopScore AS slopScore`,
      { minScore }
    )
  }

  /**
   * Get patterns that co-occur with a given pattern.
   */
  async getCoOccurringPatterns(
    patternId: string
  ): Promise<Record<string, unknown>[]> {
    return this.store.query(
      `MATCH (p1:Pattern {id: $patternId})-[:CO_OCCURS_WITH]-(p2:Pattern)
       RETURN p2.id AS id, p2.patternId AS patternId,
              p2.primaryCategory AS category, p2.behaviorSummary AS behavior`,
      { patternId }
    )
  }

  /**
   * Get training pairs for a specific model type.
   * Returns the raw data needed by trainingSetGenerator to construct formatted pairs.
   */
  async getTrainingData(
    model: 'pattern-coder' | 'intent-interpreter' | 'compositor'
  ): Promise<Record<string, unknown>[]> {
    switch (model) {
      case 'pattern-coder':
        return this.getPatternCoderData()
      case 'intent-interpreter':
        return this.getIntentInterpreterData()
      case 'compositor':
        return this.getCompositorData()
    }
  }

  /**
   * Pattern Coder: patterns with technique analysis.
   */
  private async getPatternCoderData(): Promise<Record<string, unknown>[]> {
    return this.store.query(
      `MATCH (p:Pattern)-[:USES_TECHNIQUE]->(t:Technique)
       RETURN p.id AS patternId, p.primaryCategory AS category,
              p.subcategory AS subcategory, p.behaviorSummary AS behavior,
              p.tags AS tags, p.sessionDate AS sessionDate, p.domain AS domain,
              t.engine AS engine, t.triggerMechanism AS trigger,
              t.easingFamily AS easing, t.propertyStrategy AS propertyStrategy,
              t.gpuAccelerated AS gpuAccelerated, t.performanceTier AS performanceTier`
    )
  }

  /**
   * Intent Interpreter: high-OQ observations with style and principle data.
   */
  private async getIntentInterpreterData(): Promise<Record<string, unknown>[]> {
    return this.store.query(
      `MATCH (o:Observation)-[:HAS_QUALITY]->(q:Quality)
       WHERE q.oqScore >= 60
       OPTIONAL MATCH (o)-[:ALIGNED_ON]->(s:Style)
       OPTIONAL MATCH (s)-[:TRIGGERS_PRINCIPLE]->(pr:Principle)
       OPTIONAL MATCH (s)-[:REFERENCES_MOVEMENT]->(m:ArtMovement)
       RETURN o.id AS observationId, o.windowId AS windowId,
              o.sessionDate AS sessionDate, o.domain AS domain,
              o.humanNarration AS narration, o.narrationMode AS mode,
              o.keyClaims AS claims, q.oqScore AS oqScore,
              q.slopScore AS slopScore,
              s.primaryMovement AS primaryMovement, s.eraFeel AS eraFeel,
              s.colorTemperature AS colorTemp, s.colorSaturation AS colorSat,
              s.colorMood AS colorMood, s.gridType AS gridType,
              s.density AS density, s.whitespaceRatio AS whitespaceRatio,
              s.motionPace AS motionPace,
              s.sophisticationScore AS sophistication,
              s.playfulnessScore AS playfulness,
              pr.name AS principle,
              m.name AS artMovement`
    )
  }

  /**
   * Compositor: co-occurring patterns with their associated styles.
   */
  private async getCompositorData(): Promise<Record<string, unknown>[]> {
    return this.store.query(
      `MATCH (p1:Pattern)-[co:CO_OCCURS_WITH]->(p2:Pattern)
       MATCH (o:Observation)-[:CONTAINS_PATTERN]->(p1)
       OPTIONAL MATCH (o)-[:ALIGNED_ON]->(s:Style)
       OPTIONAL MATCH (o)-[:HAS_QUALITY]->(q:Quality)
       RETURN p1.patternId AS pattern1Id, p1.primaryCategory AS pattern1Category,
              p1.behaviorSummary AS pattern1Behavior,
              p2.patternId AS pattern2Id, p2.primaryCategory AS pattern2Category,
              p2.behaviorSummary AS pattern2Behavior,
              s.primaryMovement AS primaryMovement, s.eraFeel AS eraFeel,
              s.sophisticationScore AS sophistication,
              s.playfulnessScore AS playfulness, s.motionPace AS motionPace,
              q.slopScore AS slopScore, q.oqScore AS oqScore,
              o.sessionDate AS sessionDate, o.domain AS domain`
    )
  }

  /**
   * Get aggregate statistics about the graph.
   */
  async getSessionStats(): Promise<Record<string, number>> {
    const tables = [
      'Pattern',
      'Style',
      'Technique',
      'Principle',
      'ArtMovement',
      'Quality',
      'Observation',
    ]

    const stats: Record<string, number> = {}
    for (const table of tables) {
      stats[table] = await this.store.nodeCount(table)
    }

    // Average OQ score
    const avgResult = await this.store.query(
      'MATCH (q:Quality) RETURN avg(q.oqScore) AS avgOQ'
    )
    stats.avgOQScore =
      avgResult.length > 0 ? Number((avgResult[0] as Record<string, unknown>).avgOQ ?? 0) : 0

    return stats
  }
}
