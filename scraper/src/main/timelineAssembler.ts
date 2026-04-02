// src/main/timelineAssembler.ts
import * as path from 'path'
import log from 'electron-log'
import {
  TimestampedFrame,
  BrowserEvent,
  TranscriptSegment,
  TimelineWindow,
  CursorState,
  ScrollState,
  PerformanceMetrics,
  NetworkEvent,
} from './types'

export class TimelineAssembler {
  private windowDurationS: number

  constructor(windowDurationS = 2) {
    this.windowDurationS = windowDurationS
  }

  assemble(
    frames: TimestampedFrame[],
    events: BrowserEvent[],
    transcript: TranscriptSegment[],
    sessionPath?: string
  ): TimelineWindow[] {
    if (frames.length === 0) {
      log.warn('No frames to assemble into timeline')
      return []
    }

    // Determine total duration
    const lastFrameTime = frames[frames.length - 1]?.timestampMs / 1000 || 0
    const lastEventTime = events.length > 0 ? events[events.length - 1].t : 0
    const totalDurationS = Math.max(lastFrameTime, lastEventTime)

    const windowCount = Math.ceil(totalDurationS / this.windowDurationS)
    const windows: TimelineWindow[] = []
    let isSkippableCount = 0

    // ── Single-pass merge using cursors into sorted arrays ──
    // Instead of filtering entire arrays per window (O(n*m)),
    // advance cursors through pre-sorted data (O(n+m))
    let frameIdx = 0
    let eventIdx = 0
    let transcriptIdx = 0

    for (let i = 0; i < windowCount; i++) {
      const startS = i * this.windowDurationS
      const endS = startS + this.windowDurationS
      const midpointS = startS + this.windowDurationS / 2
      const windowId = `w_${String(i).padStart(4, '0')}`

      // Collect frames in window using cursor
      const windowFrames: TimestampedFrame[] = []
      while (frameIdx < frames.length && frames[frameIdx].timestampMs / 1000 < endS) {
        if (frames[frameIdx].timestampMs / 1000 >= startS) {
          windowFrames.push(frames[frameIdx])
        }
        frameIdx++
      }
      // Reset cursor if next window might include frames we passed
      // (only needed if frames aren't strictly increasing, which they are after sort)

      // Peek back if we overshot — frames are sorted, so safe to just save position
      // Actually: we need to NOT advance past this window. Fix: use a lookahead approach
      // Reset: let each window start from where the previous left off in the sorted array
      // But frames belonging to window i have tS >= startS && tS < endS
      // Since windows are contiguous, frame at frameIdx has tS >= endS = next window's startS
      // So the cursor naturally advances — no reset needed!

      // Collect events in window
      const windowEvents: BrowserEvent[] = []
      // Save event start position for this window
      const eventStart = eventIdx
      while (eventIdx < events.length && events[eventIdx].t < endS) {
        if (events[eventIdx].t >= startS) {
          windowEvents.push(events[eventIdx])
        }
        eventIdx++
      }

      // Collect narration overlapping this window
      const { narration: windowNarration, nextIdx } = this.findNarrationCursor(
        transcript,
        transcriptIdx,
        startS,
        endS
      )
      transcriptIdx = nextIdx

      // Select representative frame
      const representative = this.selectRepresentativeFrame(windowFrames, midpointS)

      // Extract states from events
      const cursor = this.extractCursorState(windowEvents)
      const scroll = this.extractScrollState(windowEvents)
      const activeAnimations = windowEvents.filter(
        (e) => e.type === 'animation_start' || e.type === 'animation_end'
      )
      const network = this.extractNetworkEvents(windowEvents)
      const performance = this.extractPerformance(windowEvents)

      // DevTools state — find last devtools event
      let devtoolsVisible = false
      let devtoolsPanel: string | null = null
      for (let j = windowEvents.length - 1; j >= 0; j--) {
        if (windowEvents[j].type === 'devtools_opened' || windowEvents[j].type === 'devtools_closed') {
          devtoolsVisible = windowEvents[j].type === 'devtools_opened'
          devtoolsPanel = devtoolsVisible ? (windowEvents[j] as any).panel || null : null
          break
        }
      }

      // Store paths relative to session root when sessionPath is provided
      const toRelative = (p: string): string =>
        sessionPath && p ? path.relative(sessionPath, p) : p

      const isSkippable = windowFrames.length === 0
      if (isSkippable) isSkippableCount++

      windows.push({
        windowId,
        timeRangeS: [startS, endS],
        representativeFrame: representative ? toRelative(representative.path) : '',
        frameFiles: windowFrames.map((f) => toRelative(f.path)),
        narration: windowNarration,
        cursor,
        scroll,
        activeAnimations,
        network,
        performance,
        devtoolsVisible,
        devtoolsPanel,
        skippable: isSkippable || undefined,
      })
    }

    // Mark narration uniqueness — consecutive windows sharing identical text
    // get isUniqueSegment: false so alignment can down-weight them
    let prevNarrationText = ''
    for (const w of windows) {
      if (w.narration) {
        w.narration.isUniqueSegment = w.narration.text !== prevNarrationText
        prevNarrationText = w.narration.text
      }
    }

    if (isSkippableCount > 0) {
      log.info(`Timeline: ${windows.length} windows, ${isSkippableCount} skippable (no frames)`)
    }

    return windows
  }

