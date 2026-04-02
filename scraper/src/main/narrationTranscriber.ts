// src/main/narrationTranscriber.ts
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import { exec, spawn } from 'child_process';
import { promisify } from 'util';
import log from 'electron-log';

// Packaged Electron apps don't inherit shell PATH
const EXEC_ENV = {
  ...process.env,
  PATH: `/opt/homebrew/bin:/usr/local/bin:${process.env.PATH || '/usr/bin:/bin'}`
};
const execAsync = (cmd: string, opts?: any) => promisify(exec)(cmd, { env: EXEC_ENV, ...opts });

interface WhisperSegment {
  id: number;
  start: number;
  end: number;
  text: string;
  words?: { word: string; start: number; end: number; probability: number }[];
}

interface TranscriptOutput {
  model: string;
  language: string;
  duration_s: number;
  segments: WhisperSegment[];
  filtered_count: number;
}

export class NarrationTranscriber {
  async transcribe(sitePath: string): Promise<'complete' | 'skipped' | 'failed'> {
    const audioPath = join(sitePath, 'recording', 'narration.wav');
    const narrationDir = join(sitePath, 'transcript');

    if (!existsSync(audioPath)) {
      log.info('No narration audio found, skipping transcription');
      return 'skipped';
    }

    if (!existsSync(narrationDir)) {
      mkdirSync(narrationDir, { recursive: true });
    }

    // Detect available Whisper implementation
    const whisperTool = await this.detectWhisperTool();
    if (!whisperTool) {
      log.error('No Whisper tool found (tried mlx_whisper, whisper-cpp)');
      return 'failed';
    }

    log.info('Transcribing with:', whisperTool);

    try {
      let rawTranscript: any;

      if (whisperTool === 'whisper-cli') {
        rawTranscript = await this.runWhisperCli(audioPath, narrationDir);
      } else if (whisperTool === 'mlx_whisper') {
        rawTranscript = await this.runMlxWhisper(audioPath, narrationDir);
      } else {
        rawTranscript = await this.runWhisperPython(audioPath, narrationDir);
      }

      if (!rawTranscript || !rawTranscript.segments) {
        log.error('Whisper produced no output');
        return 'failed';
      }

      // Save raw transcript
      writeFileSync(
        join(narrationDir, 'transcript-raw.json'),
        JSON.stringify(rawTranscript, null, 2)
      );

      // Filter hallucinations and noise
      const filtered = this.filterTranscript(rawTranscript);

      // Write final transcript
      writeFileSync(
        join(narrationDir, 'transcript.json'),
        JSON.stringify(filtered, null, 2)
      );

      log.info(`Transcription complete: ${filtered.segments.length} segments (${filtered.filtered_count} filtered out)`);
      return 'complete';
    } catch (error) {
      log.error('Transcription failed:', error);
      return 'failed';
    }
  }

  private async detectWhisperTool(): Promise<'whisper-cli' | 'whisper' | 'mlx_whisper' | null> {
    // Check in order of preference
    const candidates = [
      { cmd: 'whisper-cli', name: 'whisper-cli' as const },   // whisper.cpp via homebrew
      { cmd: 'whisper', name: 'whisper' as const },            // openai-whisper pip package
      { cmd: 'mlx_whisper', name: 'mlx_whisper' as const },   // mlx-whisper pip package
    ];
    for (const { cmd, name } of candidates) {
      try {
        await execAsync(`which ${cmd}`);
        log.info(`Found Whisper tool: ${name}`);
        return name;
      } catch { /* not found */ }
    }
    return null;
  }

  private async runMlxWhisper(audioPath: string, outputDir: string): Promise<any> {
    const cmd = [
      'mlx_whisper',
      '--model', 'mlx-community/whisper-large-v3-mlx',
      '--language', 'en',
      '--output-format', 'json',
      '--word_timestamps', 'True',
      '--output_dir', outputDir,
      audioPath
    ].join(' ');

    log.info('Running:', cmd);
    const { stdout, stderr } = await execAsync(cmd, {
      maxBuffer: 50 * 1024 * 1024,
      timeout: 600000 // 10 minute timeout
    });

    if (stderr) log.info('Whisper stderr:', stderr.slice(0, 500));

    // mlx_whisper writes output to {outputDir}/{inputFilename}.json
    const outputPath = join(outputDir, 'narration.json');
    if (existsSync(outputPath)) {
      return JSON.parse(readFileSync(outputPath, 'utf-8'));
    }

    // Try parsing stdout as fallback
    try {
      return JSON.parse(stdout);
    } catch {
      log.error('Could not find Whisper output at', outputPath);
      return null;
    }
  }

