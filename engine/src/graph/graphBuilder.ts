import { createHash } from 'node:crypto'
import { createLogger } from '../util/logger.js'
import type { GraphStore } from './graphStore.js'
import type {
  SessionData,
  PatternCatalogEntry,
  StyleCatalogEntry,
  QualityCatalogEntry,
  AlignmentRecord,
} from '../types/catalog.js'
import type { IngestReport } from '../types/graph.js'
import { computeOQScore } from '../scoring/oqScorer.js'

const log = createLogger('graphBuilder')

/**
 * Extract entities from session catalogs and insert them into the graph.
 * Uses deterministic content-hash IDs for idempotent re-ingestion.
 */
export class GraphBuilder {
  private store: GraphStore

  constructor(store: GraphStore) {
    this.store = store
  }

  /**
   * Ingest a complete session into the graph.
   */
  async ingestSession(session: SessionData): Promise<IngestReport> {
    const startMs = Date.now()
    const { sessionDate, domain, catalogs, alignments } = session
    const sessionId = hashId(sessionDate, domain)

    const report: IngestReport = {
      sessionDate,
      domain,
      nodesCreated: {},
      edgesCreated: {},
      warnings: [],
      durationMs: 0,
    }

    const incNode = (table: string) => {
      report.nodesCreated[table] = (report.nodesCreated[table] || 0) + 1
    }
    const incEdge = (type: string) => {
      report.edgesCreated[type] = (report.edgesCreated[type] || 0) + 1
    }

    // ─── 1. Patterns + Techniques ───
    const patternIds: string[] = []
    for (const pattern of catalogs.patterns) {
      const patternNodeId = await this.ingestPattern(pattern, sessionDate, domain)
      patternIds.push(patternNodeId)
      incNode('Pattern')

      // Extract technique if available
      const tech = pattern.techniqueAnalysis
      if (tech && Object.keys(tech).length > 0) {
        const techId = await this.ingestTechnique(tech, pattern.patternId)
        incNode('Technique')

        const relExists = await this.store.relationshipExists(
          'USES_TECHNIQUE', 'Pattern', patternNodeId, 'Technique', techId
        )
        if (!relExists) {
          await this.store.createRelationship(
            'USES_TECHNIQUE', 'Pattern', patternNodeId, 'Technique', techId,
            { confidence: 1.0 }
          )
          incEdge('USES_TECHNIQUE')
        }
      }
    }

    // ─── 2. Styles + Art Movements + Principles ───
    for (const style of catalogs.styles) {
      const styleNodeId = await this.ingestStyle(style, sessionDate, domain)
      incNode('Style')

      // Art movements
      const movements = style.styleFactual.artReference?.closestMovements ?? []
      for (let i = 0; i < movements.length; i++) {
        const movementId = await this.ingestArtMovement(movements[i])
        incNode('ArtMovement')

        const relExists = await this.store.relationshipExists(
          'REFERENCES_MOVEMENT', 'Style', styleNodeId, 'ArtMovement', movementId
        )
        if (!relExists) {
          await this.store.createRelationship(
            'REFERENCES_MOVEMENT', 'Style', styleNodeId, 'ArtMovement', movementId,
            { isPrimary: i === 0 }
          )
          incEdge('REFERENCES_MOVEMENT')
        }
      }

      // Perceptual principle
      if (style.perceptualProfile?.dominantPrinciple) {
        const principleId = await this.ingestPrinciple(
          style.perceptualProfile.dominantPrinciple
        )
        incNode('Principle')

        const relExists = await this.store.relationshipExists(
          'TRIGGERS_PRINCIPLE', 'Style', styleNodeId, 'Principle', principleId
        )
        if (!relExists) {
          await this.store.createRelationship(
            'TRIGGERS_PRINCIPLE', 'Style', styleNodeId, 'Principle', principleId,
            { evidence: style.perceptualProfile.dominantPrinciple }
          )
          incEdge('TRIGGERS_PRINCIPLE')
        }
      }
    }

    // ─── 3. Alignment → Observations ───
    for (const alignment of alignments) {
      const obsId = await this.ingestObservation(alignment, sessionDate, domain)
      incNode('Observation')

      // Link observation to quality
      const qualityEntry = catalogs.quality.find(
        (q) => q.windowId === alignment.windowId
      )
      if (qualityEntry) {
        const qualityId = await this.ingestQuality(
          qualityEntry, session, sessionDate, domain
        )
        incNode('Quality')

        const relExists = await this.store.relationshipExists(
          'HAS_QUALITY', 'Observation', obsId, 'Quality', qualityId
        )
        if (!relExists) {
          await this.store.createRelationship(
            'HAS_QUALITY', 'Observation', obsId, 'Quality', qualityId
          )
          incEdge('HAS_QUALITY')
        }
      }

      // Link observation to matching patterns
      for (const patternNodeId of patternIds) {
        const relExists = await this.store.relationshipExists(
          'CONTAINS_PATTERN', 'Observation', obsId, 'Pattern', patternNodeId
        )
        if (!relExists) {
          await this.store.createRelationship(
            'CONTAINS_PATTERN', 'Observation', obsId, 'Pattern', patternNodeId
          )
          incEdge('CONTAINS_PATTERN')
        }
      }

      // Link observation to matching style
      const styleEntry = catalogs.styles.find(
        (s) => s.windowId === alignment.windowId
      )
      if (styleEntry) {
        const styleNodeId = hashId(sessionDate, domain, 'style', styleEntry.windowId)
        const relExists = await this.store.relationshipExists(
          'ALIGNED_ON', 'Observation', obsId, 'Style', styleNodeId
        )
        if (!relExists) {
          await this.store.createRelationship(
            'ALIGNED_ON', 'Observation', obsId, 'Style', styleNodeId,
            {
              patternMatch: alignment.alignment.patternMatch,
              styleMatch: alignment.alignment.styleMatch,
            }
          )
          incEdge('ALIGNED_ON')
        }
      }
    }

    // ─── 4. Quality entries without alignment ───
    for (const quality of catalogs.quality) {
      const hasAlignment = alignments.some((a) => a.windowId === quality.windowId)
      if (!hasAlignment) {
        await this.ingestQuality(quality, session, sessionDate, domain)
        incNode('Quality')
      }
    }

    // ─── 5. Co-occurrence edges between patterns ───
    for (let i = 0; i < patternIds.length; i++) {
      for (let j = i + 1; j < patternIds.length; j++) {
        const relExists = await this.store.relationshipExists(
          'CO_OCCURS_WITH', 'Pattern', patternIds[i], 'Pattern', patternIds[j]
        )
        if (!relExists) {
          await this.store.createRelationship(
            'CO_OCCURS_WITH', 'Pattern', patternIds[i], 'Pattern', patternIds[j],
            { frequency: 1, sessionId }
          )
          incEdge('CO_OCCURS_WITH')
        }
      }
    }

    report.durationMs = Date.now() - startMs
    log.info(report, 'Session ingested')
    return report
  }

