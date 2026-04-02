import kuzu from 'kuzu'
import { createLogger } from '../util/logger.js'

const log = createLogger('graphStore')

/**
 * KuzuDB wrapper for the Observer Labs knowledge graph.
 * Handles schema initialization, CRUD operations, and raw Cypher queries.
 */
export class GraphStore {
  private db: kuzu.Database
  private conn: kuzu.Connection

  constructor(dbPath: string) {
    this.db = new kuzu.Database(dbPath)
    this.conn = new kuzu.Connection(this.db)
  }

  /**
   * Initialize the graph schema — creates all node and relationship tables.
   * Safe to call multiple times (uses IF NOT EXISTS).
   */
  async init(): Promise<void> {
    log.info('Initializing graph schema')

    // ─── Node Tables ───

    await this.exec(`
      CREATE NODE TABLE IF NOT EXISTS Pattern (
        id STRING,
        patternId STRING,
        primaryCategory STRING,
        subcategory STRING,
        tags STRING[],
        behaviorSummary STRING,
        sessionDate STRING,
        domain STRING,
        PRIMARY KEY (id)
      )
    `)

    await this.exec(`
      CREATE NODE TABLE IF NOT EXISTS Style (
        id STRING,
        styleId STRING,
        primaryMovement STRING,
        secondaryInfluences STRING[],
        eraFeel STRING,
        confidence DOUBLE,
        colorTemperature STRING,
        colorSaturation STRING,
        colorMood STRING,
        gridType STRING,
        density STRING,
        whitespaceRatio STRING,
        motionPace STRING,
        sophisticationScore DOUBLE,
        playfulnessScore DOUBLE,
        sessionDate STRING,
        domain STRING,
        PRIMARY KEY (id)
      )
    `)

    await this.exec(`
      CREATE NODE TABLE IF NOT EXISTS Technique (
        id STRING,
        techniqueId STRING,
        name STRING,
        category STRING,
        engine STRING,
        triggerMechanism STRING,
        easingFamily STRING,
        propertyStrategy STRING,
        gpuAccelerated BOOLEAN,
        performanceTier STRING,
        PRIMARY KEY (id)
      )
    `)

    await this.exec(`
      CREATE NODE TABLE IF NOT EXISTS Principle (
        id STRING,
        principleId STRING,
        name STRING,
        PRIMARY KEY (id)
      )
    `)

    await this.exec(`
      CREATE NODE TABLE IF NOT EXISTS ArtMovement (
        id STRING,
        movementId STRING,
        name STRING,
        era STRING,
        PRIMARY KEY (id)
      )
    `)

    await this.exec(`
      CREATE NODE TABLE IF NOT EXISTS Quality (
        id STRING,
        qualityId STRING,
        fps DOUBLE,
        droppedFrames INT64,
        longTaskMs DOUBLE,
        slopScore DOUBLE,
        oqScore DOUBLE,
        sessionDate STRING,
        domain STRING,
        PRIMARY KEY (id)
      )
    `)

    await this.exec(`
      CREATE NODE TABLE IF NOT EXISTS Observation (
        id STRING,
        observationId STRING,
        sessionDate STRING,
        domain STRING,
        windowId STRING,
        humanNarration STRING,
        narrationMode STRING,
        keyClaims STRING[],
        attentionArc STRING,
        perceptionEvolution STRING,
        contrastiveIdentity STRING,
        designIntent STRING,
        PRIMARY KEY (id)
      )
    `)

    await this.exec(`
      CREATE NODE TABLE IF NOT EXISTS DescriptionVersion (
        id STRING,
        versionId STRING,
        observationId STRING,
        version INT64,
        text STRING,
        fidelityScore DOUBLE,
        PRIMARY KEY (id)
      )
    `)

    // v4: Knowledge base canonical concept node
    await this.exec(`
      CREATE NODE TABLE IF NOT EXISTS Concept (
        id STRING,
        name STRING,
        tier STRING,
        category STRING,
        source STRING,
        license STRING,
        PRIMARY KEY (id)
      )
    `)

    // ─── Relationship Tables ───

    await this.exec(`
      CREATE REL TABLE IF NOT EXISTS USES_TECHNIQUE (
        FROM Pattern TO Technique,
        confidence DOUBLE
      )
    `)

    await this.exec(`
      CREATE REL TABLE IF NOT EXISTS EVOKES_STYLE (
        FROM Pattern TO Style,
        strength DOUBLE
      )
    `)

    await this.exec(`
      CREATE REL TABLE IF NOT EXISTS TRIGGERS_PRINCIPLE (
        FROM Style TO Principle,
        evidence STRING
      )
    `)

    await this.exec(`
      CREATE REL TABLE IF NOT EXISTS REFERENCES_MOVEMENT (
        FROM Style TO ArtMovement,
        isPrimary BOOLEAN
      )
    `)

    await this.exec(`
      CREATE REL TABLE IF NOT EXISTS CO_OCCURS_WITH (
        FROM Pattern TO Pattern,
        frequency INT64,
        sessionId STRING
      )
    `)

    await this.exec(`
      CREATE REL TABLE IF NOT EXISTS SIMILAR_TO (
        FROM Pattern TO Pattern,
        similarity DOUBLE,
        sharedDimension STRING
      )
    `)

    await this.exec(`
      CREATE REL TABLE IF NOT EXISTS CONTRASTS_WITH (
        FROM Pattern TO Pattern,
        contrastAxis STRING
      )
    `)

    await this.exec(`
      CREATE REL TABLE IF NOT EXISTS HAS_QUALITY (
        FROM Observation TO Quality
      )
    `)

    await this.exec(`
      CREATE REL TABLE IF NOT EXISTS CONTAINS_PATTERN (
        FROM Observation TO Pattern
      )
    `)

    await this.exec(`
      CREATE REL TABLE IF NOT EXISTS CONTAINS_STYLE (
        FROM Observation TO Style
      )
    `)

    await this.exec(`
      CREATE REL TABLE IF NOT EXISTS HUMAN_OBSERVED (
        FROM Observation TO Pattern,
        claim STRING
      )
    `)

    await this.exec(`
      CREATE REL TABLE IF NOT EXISTS VLM_DETECTED (
        FROM Observation TO Pattern,
        confidence DOUBLE
      )
    `)

    await this.exec(`
      CREATE REL TABLE IF NOT EXISTS ALIGNED_ON (
        FROM Observation TO Style,
        patternMatch BOOLEAN,
        styleMatch STRING
      )
    `)

    await this.exec(`
      CREATE REL TABLE IF NOT EXISTS REFINED_FROM (
        FROM DescriptionVersion TO DescriptionVersion
      )
    `)

    // v4: Contrastive edges — what an observation is NOT
    await this.exec(`
      CREATE REL TABLE IF NOT EXISTS NEGATES (
        FROM Observation TO Concept,
        negationType STRING,
        statement STRING,
        source STRING
      )
    `)

    // v4: Concept-to-concept distinction
    await this.exec(`
      CREATE REL TABLE IF NOT EXISTS DISTINGUISHED_FROM (
        FROM Concept TO Concept,
        dimension STRING,
        explanation STRING
      )
    `)

    // v4: Implementation reasoning — how patterns map to techniques
    await this.exec(`
      CREATE REL TABLE IF NOT EXISTS IMPLEMENTABLE_VIA (
        FROM Pattern TO Technique,
        approach STRING,
        tradeoff STRING,
        aestheticFit STRING
      )
    `)

    // v4: Observation linked to KB concepts via comparison engine
    await this.exec(`
      CREATE REL TABLE IF NOT EXISTS RELATES_TO_CONCEPT (
        FROM Observation TO Concept,
        relationship STRING,
        evidence STRING
      )
    `)

    log.info('Graph schema initialized (v4)')
  }