  private selectRepresentativeFrame(
    frames: TimestampedFrame[],
    midpointS: number
  ): TimestampedFrame | undefined {
    if (frames.length === 0) return undefined
    if (frames.length === 1) return frames[0]

    // Prefer event-boundary frames
    const eventFrames = frames.filter((f) => f.isEventBoundary)
    if (eventFrames.length === 1) return eventFrames[0]

    // Among candidates, pick closest to midpoint
    const candidates = eventFrames.length > 0 ? eventFrames : frames
    let closest = candidates[0]
    let closestDist = Math.abs(closest.timestampMs / 1000 - midpointS)

    for (let i = 1; i < candidates.length; i++) {
      const dist = Math.abs(candidates[i].timestampMs / 1000 - midpointS)
      if (dist < closestDist) {
        closest = candidates[i]
        closestDist = dist
      }
    }

    return closest
  }

  private findNarrationCursor(
    transcript: TranscriptSegment[],
    startIdx: number,
    startS: number,
    endS: number
  ): { narration: TimelineWindow['narration'] | undefined; nextIdx: number } {
    // Find overlapping segments using cursor — transcript is sorted by start time
    const overlapping: TranscriptSegment[] = []
    let firstOverlapIdx = startIdx

    // Advance cursor past segments that ended before this window
    while (firstOverlapIdx < transcript.length && transcript[firstOverlapIdx].end <= startS) {
      firstOverlapIdx++
    }

    for (let i = firstOverlapIdx; i < transcript.length; i++) {
      if (transcript[i].start >= endS) break
      if (transcript[i].end > startS) {
        overlapping.push(transcript[i])
      }
    }

    if (overlapping.length === 0) {
      return { narration: undefined, nextIdx: firstOverlapIdx }
    }

    const text = overlapping.map((s) => s.text).join(' ')
    const wordTimestamps = overlapping.flatMap((s) => s.words || [])

    return {
      narration: {
        text,
        mode: null,
        wordTimestamps,
      },
      nextIdx: firstOverlapIdx,
    }
  }

  private extractCursorState(events: BrowserEvent[]): CursorState | undefined {
    // Find last cursor event (reverse scan)
    for (let i = events.length - 1; i >= 0; i--) {
      if (events[i].type === 'cursor') {
        const last = events[i] as any
        return {
          x: last.x,
          y: last.y,
          element: last.element_selector,
          elementType: last.element_tag,
          boundingBox: last.element_dimensions,
        }
      }
    }
    return undefined
  }

  private extractScrollState(events: BrowserEvent[]): ScrollState | undefined {
    for (let i = events.length - 1; i >= 0; i--) {
      if (events[i].type === 'scroll') {
        const last = events[i] as any
        return {
          y: last.scroll_y,
          velocity: last.scroll_velocity_px_s || 0,
          direction: last.direction || 'down',
          maxY: last.scroll_max_y,
          viewportProgress: last.viewport_progress,
        }
      }
    }
    return undefined
  }

  private extractNetworkEvents(events: BrowserEvent[]): NetworkEvent[] {
    const result: NetworkEvent[] = []
    for (const e of events) {
      if (e.type === 'resource_load') {
        const ev = e as any
        result.push({
          type: ev.resource_type,
          sizeKb: ev.size_kb,
          format: ev.format,
          trigger: ev.trigger,
          loadTimeMs: ev.load_time_ms,
        })
      }
    }
    return result
  }

  private extractPerformance(events: BrowserEvent[]): PerformanceMetrics {
    for (let i = events.length - 1; i >= 0; i--) {
      if (events[i].type === 'performance_marker') {
        const last = events[i] as any
        return {
          fps: last.fps || 60,
          droppedFrames: last.dropped_frames || 0,
          longTaskMs: last.long_task_ms || 0,
        }
      }
    }
    return { fps: 60, droppedFrames: 0, longTaskMs: 0 }
  }
}
