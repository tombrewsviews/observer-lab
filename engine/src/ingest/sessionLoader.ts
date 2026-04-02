import * as fs from 'node:fs'
import * as path from 'node:path'
import { createLogger } from '../util/logger.js'
import type { SessionData, SessionMetadata } from '../types/catalog.js'
import {
  patternCatalogEntrySchema,
  styleCatalogEntrySchema,
  qualityCatalogEntrySchema,
  eventCatalogEntrySchema,
  alignmentRecordSchema,
  sessionMetadataSchema,
} from './catalogValidator.js'

const log = createLogger('sessionLoader')

/**
 * Load and validate a session's catalogs + alignment from disk.
 * Session path format: {outputDir}/{YYYY-MM-DD}/{domain}/
 */
export function loadSession(sessionPath: string): SessionData {
  if (!fs.existsSync(sessionPath)) {
    throw new Error(`Session path does not exist: ${sessionPath}`)
  }

  const { sessionDate, domain } = extractSessionInfo(sessionPath)

  // Load metadata if available
  const metadata = loadMetadata(sessionPath)

  // Load and validate catalogs
  const patterns = loadAndValidateArray(
    path.join(sessionPath, 'catalogs', 'patterns.json'),
    patternCatalogEntrySchema,
    'patterns'
  )

  const styles = loadAndValidateArray(
    path.join(sessionPath, 'catalogs', 'styles.json'),
    styleCatalogEntrySchema,
    'styles'
  )

  const quality = loadAndValidateArray(
    path.join(sessionPath, 'catalogs', 'quality.json'),
    qualityCatalogEntrySchema,
    'quality'
  )

  const events = loadAndValidateArray(
    path.join(sessionPath, 'catalogs', 'events.json'),
    eventCatalogEntrySchema,
    'events'
  )

  // Load alignment records
  const alignments = loadAndValidateArray(
    path.join(sessionPath, 'alignment', 'alignment.json'),
    alignmentRecordSchema,
    'alignments'
  )

  log.info(
    {
      sessionDate,
      domain,
      patterns: patterns.length,
      styles: styles.length,
      quality: quality.length,
      events: events.length,
      alignments: alignments.length,
    },
    'Session loaded'
  )

  return {
    sessionDate,
    domain,
    sessionPath,
    metadata: metadata ?? undefined,
    catalogs: { patterns, styles, quality, events },
    alignments,
  }
}

/**
 * Discover all sessions under a date folder or output directory.
 * Looks for directories containing catalogs/ subdirectory.
 */
export function discoverSessions(basePath: string): string[] {
  const sessions: string[] = []

  if (!fs.existsSync(basePath)) {
    return sessions
  }

  // Check if basePath is itself a session directory
  if (fs.existsSync(path.join(basePath, 'catalogs'))) {
    sessions.push(basePath)
    return sessions
  }

  // Scan for date folders (YYYY-MM-DD) containing domain folders
  const entries = fs.readdirSync(basePath, { withFileTypes: true })
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const entryPath = path.join(basePath, entry.name)

    // Could be a date folder containing domain folders
    if (fs.existsSync(path.join(entryPath, 'catalogs'))) {
      sessions.push(entryPath)
    } else {
      // Scan one level deeper for domain folders
      const subEntries = fs.readdirSync(entryPath, { withFileTypes: true })
      for (const sub of subEntries) {
        if (!sub.isDirectory()) continue
        const subPath = path.join(entryPath, sub.name)
        if (fs.existsSync(path.join(subPath, 'catalogs'))) {
          sessions.push(subPath)
        }
      }
    }
  }

  return sessions
}

// ─── Helpers ───

function extractSessionInfo(sessionPath: string): {
  sessionDate: string
  domain: string
} {
  const parts = sessionPath.replace(/\/$/, '').split(path.sep)

  // Try to extract date and domain from path structure: .../YYYY-MM-DD/domain/
  const datePattern = /^\d{4}-\d{2}-\d{2}$/
  let sessionDate = 'unknown'
  let domain = 'unknown'

  for (let i = parts.length - 1; i >= 0; i--) {
    if (datePattern.test(parts[i])) {
      sessionDate = parts[i]
      if (i + 1 < parts.length) {
        domain = parts[i + 1]
      }
      break
    }
  }

  // Fallback: use the last directory component as domain
  if (domain === 'unknown' && parts.length > 0) {
    domain = parts[parts.length - 1]
  }

  return { sessionDate, domain }
}

function loadMetadata(sessionPath: string): SessionMetadata | null {
  const metadataPath = path.join(sessionPath, 'metadata.json')
  if (!fs.existsSync(metadataPath)) {
    return null
  }

  try {
    const raw = JSON.parse(fs.readFileSync(metadataPath, 'utf-8'))
    return sessionMetadataSchema.parse(raw) as SessionMetadata
  } catch (err) {
    log.warn({ err, path: metadataPath }, 'Failed to parse metadata.json, continuing without')
    return null
  }
}

function loadAndValidateArray<T>(
  filePath: string,
  schema: { parse: (data: unknown) => T },
  label: string
): T[] {
  if (!fs.existsSync(filePath)) {
    log.warn({ filePath, label }, 'Catalog file not found, using empty array')
    return []
  }

  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8'))
    const data = Array.isArray(raw) ? raw : []

    const validated: T[] = []
    for (let i = 0; i < data.length; i++) {
      try {
        validated.push(schema.parse(data[i]))
      } catch (err) {
        log.warn(
          { label, index: i, err },
          `Validation failed for ${label}[${i}], skipping entry`
        )
      }
    }

    return validated
  } catch (err) {
    log.error({ filePath, label, err }, 'Failed to read catalog file')
    return []
  }
}