  /**
   * Merge a node by primary key — creates if not exists, updates if exists.
   */
  async mergeNode(table: string, data: Record<string, unknown>): Promise<void> {
    const id = data.id as string
    if (!id) throw new Error(`Node data must include 'id' field for table ${table}`)

    // Exclude 'id' from SET clause — it's the primary key used in MERGE match
    const keys = Object.keys(data).filter((k) => k !== 'id')
    if (keys.length === 0) {
      // Only id provided — just ensure the node exists
      await this.exec(`MERGE (n:${table} {id: $id})`, { id })
      return
    }

    const setClause = keys.map((k) => `n.${k} = $${k}`).join(', ')
    const cypher = `MERGE (n:${table} {id: $id}) SET ${setClause}`

    await this.exec(cypher, data)
  }

  /**
   * Create a relationship between two nodes.
   */
  async createRelationship(
    type: string,
    fromTable: string,
    fromId: string,
    toTable: string,
    toId: string,
    props?: Record<string, unknown>
  ): Promise<void> {
    const propsClause = props
      ? ', ' + Object.keys(props).map((k) => `${k}: $${k}`).join(', ')
      : ''
    const cypher = `
      MATCH (a:${fromTable} {id: $fromId}), (b:${toTable} {id: $toId})
      CREATE (a)-[:${type} {${propsClause ? propsClause.slice(2) : ''}}]->(b)
    `
    const params: Record<string, unknown> = { fromId, toId, ...props }
    await this.exec(cypher, params)
  }

