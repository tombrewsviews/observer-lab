import { existsSync, mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { spawn, ChildProcess } from 'child_process';
import log from 'electron-log';

// Packaged Electron apps don't inherit shell PATH — ensure homebrew bins are available
const SPAWN_ENV = {
  ...process.env,
  PATH: `/opt/homebrew/bin:/usr/local/bin:${process.env.PATH || '/usr/bin:/bin'}`
};

export class AudioManager {
  private sitePath: string | null = null;
  private audioDir: string | null = null;
  private recProcess: ChildProcess | null = null;
  private isAudioActive = false;
  private recordingStartTime = 0;
  private totalDuration = 0;
  private outputPath: string | null = null;

  startSession(sitePath: string): void {
    this.sitePath = sitePath;
    this.audioDir = join(sitePath, 'recording');
    if (!existsSync(this.audioDir)) {
      mkdirSync(this.audioDir, { recursive: true });
    }
    this.isAudioActive = false;
    this.recordingStartTime = 0;
    this.totalDuration = 0;
    this.outputPath = null;
    log.info('AudioManager session started:', this.audioDir);
  }

  async startRecording(): Promise<boolean> {
    if (!this.audioDir) {
      log.warn('AudioManager: no active session');
      return false;
    }

    this.outputPath = join(this.audioDir, 'narration.wav');
    this.recordingStartTime = Date.now();

    return new Promise((resolve) => {
      // Use rec (sox) to capture from default mic
      // Output: wav at 16kHz mono — Whisper-ready
      // Try common paths since packaged Electron apps don't inherit shell PATH
      const recPaths = ['/opt/homebrew/bin/rec', '/usr/local/bin/rec', 'rec'];
      let recBin = 'rec';
      for (const p of recPaths) {
        try {
          if (require('fs').existsSync(p)) { recBin = p; break; }
        } catch { /* continue */ }
      }

      this.recProcess = spawn(recBin, [
        '-r', '16000',       // 16kHz sample rate
        '-c', '1',           // mono
        '-b', '16',          // 16-bit
        this.outputPath!,
      ], { env: SPAWN_ENV });

      let started = false;

      this.recProcess.stderr?.on('data', (data: Buffer) => {
        const msg = data.toString();
        // rec prints progress to stderr — first output means it started
        if (!started && msg.includes('Input')) {
          started = true;
          this.isAudioActive = true;
          log.info('Audio recording started via rec (sox)');
          resolve(true);
        }
      });

      this.recProcess.on('error', (err) => {
        log.error('rec (sox) failed to start:', err.message);
        this.isAudioActive = false;
        this.recProcess = null;
        resolve(false);
      });

      this.recProcess.on('close', (code) => {
        this.totalDuration = Date.now() - this.recordingStartTime;
        log.info(`rec (sox) exited with code ${code}, duration: ${Math.round(this.totalDuration / 1000)}s`);
        this.isAudioActive = false;
        this.recProcess = null;
      });

      // If rec doesn't output anything in 3s, assume it started (some sox versions are quiet)
      setTimeout(() => {
        if (!started && this.recProcess) {
          started = true;
          this.isAudioActive = true;
          log.info('Audio recording started via rec (assumed)');
          resolve(true);
        }
      }, 3000);
    });
  }

  async stopRecording(): Promise<boolean> {
    if (!this.recProcess) {
      log.info('AudioManager: no recording to stop');
      return false;
    }

    return new Promise((resolve) => {
      const proc = this.recProcess!;

      proc.on('close', () => {
        this.totalDuration = Date.now() - this.recordingStartTime;

        // Write metadata
        if (this.audioDir) {
          writeFileSync(
            join(this.audioDir, 'audio-metadata.json'),
            JSON.stringify({
              duration: this.totalDuration,
              sampleRate: 16000,
              channels: 1,
              format: 'wav',
              startTime: this.recordingStartTime,
              endTime: Date.now()
            }, null, 2)
          );
        }

        log.info(`Audio recording stopped, duration: ${Math.round(this.totalDuration / 1000)}s`);
        resolve(true);
      });

      // Send SIGINT to rec — it finishes writing and exits cleanly
      proc.kill('SIGINT');
    });
  }

  // No longer needed — rec writes a single file, no chunks to concatenate
  async concatenateChunks(): Promise<boolean> {
    if (!this.audioDir) return false;

    const narrationPath = join(this.audioDir, 'narration.wav');
    if (existsSync(narrationPath)) {
      log.info('Audio file ready:', narrationPath);
      return true;
    }

    log.info('No audio file found');
    return false;
  }

  getStatus(): { isAudioActive: boolean; chunkCount: number; lastChunkTime: number; totalDuration: number } {
    return {
      isAudioActive: this.isAudioActive,
      chunkCount: this.isAudioActive ? 1 : 0,
      lastChunkTime: this.isAudioActive ? Date.now() : 0,
      totalDuration: this.totalDuration
    };
  }

  getSitePath(): string | null {
    return this.sitePath;
  }

  reset(): void {
    if (this.recProcess) {
      this.recProcess.kill('SIGINT');
      this.recProcess = null;
    }
    this.sitePath = null;
    this.audioDir = null;
    this.isAudioActive = false;
    this.recordingStartTime = 0;
    this.totalDuration = 0;
    this.outputPath = null;
  }
}