  private async runWhisperCli(audioPath: string, outputDir: string): Promise<any> {
    // whisper-cli is the whisper.cpp binary from homebrew
    // Find model file
    const modelPaths = [
      join(process.env.HOME || '', '.cache', 'whisper', 'ggml-large-v3.bin'),
      join(process.env.HOME || '', '.cache', 'whisper', 'ggml-base.en.bin'),
      join(process.env.HOME || '', '.cache', 'whisper', 'ggml-base.bin'),
      join(process.env.HOME || '', 'LLM Models', 'ggml-large-v3.bin'),
      '/opt/homebrew/share/whisper-cpp/for-tests-ggml-tiny.bin',
    ];
    let modelPath = '';
    for (const mp of modelPaths) {
      if (existsSync(mp)) { modelPath = mp; break; }
    }

    if (!modelPath) {
      log.warn('No whisper model found, trying without -m flag');
    }

    const outputBase = join(outputDir, 'transcript');
    const args = [
      ...(modelPath ? ['-m', modelPath] : []),
      '-f', audioPath,
      '-oj',               // output JSON
      '-of', outputBase,   // output file prefix
      '-l', 'en',          // language
    ];

    const cmd = `whisper-cli ${args.map(a => `"${a}"`).join(' ')}`;
    log.info('Running:', cmd);

    await execAsync(cmd, { maxBuffer: 50 * 1024 * 1024, timeout: 600000 });

    // whisper-cli outputs to {outputBase}.json
    const outputPath = outputBase + '.json';
    if (existsSync(outputPath)) {
      const raw = JSON.parse(readFileSync(outputPath, 'utf-8'));
      return this.normalizeWhisperCliOutput(raw);
    }

    log.error('whisper-cli output not found at', outputPath);
    return null;
  }

  /**
   * Normalize whisper-cli (whisper.cpp) output format to match the expected
   * {segments: [{start, end, text, words?}]} format used by mlx_whisper/openai-whisper.
   *
   * whisper-cli outputs: {transcription: [{timestamps, offsets: {from, to}, text}]}
   * where offsets are in milliseconds.
   */
  private normalizeWhisperCliOutput(raw: any): any {
    if (raw.segments) return raw; // Already in expected format

    if (!raw.transcription) return raw;

    const segments = raw.transcription.map((entry: any, i: number) => ({
      id: i,
      start: (entry.offsets?.from ?? 0) / 1000,
      end: (entry.offsets?.to ?? 0) / 1000,
      text: (entry.text || '').trim(),
      words: entry.tokens?.map((tok: any) => ({
        word: tok.text || '',
        start: (tok.offsets?.from ?? 0) / 1000,
        end: (tok.offsets?.to ?? 0) / 1000,
        probability: tok.p ?? undefined,
      })) || [],
    }));

    return {
      model: raw.model?.type || 'whisper-cpp',
      language: raw.result?.language || raw.params?.language || 'en',
      duration: segments.length > 0 ? segments[segments.length - 1].end : 0,
      segments,
    };
  }

  private async runWhisperPython(audioPath: string, outputDir: string): Promise<any> {
    // OpenAI whisper Python package
    const cmd = `whisper "${audioPath}" --model base --language en --output_format json --output_dir "${outputDir}"`;
    log.info('Running:', cmd);

    await execAsync(cmd, { maxBuffer: 50 * 1024 * 1024, timeout: 600000 });

    // whisper outputs to {outputDir}/{filename}.json
    const outputPath = join(outputDir, 'narration.json');
    if (existsSync(outputPath)) {
      return JSON.parse(readFileSync(outputPath, 'utf-8'));
    }

    return null;
  }

  private filterTranscript(raw: any): TranscriptOutput {
    const segments: WhisperSegment[] = raw.segments || [];
    let filteredCount = 0;

    const FILLER_PATTERN = /^[\s,.]*(um+|uh+|hmm+|ah+|oh+|er+|like|you know|so|well|okay)[\s,.]*$/i;

    const filtered = segments.filter((seg) => {
      const text = (seg.text || '').trim();

      // Remove empty segments
      if (!text) {
        filteredCount++;
        return false;
      }

      // Remove pure filler
      if (FILLER_PATTERN.test(text)) {
        filteredCount++;
        return false;
      }

      // Remove low-probability segments (hallucination filter)
      if (seg.words && seg.words.length > 0) {
        const avgProb = seg.words.reduce((sum, w) => sum + (w.probability || 0), 0) / seg.words.length;
        if (avgProb < 0.4) {
          filteredCount++;
          return false;
        }
      }

      // Remove duplicate consecutive segments
      return true;
    });

    // Dedup consecutive identical text
    const deduped: WhisperSegment[] = [];
    for (const seg of filtered) {
      const prev = deduped[deduped.length - 1];
      if (prev && prev.text.trim() === seg.text.trim()) {
        filteredCount++;
        continue;
      }
      deduped.push(seg);
    }

    return {
      model: raw.model || 'whisper-large-v3',
      language: raw.language || 'en',
      duration_s: raw.duration || deduped[deduped.length - 1]?.end || 0,
      segments: deduped.map((seg, i) => ({ ...seg, id: i })),
      filtered_count: filteredCount
    };
  }
}