  /**
   * v4: Ingest enrichment data (comparison, implementation, contrastive layers).
   * Called after the base session has been ingested.
   */
  async ingestEnrichment(
    sessionDate: string,
    domain: string,
    enrichment: {
      comparisons?: Array<{
        windowId: string
        relatedMovements: Array<{ movement: string; relationship: string; evidence: string; firstPrinciple: string }>
      }>
      implementations?: Array<{
        windowId: string
        detectedApproach: { framework: string; technique: string; evidence: string }
        recommendedApproach: { framework: string; rationale: string }
      }>
      contrastive?: {
        ontologyContrasts: Array<{
          windowId: string
          observedConcept: string
          negatedConcept: string
          contrastDimension: string
          negationStatement: string
        }>
      }
    }
  ): Promise<{ nodesCreated: number; edgesCreated: number }> {
    let nodesCreated = 0
    let edgesCreated = 0

    // Ingest comparison → Concept links
    if (enrichment.comparisons) {
      for (const comp of enrichment.comparisons) {
        const obsId = hashId(sessionDate, domain, 'observation', comp.windowId)

        for (const rm of comp.relatedMovements) {
          const conceptId = hashId('concept', rm.movement)
          await this.store.mergeNode('Concept', {
            id: conceptId,
            name: rm.movement,
            tier: 'ontology',
            category: 'movement',
            source: 'comparison-engine',
            license: 'CC-BY-4.0',
          })
          nodesCreated++

          const relExists = await this.store.relationshipExists(
            'RELATES_TO_CONCEPT', 'Observation', obsId, 'Concept', conceptId
          )
          if (!relExists) {
            await this.store.createRelationship(
              'RELATES_TO_CONCEPT', 'Observation', obsId, 'Concept', conceptId,
              { relationship: rm.relationship, evidence: rm.evidence }
            )
            edgesCreated++
          }
        }
      }
    }

    // Ingest implementation → IMPLEMENTABLE_VIA edges
    if (enrichment.implementations) {
      for (const impl of enrichment.implementations) {
        // Find the pattern node for this window
        const patternPrefix = hashId(sessionDate, domain, 'pattern', `pattern_${impl.windowId}`)
        const techId = hashId('technique', impl.detectedApproach.framework, impl.detectedApproach.technique)

        await this.store.mergeNode('Technique', {
          id: techId,
          techniqueId: techId,
          name: `${impl.detectedApproach.framework}/${impl.detectedApproach.technique}`,
          category: 'implementation',
          engine: impl.detectedApproach.framework,
          triggerMechanism: 'detected',
          easingFamily: 'unknown',
          propertyStrategy: 'unknown',
          gpuAccelerated: false,
          performanceTier: 'unknown',
        })
        nodesCreated++

        const relExists = await this.store.relationshipExists(
          'IMPLEMENTABLE_VIA', 'Pattern', patternPrefix, 'Technique', techId
        )
        if (!relExists) {
          await this.store.createRelationship(
            'IMPLEMENTABLE_VIA', 'Pattern', patternPrefix, 'Technique', techId,
            {
              approach: impl.recommendedApproach.framework,
              tradeoff: impl.detectedApproach.evidence,
              aestheticFit: impl.recommendedApproach.rationale,
            }
          )
          edgesCreated++
        }
      }
    }

    // Ingest contrastive → NEGATES edges
    if (enrichment.contrastive?.ontologyContrasts) {
      for (const contrast of enrichment.contrastive.ontologyContrasts) {
        const obsId = hashId(sessionDate, domain, 'observation', contrast.windowId)
        const conceptId = hashId('concept', contrast.negatedConcept)

        await this.store.mergeNode('Concept', {
          id: conceptId,
          name: contrast.negatedConcept,
          tier: 'ontology',
          category: 'negation-target',
          source: 'contrastive-engine',
          license: 'CC-BY-4.0',
        })
        nodesCreated++

        const relExists = await this.store.relationshipExists(
          'NEGATES', 'Observation', obsId, 'Concept', conceptId
        )
        if (!relExists) {
          await this.store.createRelationship(
            'NEGATES', 'Observation', obsId, 'Concept', conceptId,
            {
              negationType: contrast.contrastDimension,
              statement: contrast.negationStatement,
              source: 'contrastive-engine',
            }
          )
          edgesCreated++
        }
      }
    }

    log.info(`Enrichment ingested: ${nodesCreated} nodes, ${edgesCreated} edges`)
    return { nodesCreated, edgesCreated }
  }

