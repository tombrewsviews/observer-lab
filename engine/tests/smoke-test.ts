/**
 * Smoke test: validates the full engine pipeline against realistic fixture data.
 *
 * Run with: npx tsx tests/smoke-test.ts
 *
 * Tests:
 * 1. Session loading + Zod validation
 * 2. OQ score computation
 * 3. Graph ingestion (KuzuDB)
 * 4. Graph queries
 * 5. Training pair generation
 * 6. Dataset export (JSONL)
 */

import * as fs from 'node:fs'
import * as path from 'node:path'
import * as os from 'node:os'
import { loadSession } from '../src/ingest/sessionLoader.js'
import { computeOQScore } from '../src/scoring/oqScorer.js'
import { GraphStore } from '../src/graph/graphStore.js'
import { GraphBuilder } from '../src/graph/graphBuilder.js'
import { GraphQuery } from '../src/graph/graphQuery.js'
import { TrainingSetGenerator } from '../src/training/trainingSetGenerator.js'
import { exportDataset } from '../src/training/datasetExporter.js'

const FIXTURE_PATH = path.resolve(import.meta.dirname!, 'fixtures/session-rich')

let passed = 0
let failed = 0

function assert(condition: boolean, label: string, detail?: string) {
  if (condition) {
    console.log(`  ✓ ${label}`)
    passed++
  } else {
    console.error(`  ✗ ${label}${detail ? ': ' + detail : ''}`)
    failed++
  }
}

