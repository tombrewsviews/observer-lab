/**
 * Quick integration test for the Training Data Compiler.
 * Run with: npx tsx scripts/test-training-compiler.ts
 */
import * as path from 'path'
import * as fs from 'fs'
import { compileTrainingData } from '../src/training'

const SESSION_BASE = '/Users/parandykt/ScraperOutput/2026-03-30'
const OUTPUT_DIR = '/tmp/training-compiler-test'
const TAXONOMY_DIR = path.join(__dirname, '..', 'src', 'training', 'taxonomy')

async function main() {
  console.log('=== Training Data Compiler Integration Test ===\n')

  // Discover all sessions that have completed pipeline (have catalogs)
  const sessionDirs = fs.readdirSync(SESSION_BASE)
    .map((name) => path.join(SESSION_BASE, name))
    .filter((dir) => {
      try {
        return fs.statSync(dir).isDirectory() &&
          fs.existsSync(path.join(dir, 'catalogs', 'patterns.json'))
      } catch { return false }
    })

  if (sessionDirs.length === 0) {
    console.error('No sessions with completed pipeline found at', SESSION_BASE)
    console.error('Run the pipeline on captured sessions first.')
    process.exit(1)
  }

  console.log(`Found ${sessionDirs.length} session(s):`)
  for (const dir of sessionDirs) {
    console.log(`  - ${path.basename(dir)}`)
  }
  console.log(`Output: ${OUTPUT_DIR}`)
  console.log(`Taxonomy: ${TAXONOMY_DIR}\n`)

  try {
    await compileTrainingData({
      sessionPaths: sessionDirs,
      taxonomyDir: TAXONOMY_DIR,
      outputDir: OUTPUT_DIR,
      formats: ['sft', 'dpo', 'contrastive'],
      clusteringThreshold: 0.75,
      classificationThreshold: 0.6,
      minClusterSize: 2,
    })

    console.log('\n=== Checking output files ===')
    const files = fs.readdirSync(OUTPUT_DIR)
    for (const file of files) {
      const stat = fs.statSync(path.join(OUTPUT_DIR, file))
      const content = fs.readFileSync(path.join(OUTPUT_DIR, file), 'utf-8')
      const lines = content.trim().split('\n').filter(Boolean)
      console.log(`  ${file}: ${stat.size} bytes, ${lines.length} records`)
    }

    console.log('\n=== TEST PASSED ===')
  } catch (err) {
    console.error('\n=== TEST FAILED ===')
    console.error(err)
    process.exit(1)
  }
}

main()