  /**
   * Check if a relationship already exists between two nodes.
   */
  async relationshipExists(
    type: string,
    fromTable: string,
    fromId: string,
    toTable: string,
    toId: string
  ): Promise<boolean> {
    const cypher = `
      MATCH (a:${fromTable} {id: $fromId})-[:${type}]->(b:${toTable} {id: $toId})
      RETURN count(*) AS cnt
    `
    const results = await this.query(cypher, { fromId, toId })
    return results.length > 0 && Number(results[0].cnt) > 0
  }

  /**
   * Execute a raw Cypher query and return results.
   * Uses prepare+execute for parameterized queries, conn.query() for plain statements.
   */
  async query(
    cypher: string,
    params?: Record<string, unknown>
  ): Promise<Record<string, unknown>[]> {
    let result: kuzu.QueryResult

    if (params && Object.keys(params).length > 0) {
      const prepared = await this.conn.prepare(cypher)
      const execResult = await this.conn.execute(prepared, params as Record<string, kuzu.KuzuValue>)
      result = Array.isArray(execResult) ? execResult[0] : execResult
    } else {
      const execResult = await this.conn.query(cypher)
      result = Array.isArray(execResult) ? execResult[0] : execResult
    }

    const rows = await result.getAll()
    result.close()
    return rows as Record<string, unknown>[]
  }

  /**
   * Execute a Cypher statement (no results expected).
   */
  async exec(cypher: string, params?: Record<string, unknown>): Promise<void> {
    let result: kuzu.QueryResult

    if (params && Object.keys(params).length > 0) {
      const prepared = await this.conn.prepare(cypher)
      const execResult = await this.conn.execute(prepared, params as Record<string, kuzu.KuzuValue>)
      result = Array.isArray(execResult) ? execResult[0] : execResult
    } else {
      const execResult = await this.conn.query(cypher)
      result = Array.isArray(execResult) ? execResult[0] : execResult
    }

    result.close()
  }

  /**
   * Get count of nodes in a table.
   */
  async nodeCount(table: string): Promise<number> {
    const results = await this.query(`MATCH (n:${table}) RETURN count(n) AS cnt`)
    return results.length > 0 ? Number(results[0].cnt) : 0
  }

  /**
   * Close the database connection.
   */
  async close(): Promise<void> {
    await this.conn.close()
    await this.db.close()
    log.info('Graph store closed')
  }
}