async function main() {
  console.log('═══════════════════════════════════════════')
  console.log(' Observer Engine Smoke Test')
  console.log('═══════════════════════════════════════════\n')

  // ─── 1. Session Loading ───
  console.log('1. Session Loading + Validation')
  const session = loadSession(FIXTURE_PATH)

  assert(session.catalogs.patterns.length === 2, '2 patterns loaded')
  assert(session.catalogs.styles.length === 2, '2 styles loaded')
  assert(session.catalogs.quality.length === 2, '2 quality entries loaded')
  assert(session.catalogs.events.length === 2, '2 event entries loaded')
  assert(session.alignments.length === 2, '2 alignment records loaded')
  assert(session.domain !== 'unknown', `Domain extracted: ${session.domain}`)

  // Validate type shapes survived Zod
  const p = session.catalogs.patterns[0]
  assert(p.patternId === 'scroll-reveal-stagger-001', 'Pattern ID preserved')
  assert(p.classification.tags.length === 4, 'Pattern tags array preserved')
  assert(
    Object.keys(p.techniqueAnalysis).length > 0,
    'Technique analysis preserved'
  )

  const s = session.catalogs.styles[0]
  assert(s.styleFactual.primaryMovement === 'Swiss Modernism', 'Style movement preserved')
  assert(s.perceptualProfile?.dominantPrinciple === 'grouping', 'Perceptual profile preserved')
  assert(s.vocabularyProfile?.slopScore === 0.12, 'Vocabulary profile preserved')

  const a = session.alignments[0]
  assert(a.human.keyClaims.length === 5, 'Alignment claims preserved')
  assert(a.alignment.styleMatch === 'full', 'Alignment style match preserved')

  // ─── 2. OQ Scoring ───
  console.log('\n2. OQ Score Computation')
  const oq1 = computeOQScore(session, 'w_001')
  assert(oq1.total > 0 && oq1.total <= 100, `Window w_001 OQ: ${oq1.total}/100`)
  assert(oq1.breakdown.layerCoverage > 0, `  layerCoverage: ${oq1.breakdown.layerCoverage}`)
  assert(oq1.breakdown.specificity > 0, `  specificity: ${oq1.breakdown.specificity}`)
  assert(oq1.breakdown.humanDepth > 0, `  humanDepth: ${oq1.breakdown.humanDepth}`)
  assert(oq1.breakdown.perceptualRichness > 0, `  perceptualRichness: ${oq1.breakdown.perceptualRichness}`)

  const oq4 = computeOQScore(session, 'w_004')
  assert(oq4.total > 0, `Window w_004 OQ: ${oq4.total}/100`)

  // Higher-quality window should have higher OQ
  assert(oq1.total >= oq4.total, `w_001 (${oq1.total}) >= w_004 (${oq4.total})`)

  // ─── 3. Graph Ingestion ───
  console.log('\n3. Graph Ingestion (KuzuDB)')
  const tmpDb = path.join(os.tmpdir(), `observer-test-${Date.now()}`)
  const store = new GraphStore(tmpDb)
  await store.init()

  const builder = new GraphBuilder(store)
  const report = await builder.ingestSession(session)

  assert(report.nodesCreated.Pattern === 2, `${report.nodesCreated.Pattern} Pattern nodes`)
  assert(report.nodesCreated.Style === 2, `${report.nodesCreated.Style} Style nodes`)
  assert(report.nodesCreated.Technique === 2, `${report.nodesCreated.Technique} Technique nodes`)
  assert(report.nodesCreated.Observation === 2, `${report.nodesCreated.Observation} Observation nodes`)
  assert((report.nodesCreated.ArtMovement ?? 0) >= 2, `${report.nodesCreated.ArtMovement} ArtMovement nodes`)
  assert((report.edgesCreated.USES_TECHNIQUE ?? 0) === 2, `${report.edgesCreated.USES_TECHNIQUE} USES_TECHNIQUE edges`)
  assert((report.edgesCreated.CO_OCCURS_WITH ?? 0) >= 1, `${report.edgesCreated.CO_OCCURS_WITH} CO_OCCURS_WITH edges`)
  assert(report.durationMs > 0, `Ingestion took ${report.durationMs}ms`)

  // ─── 4. Graph Queries ───
  console.log('\n4. Graph Queries')
  const query = new GraphQuery(store)

  const stats = await query.getSessionStats()
  assert(stats.Pattern === 2, `Graph has ${stats.Pattern} patterns`)
  assert(stats.Style === 2, `Graph has ${stats.Style} styles`)
  assert(stats.Observation === 2, `Graph has ${stats.Observation} observations`)
  assert(stats.avgOQScore > 0, `Average OQ: ${stats.avgOQScore}`)

  const byTechnique = await query.getPatternsByTechnique('css_transition')
  assert(byTechnique.length >= 1, `Found ${byTechnique.length} patterns using css_transition`)

  const byMovement = await query.getStylesByMovement('Swiss Modernism')
  assert(byMovement.length >= 1, `Found ${byMovement.length} styles referencing Swiss Modernism`)

  const highOQ = await query.getObservationsWithHighOQ(40)
  assert(highOQ.length >= 1, `Found ${highOQ.length} high-OQ observations`)

  // ─── 5. Training Pair Generation ───
  console.log('\n5. Training Pair Generation')
  const generator = new TrainingSetGenerator(query)

  const patternPairs = await generator.generate('pattern-coder')
  assert(patternPairs.length >= 1, `Generated ${patternPairs.length} pattern-coder pairs`)
  if (patternPairs.length > 0) {
    const first = patternPairs[0].pair as { instruction: string; input: string; output: string }
    assert(!!first.instruction, `  Has instruction: "${first.instruction.slice(0, 50)}..."`)
    assert(!!first.output, `  Has output: "${first.output.slice(0, 50)}..."`)
  }

  const intentPairs = await generator.generate('intent-interpreter', 0) // low threshold for test
  assert(intentPairs.length >= 1, `Generated ${intentPairs.length} intent-interpreter pairs`)
  if (intentPairs.length > 0) {
    const first = intentPairs[0].pair as { conversations: { from: string; value: string }[] }
    assert(first.conversations.length === 2, '  ShareGPT has 2 turns')
    assert(first.conversations[0].from === 'human', '  First turn is human')
    assert(first.conversations[1].from === 'gpt', '  Second turn is gpt')
  }

  // ─── 6. Dataset Export ───
  console.log('\n6. Dataset Export')
  const exportDir = path.join(os.tmpdir(), `observer-export-${Date.now()}`)
  const exportResult = exportDataset(patternPairs, {
    outputDir: exportDir,
    model: 'pattern-coder',
    trainSplitRatio: 0.8,
    minOqScore: 0,
    stratifyBy: ['artMovement'],
  })

  assert(exportResult.trainCount > 0, `Exported ${exportResult.trainCount} train pairs`)
  assert(fs.existsSync(exportResult.trainPath), `Train file exists: ${exportResult.trainPath}`)

  // Verify JSONL format
  if (fs.existsSync(exportResult.trainPath)) {
    const lines = fs.readFileSync(exportResult.trainPath, 'utf-8').trim().split('\n')
    const firstLine = JSON.parse(lines[0])
    assert(!!firstLine.instruction, 'JSONL contains valid Alpaca format')
  }

  // ─── Cleanup ───
  await store.close()
  fs.rmSync(tmpDb, { recursive: true, force: true })
  fs.rmSync(exportDir, { recursive: true, force: true })

  // ─── Summary ───
  console.log('\n═══════════════════════════════════════════')
  console.log(` Results: ${passed} passed, ${failed} failed`)
  console.log('═══════════════════════════════════════════')

  if (failed > 0) process.exit(1)
}

main().catch((err) => {
  console.error('Smoke test crashed:', err)
  process.exit(1)
})
