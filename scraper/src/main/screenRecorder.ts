import { existsSync, mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { desktopCapturer, screen } from 'electron';
import log from 'electron-log';

export class ScreenRecorder {
  private isRecording = false;
  private captureInterval: NodeJS.Timeout | null = null;
  private framesDir: string | null = null;
  private targetOutputPath: string | null = null;
  private frameCount = 0;
  private frameTimestamps: { frame: number; timestamp: number }[] = [];
  private recordingStartTime = 0;
  private onFrameCountChanged: ((count: number) => void) | null = null;
  private captureLock = false;
  private captureErrorLogged = false;

  setOnFrameCountChanged(callback: (count: number) => void): void {
    this.onFrameCountChanged = callback;
  }

  async start(sitePath: string): Promise<void> {
    log.info('ScreenRecorder.start called');

    if (this.isRecording) {
      throw new Error('Already recording');
    }

    this.targetOutputPath = sitePath;
    this.framesDir = join(sitePath, 'recording', 'raw_frames');

    if (!existsSync(this.framesDir)) {
      mkdirSync(this.framesDir, { recursive: true });
    }

    log.info('Starting frame capture to:', this.framesDir);

    this.frameCount = 0;
    this.frameTimestamps = [];
    this.recordingStartTime = Date.now();
    this.isRecording = true;
    this.captureLock = false;

    // Check permission status before attempting capture (no popup trigger)
    const { systemPreferences } = require('electron');
    if (process.platform === 'darwin') {
      const status = systemPreferences.getMediaAccessStatus('screen');
      if (status !== 'granted') {
        log.warn('Screen recording permission not granted, status:', status);
        // Don't throw — let it try anyway. The frames will be empty but
        // at least we won't block recording of other data (audio, events, etc.)
      }
    }

    // Capture at ~5fps (200ms interval) — balances quality and performance
    // Full-res JPEG capture + write takes ~50-100ms, so 200ms avoids overlap
    this.captureInterval = setInterval(async () => {
      if (!this.isRecording || !this.framesDir || this.captureLock) return;

      this.captureLock = true;
      try {
        this.frameCount++;
        const framePath = `${this.framesDir}/${String(this.frameCount).padStart(5, '0')}.jpg`;
        const timestamp = Date.now();

        const success = await this.captureFrameElectron(framePath);
        if (success) {
          // Frame-drop detector: log gaps > 500ms between successful captures
          if (this.frameTimestamps.length > 0) {
            const lastTs = this.frameTimestamps[this.frameTimestamps.length - 1].timestamp;
            const gapMs = timestamp - lastTs;
            if (gapMs > 500) {
              log.warn(
                `Frame drop detected: ${gapMs}ms gap between frame ${this.frameTimestamps.length} ` +
                `and ${this.frameCount} (at ${(timestamp - this.frameTimestamps[0].timestamp) / 1000}s). ` +
                `Possible main-thread stall or GC pause.`
              );
            }
          }
          this.frameTimestamps.push({ frame: this.frameCount, timestamp });
          this.onFrameCountChanged?.(this.frameCount);
        } else {
          this.frameCount--;
        }

        if (this.frameCount > 0 && this.frameCount % 100 === 0) {
          log.info('Captured', this.frameCount, 'frames');
        }
      } catch (e) {
        if (!this.captureErrorLogged) {
          log.warn('Frame capture error (suppressing further):', e);
          this.captureErrorLogged = true;
        }
        this.frameCount--;
      } finally {
        this.captureLock = false;
      }
    }, 200);

    log.info('Recording started, capturing frames at ~5fps via desktopCapturer');
  }

  private async captureFrameElectron(outputPath: string): Promise<boolean> {
    const primaryDisplay = screen.getPrimaryDisplay();
    const { width, height } = primaryDisplay.size;
    const scaleFactor = primaryDisplay.scaleFactor || 1;

    // Capture at full native resolution for OCR-quality text readability.
    // On Retina displays (2x) this gives the full pixel resolution.
    const captureWidth = Math.round(width * scaleFactor);
    const captureHeight = Math.round(height * scaleFactor);

    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: captureWidth, height: captureHeight },
    });

    if (!sources || sources.length === 0) {
      return false;
    }

    const source = sources[0];
    const thumbnail = source.thumbnail;

    if (thumbnail.isEmpty()) {
      return false;
    }

    // Use JPEG at 95% quality — high enough for OCR text readability
    const jpegBuffer = thumbnail.toJPEG(95);
    writeFileSync(outputPath, jpegBuffer);
    return true;
  }

  async stop(): Promise<string> {
    log.info('Stopping recording, total frames:', this.frameCount);

    if (this.captureInterval) {
      clearInterval(this.captureInterval);
      this.captureInterval = null;
    }

    this.isRecording = false;

    const framesDir = this.framesDir;
    if (!framesDir || !existsSync(framesDir)) {
      throw new Error('No frames captured');
    }

    // Save frame timestamps (in recording/ alongside raw_frames/)
    const recordingDir = join(framesDir, '..');
    const timestampPath = join(recordingDir, 'frame-timestamps.json');
    writeFileSync(timestampPath, JSON.stringify(this.frameTimestamps, null, 2));
    log.info('Saved', this.frameTimestamps.length, 'frame timestamps');

    return framesDir;
  }

  getStatus() {
    return {
      isRecording: this.isRecording,
      outputPath: this.targetOutputPath,
      frameCount: this.frameCount,
      recordingStartTime: this.recordingStartTime
    };
  }

  getFrameTimestamps(): { frame: number; timestamp: number }[] {
    return this.frameTimestamps;
  }

  reset() {
    if (this.captureInterval) {
      clearInterval(this.captureInterval);
      this.captureInterval = null;
    }
    this.isRecording = false;
    this.frameCount = 0;
    this.frameTimestamps = [];
    this.captureLock = false;
  }
}