  /**
   * v4: Update observation nodes with narrative metadata.
   */
  async ingestNarrative(
    sessionDate: string,
    domain: string,
    narrative: {
      overallImpression: string
      designIntent: string
      contrastiveIdentity: string
      perceptionEvolution: string
      attentionArc: Array<{ phase: string; summary: string }>
    }
  ): Promise<void> {
    // Update all observations for this session with narrative metadata
    const arcSummary = narrative.attentionArc
      .map((a) => `${a.phase}: ${a.summary}`)
      .join(' | ')

    const cypher = `
      MATCH (o:Observation)
      WHERE o.sessionDate = $sessionDate AND o.domain = $domain
      SET o.attentionArc = $attentionArc,
          o.perceptionEvolution = $perceptionEvolution,
          o.contrastiveIdentity = $contrastiveIdentity,
          o.designIntent = $designIntent
    `

    await this.store.exec(cypher, {
      sessionDate,
      domain,
      attentionArc: arcSummary,
      perceptionEvolution: narrative.perceptionEvolution,
      contrastiveIdentity: narrative.contrastiveIdentity,
      designIntent: narrative.designIntent,
    })

    log.info(`Narrative metadata applied to observations for ${sessionDate}/${domain}`)
  }

  // ─── Entity Ingest Helpers ───

