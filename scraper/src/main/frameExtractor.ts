import { existsSync, mkdirSync, readdirSync, renameSync, unlinkSync } from 'fs';
import { join } from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';
import log from 'electron-log';
import { TimestampedFrame } from './types';

const execAsync = promisify(exec);

// Max width for extracted frames — high enough for OCR text readability
const MAX_FRAME_WIDTH = 2560;

export class FrameExtractor {
  private frameCount = 0;

  async extractFrames(
    videoPath: string,
    outputDir: string,
    intervalS: number = 2,
    eventTimestampsMs?: number[]
  ): Promise<TimestampedFrame[]> {
    if (!existsSync(videoPath)) {
      throw new Error(`Video file not found: ${videoPath}`);
    }

    if (!existsSync(outputDir)) {
      mkdirSync(outputDir, { recursive: true });
    }

    const results: TimestampedFrame[] = [];

    // ── Step 1: Extract interval frames using fps filter + downscale ──
    const fpsValue = 1 / intervalS;
    const tempPattern = join(outputDir, 'tmp_%04d.png');
    // Downscale to max width while maintaining aspect ratio
    const scaleFilter = `fps=${fpsValue},scale='min(${MAX_FRAME_WIDTH},iw)':-2`;
    const intervalCommand = `ffmpeg -i "${videoPath}" -vf "${scaleFilter}" -q:v 2 "${tempPattern}" -y`;

    let tempFiles: string[] = [];
    try {
      log.info(`Extracting interval frames at 1/${intervalS}fps, max width ${MAX_FRAME_WIDTH}px`);
      await execAsync(intervalCommand, { timeout: 120000 });
      tempFiles = readdirSync(outputDir)
        .filter(f => f.startsWith('tmp_') && f.endsWith('.png'))
        .sort();
    } catch (error) {
      log.error('Interval frame extraction failed:', error);
      tempFiles = readdirSync(outputDir)
        .filter(f => f.startsWith('tmp_') && f.endsWith('.png'))
        .sort();
      if (tempFiles.length === 0) {
        throw new Error(`Failed to extract interval frames: ${(error as Error).message}`);
      }
      log.info(`Recovered ${tempFiles.length} interval frames before error`);
    }

    // Rename temp files to timestamp-based names
    const intervalFrameTimestampsMs: number[] = [];
    for (let i = 0; i < tempFiles.length; i++) {
      const timestampMs = Math.round(i * intervalS * 1000);
      intervalFrameTimestampsMs.push(timestampMs);
      const oldPath = join(outputDir, tempFiles[i]);
      const newPath = join(outputDir, `frame_${timestampMs}.png`);
      renameSync(oldPath, newPath);
      results.push({ path: newPath, timestampMs, isEventBoundary: false });
    }

    log.info(`Extracted ${results.length} interval frames`);

    // ── Step 2: Extract event-boundary frames in a SINGLE ffmpeg call ──
    if (eventTimestampsMs && eventTimestampsMs.length > 0) {
      const dedupeThresholdMs = 200;

      // Filter out event timestamps that are too close to existing interval frames
      const uniqueEventTimestamps = eventTimestampsMs.filter(evtMs => {
        return !intervalFrameTimestampsMs.some(
          intervalMs => Math.abs(evtMs - intervalMs) < dedupeThresholdMs
        );
      });

      if (uniqueEventTimestamps.length > 0) {
        // Build a single ffmpeg select filter for all event timestamps
        // select='eq(t,1.5)+eq(t,3.2)+eq(t,5.0)'
        const selectExprs = uniqueEventTimestamps.map(ms => {
          const sec = ms / 1000;
          // Use between to grab the nearest frame within 150ms (safe for 10fps recordings)
          return `between(t,${(sec - 0.15).toFixed(3)},${(sec + 0.15).toFixed(3)})`;
        });

        // Batch extract: one ffmpeg call for ALL event frames
        const selectFilter = selectExprs.join('+');
        const evtPattern = join(outputDir, 'evt_%04d.png');
        const evtCommand = `ffmpeg -i "${videoPath}" -vf "select='${selectFilter}',scale='min(${MAX_FRAME_WIDTH},iw)':-2" -vsync vfr -q:v 2 "${evtPattern}" -y`;

        try {
          log.info(`Batch extracting ${uniqueEventTimestamps.length} event-boundary frames`);
          await execAsync(evtCommand, { timeout: 120000 });

          // Rename extracted event frames to timestamp-based names
          const evtFiles = readdirSync(outputDir)
            .filter(f => f.startsWith('evt_') && f.endsWith('.png'))
            .sort();

          for (let i = 0; i < Math.min(evtFiles.length, uniqueEventTimestamps.length); i++) {
            const evtMs = uniqueEventTimestamps[i];
            const oldPath = join(outputDir, evtFiles[i]);
            const newPath = join(outputDir, `frame_${evtMs}_evt.png`);
            renameSync(oldPath, newPath);
            results.push({ path: newPath, timestampMs: evtMs, isEventBoundary: true });
          }

          log.info(`Extracted ${evtFiles.length} event-boundary frames`);
        } catch (error) {
          log.error('Batch event frame extraction failed:', error);
          // Clean up any partial event frames
          try {
            readdirSync(outputDir)
              .filter(f => f.startsWith('evt_'))
              .forEach(f => { try { unlinkSync(join(outputDir, f)); } catch {} });
          } catch {}
        }
      }

      // For event timestamps near interval frames, replace interval with event boundary marker
      for (const evtMs of eventTimestampsMs) {
        const nearbyInterval = intervalFrameTimestampsMs.find(
          intervalMs => Math.abs(evtMs - intervalMs) < dedupeThresholdMs
        );
        if (nearbyInterval !== undefined) {
          const existingResult = results.find(r => r.timestampMs === nearbyInterval);
          if (existingResult) {
            existingResult.isEventBoundary = true;
          }
        }
      }
    }

    // Sort by timestamp
    results.sort((a, b) => a.timestampMs - b.timestampMs);

    this.frameCount = results.length;
    log.info(`Total frames extracted: ${this.frameCount}`);

    return results;
  }

  getFrameCount(): number {
    return this.frameCount;
  }

  resetCount(): void {
    this.frameCount = 0;
  }
}