  private async ingestPattern(
    entry: PatternCatalogEntry,
    sessionDate: string,
    domain: string
  ): Promise<string> {
    const id = hashId(sessionDate, domain, 'pattern', entry.patternId)
    const behaviorSummary =
      typeof entry.behavior === 'object' && entry.behavior !== null
        ? (entry.behavior as Record<string, string>).description ?? JSON.stringify(entry.behavior)
        : ''

    await this.store.mergeNode('Pattern', {
      id,
      patternId: entry.patternId,
      primaryCategory: entry.classification.primaryCategory,
      subcategory: entry.classification.subcategory,
      tags: entry.classification.tags,
      behaviorSummary,
      sessionDate,
      domain,
    })

    return id
  }

  private async ingestTechnique(
    tech: Record<string, unknown>,
    patternId: string
  ): Promise<string> {
    const engine = String(tech.animation_engine ?? tech.engine ?? 'unknown')
    const trigger = String(tech.trigger_mechanism ?? tech.triggerMechanism ?? 'unknown')
    const easing = String(tech.easing_family ?? tech.easingFamily ?? 'unknown')
    const name = `${engine}/${trigger}`

    // Technique ID is content-based so identical techniques merge
    const id = hashId('technique', name, easing)

    await this.store.mergeNode('Technique', {
      id,
      techniqueId: id,
      name,
      category: String(tech.category ?? 'animation'),
      engine,
      triggerMechanism: trigger,
      easingFamily: easing,
      propertyStrategy: String(tech.property_strategy ?? tech.propertyStrategy ?? 'unknown'),
      gpuAccelerated: Boolean(tech.gpu_accelerated ?? tech.gpuAccelerated ?? false),
      performanceTier: String(tech.performance_tier ?? tech.performanceTier ?? 'unknown'),
    })

    return id
  }

  private async ingestStyle(
    entry: StyleCatalogEntry,
    sessionDate: string,
    domain: string
  ): Promise<string> {
    const id = hashId(sessionDate, domain, 'style', entry.windowId)
    const sf = entry.styleFactual

    await this.store.mergeNode('Style', {
      id,
      styleId: id,
      primaryMovement: sf.primaryMovement,
      secondaryInfluences: sf.secondaryInfluences,
      eraFeel: sf.eraFeel,
      confidence: sf.confidence,
      colorTemperature: sf.colorProfile.temperature,
      colorSaturation: sf.colorProfile.saturation,
      colorMood: sf.colorProfile.mood,
      gridType: sf.compositionProfile.gridType,
      density: sf.compositionProfile.density,
      whitespaceRatio: sf.compositionProfile.whitespaceRatio,
      motionPace: sf.motionStyle.overallPace,
      sophisticationScore: sf.motionStyle.sophisticationScore,
      playfulnessScore: sf.motionStyle.playfulnessScore,
      sessionDate,
      domain,
    })

    return id
  }

  private async ingestArtMovement(name: string): Promise<string> {
    const normalized = name.toLowerCase().replace(/\s+/g, '_')
    const id = hashId('movement', normalized)

    await this.store.mergeNode('ArtMovement', {
      id,
      movementId: id,
      name: normalized,
      era: '',
    })

    return id
  }

  private async ingestPrinciple(name: string): Promise<string> {
    const id = hashId('principle', name)

    await this.store.mergeNode('Principle', {
      id,
      principleId: id,
      name,
    })

    return id
  }

  private async ingestQuality(
    entry: QualityCatalogEntry,
    session: SessionData,
    sessionDate: string,
    domain: string
  ): Promise<string> {
    const id = hashId(sessionDate, domain, 'quality', entry.windowId)

    const oq = computeOQScore(session, entry.windowId)

    await this.store.mergeNode('Quality', {
      id,
      qualityId: id,
      fps: entry.performanceData.fps,
      droppedFrames: entry.performanceData.droppedFrames,
      longTaskMs: entry.performanceData.longTaskMs,
      slopScore: entry.slopScore ?? 0,
      oqScore: oq.total,
      sessionDate,
      domain,
    })

    return id
  }

  private async ingestObservation(
    alignment: AlignmentRecord,
    sessionDate: string,
    domain: string
  ): Promise<string> {
    const id = hashId(sessionDate, domain, 'observation', alignment.windowId)

    await this.store.mergeNode('Observation', {
      id,
      observationId: id,
      sessionDate,
      domain,
      windowId: alignment.windowId,
      humanNarration: alignment.human.narration,
      narrationMode: alignment.human.detectedMode,
      keyClaims: alignment.human.keyClaims,
    })

    return id
  }
}

// ─── Deterministic Content Hash ───

function hashId(...parts: string[]): string {
  return createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 16)
}
