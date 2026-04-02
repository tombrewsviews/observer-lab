import { createServer, IncomingMessage, ServerResponse, Server } from 'http';
import { existsSync, mkdirSync, writeFileSync, readdirSync, readFileSync } from 'fs';
import { join, dirname } from 'path';
import log from 'electron-log';
import { BrowserWindow } from 'electron';
import { FileManager } from './fileManager';
import { ScreenRecorder } from './screenRecorder';
import { AudioManager } from './audioManager';
import { PipelineRunner } from './pipelineRunner';

interface RecordingSession {
  sessionPath: string;
  sitePath: string;
  domain: string;
  url: string;
  startTime: number;
  frameworks: any[];
  cssAnimations: any;
  scrollElements: any[];
  hoverEffects: any[];
}

export class NativeMessagingHost {
  private server: Server | null = null;
  private port = 8765;
  private fileManager: FileManager;
  private screenRecorder: ScreenRecorder;
  private audioManager: AudioManager;
  private onFrameExtracted: ((count: number) => void) | null = null;
  private onProcessingComplete: ((sessionPath: string) => void) | null = null;
  private currentSession: RecordingSession | null = null;
  private mainWindow: BrowserWindow | null = null;
  private eventBuffer: any[] = [];
  private flushTimer: ReturnType<typeof setInterval> | null = null;
  private pipelineRunner: PipelineRunner | null = null;

  constructor(fileManager: FileManager, screenRecorder: ScreenRecorder, audioManager: AudioManager) {
    this.fileManager = fileManager;
    this.screenRecorder = screenRecorder;
    this.audioManager = audioManager;
  }

  setPipelineRunner(runner: PipelineRunner): void {
    this.pipelineRunner = runner;
  }

  setMainWindow(window: BrowserWindow): void {
    this.mainWindow = window;
  }

  setCallbacks(
    onFrameExtracted: (count: number) => void,
    onProcessingComplete: (sessionPath: string) => void
  ) {
    this.onFrameExtracted = onFrameExtracted;
    this.onProcessingComplete = onProcessingComplete;
  }

  start(): void {
    this.server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Chunk-Index, X-Chunk-Timestamp');

      if (req.method === 'OPTIONS') {
        res.writeHead(200);
        res.end();
        return;
      }

      if (req.method === 'POST' && req.url === '/api/command') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', async () => {
          try {
            const data = JSON.parse(body);
            const cmd = data.type || data.command;
            log.info('HTTP API received:', cmd);

            let response: any;
            switch (cmd) {
              case 'start_recording':
                response = await this.handleStartRecording(data);
                break;
              case 'stop_recording':
                response = await this.handleStopRecording(data);
                break;
              case 'capture_page':
                response = await this.handleCapturePage(data);
                break;
              case 'get_status':
                const status = this.screenRecorder.getStatus();
                response = {
                  type: 'status',
                  isRecording: status.isRecording,
                  frameCount: status.frameCount,
                  recordingStartTime: status.recordingStartTime,
                  audioStatus: this.audioManager.getStatus()
                };
                break;
              case 'pushEvents':
                response = this.handlePushEvents(data);
                break;
              case 'pushInteractionData':
                response = this.handlePushInteractionData(data);
                break;
              case 'interactionStates':
                this.mainWindow?.webContents.send('interaction-state-update', data.states);
                response = { type: 'ok' };
                break;
              case 'run_pipeline':
                if (!this.pipelineRunner) {
                  response = { type: 'error', message: 'Pipeline runner not available' };
                } else if (!data.sessionPath) {
                  response = { type: 'error', message: 'sessionPath required' };
                } else {
                  const settings = this.fileManager.getSettings();
                  this.pipelineRunner.run(data.sessionPath, settings).catch((err: Error) => {
                    log.error('Pipeline run failed:', err);
                  });
                  response = { type: 'pipeline_started', sessionPath: data.sessionPath };
                }
                break;
              case 'pipeline_status':
                if (!this.pipelineRunner) {
                  response = { type: 'error', message: 'Pipeline runner not available' };
                } else {
                  response = { type: 'pipeline_status', ...this.pipelineRunner.getStatus() };
                }
                break;
              default:
                response = { type: 'error', message: 'Unknown command' };
            }

            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(response));
          } catch (error) {
            log.error('Error handling request:', error);
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ type: 'error', message: (error as Error).message }));
          }
        });
      } else {
        res.writeHead(404);
        res.end('Not Found');
      }
    });

    this.server.on('error', (err: any) => {
      if (err.code === 'EADDRINUSE') {
        log.warn(`Port ${this.port} in use, trying ${this.port + 1}`);
        this.server?.close();
        this.port = 8766;
        this.server?.listen(this.port, '127.0.0.1', () => {
          log.info(`HTTP server running on port ${this.port}`);
        });
      }
    });

    this.server.listen(this.port, '127.0.0.1', () => {
      log.info(`Native messaging HTTP server running on port ${this.port}`);
    });
  }

  stop(): void {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    if (this.server) {
      this.server.close();
      this.server = null;
    }
  }

  getPort(): number {
    return this.port;
  }

  private extractDomain(url: string): string {
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch {
      return 'unknown';
    }
  }

  private async handleStartRecording(data: {
    url: string;
    title: string;
    pageData?: any;
    frameworks?: any[];
    cssAnimations?: any;
    scrollElements?: any[];
    hoverEffects?: any[];
    designSystem?: any;
    cssVariables?: any;
    components?: any[];
  }): Promise<any> {
    try {
      const url = data.url;
      const domain = this.extractDomain(url);

      const sitePath = this.fileManager.createSession(url);
      // Screen recorder captures frames directly (no video file)
      const codePath = join(sitePath, 'code');
      const effectsPath = join(sitePath, 'effects');

      // Ensure subdirectories exist (createSession creates v2 dirs, but code/effects are legacy)
      if (!existsSync(codePath)) {
        mkdirSync(codePath, { recursive: true });
      }

      // Start audio recording (mic capture via sox/rec)
      this.audioManager.startSession(sitePath);
      this.audioManager.startRecording().then((started) => {
        if (started) {
          log.info('Mic recording started for:', domain);
        } else {
          log.warn('Mic recording failed to start — continuing without audio');
        }
      });

      // Save start snapshot (HTML + resources)
      if (data.pageData) {
        this.savePageData(codePath, 'snapshot-start.html', data.pageData, 'start');
      }

      // Save frameworks
      if (data.frameworks?.length) {
        if (!existsSync(effectsPath)) mkdirSync(effectsPath, { recursive: true });
        writeFileSync(join(effectsPath, 'frameworks.json'), JSON.stringify(data.frameworks, null, 2));
        log.info('Saved', data.frameworks.length, 'detected frameworks');
      }

      // Save CSS animations
      if (data.cssAnimations) {
        if (!existsSync(effectsPath)) mkdirSync(effectsPath, { recursive: true });
        writeFileSync(join(effectsPath, 'css-animations.json'), JSON.stringify(data.cssAnimations, null, 2));
        log.info('Saved CSS animations data');
      }

      // Save scroll-animated elements
      if (data.scrollElements?.length) {
        if (!existsSync(effectsPath)) mkdirSync(effectsPath, { recursive: true });
        writeFileSync(join(effectsPath, 'scroll-effects.json'), JSON.stringify(data.scrollElements, null, 2));
        log.info('Saved', data.scrollElements.length, 'scroll-animated elements');
      }

      // Save hover effects
      if (data.hoverEffects?.length) {
        if (!existsSync(effectsPath)) mkdirSync(effectsPath, { recursive: true });
        writeFileSync(join(effectsPath, 'hover-effects.json'), JSON.stringify(data.hoverEffects, null, 2));
        log.info('Saved', data.hoverEffects.length, 'hover effects');
      }

      // Save design system (colors, fonts, spacing)
      if (data.designSystem && Object.keys(data.designSystem).length > 0) {
        if (!existsSync(effectsPath)) mkdirSync(effectsPath, { recursive: true });
        writeFileSync(join(effectsPath, 'design-system.json'), JSON.stringify(data.designSystem, null, 2));
        log.info('Saved design system');
      }

      // Save CSS variables (design tokens)
      if (data.cssVariables && Object.keys(data.cssVariables).length > 0) {
        if (!existsSync(effectsPath)) mkdirSync(effectsPath, { recursive: true });
        writeFileSync(join(effectsPath, 'css-variables.json'), JSON.stringify(data.cssVariables, null, 2));
        log.info('Saved', Object.keys(data.cssVariables).length, 'CSS variables');
      }

      // Save detected components
      if (data.components?.length) {
        if (!existsSync(effectsPath)) mkdirSync(effectsPath, { recursive: true });
        writeFileSync(join(effectsPath, 'components.json'), JSON.stringify(data.components, null, 2));
        log.info('Saved', data.components.length, 'component patterns');
      }

      // Session metadata
      const metadata = {
        url,
        title: data.title,
        domain,
        startTime: Date.now(),
        frameworkCount: data.frameworks?.length || 0,
        animationCount: data.cssAnimations?.animations?.length || 0,
        scrollEffectCount: data.scrollElements?.length || 0,
        hoverEffectCount: data.hoverEffects?.length || 0,
        cssVariableCount: data.cssVariables ? Object.keys(data.cssVariables).length : 0,
        componentCount: data.components?.length || 0
      };
      writeFileSync(join(sitePath, 'metadata.json'), JSON.stringify(metadata, null, 2));

      // Store session reference
      this.currentSession = {
        sessionPath: sitePath, sitePath, domain, url,
        startTime: Date.now(),
        frameworks: data.frameworks || [],
        cssAnimations: data.cssAnimations || {},
        scrollElements: data.scrollElements || [],
        hoverEffects: data.hoverEffects || []
      };

      // Start screen recording
      await this.screenRecorder.start(sitePath);

      log.info('Recording started for:', domain);

      return {
        type: 'recording_started',
        sessionPath: sitePath,
        domain,
        recording_start_epoch_ms: Date.now()
      };
    } catch (error) {
      log.error('Failed to start recording:', error);
      return { type: 'error', message: 'Failed to start recording: ' + (error as Error).message };
    }
  }

  private async handleStopRecording(data: {
    url: string;
    interactions?: any[];
    domMutations?: any[];
    styleChanges?: any[];
    visibilityEvents?: any[];
    causalChains?: any[];
    sectionTree?: any[];
    interactionSummary?: any;
    endSnapshot?: any;
    endScrollElements?: any[];
    cursorTargets?: any[];
  }): Promise<any> {
    try {
      const session = this.currentSession;
      if (!session) {
        return { type: 'error', message: 'No active session' };
      }

      const sitePath = session.sitePath;
      const codePath = join(sitePath, 'code');
      const interactionsPath = join(sitePath, 'interactions');
      const effectsPath = join(sitePath, 'effects');

      // ── Save all extension data FIRST (before stopping recorder) ──
      // This ensures extension data is persisted even if screen recorder stop fails

      // Stop the flush timer first to prevent concurrent flushes,
      // then do a final flush, then clear the buffer
      if (this.flushTimer) {
        clearInterval(this.flushTimer);
        this.flushTimer = null;
      }
      this.flushEventBuffer();
      this.eventBuffer = [];

      // Save end snapshot
      if (data.endSnapshot) {
        this.savePageData(codePath, 'snapshot-end.html', data.endSnapshot, 'end');
        log.info('Saved end snapshot');
      }

      // Save interactions
      if (data.interactions?.length) {
        if (!existsSync(interactionsPath)) mkdirSync(interactionsPath, { recursive: true });
        writeFileSync(join(interactionsPath, 'events.json'), JSON.stringify(data.interactions, null, 2));
        log.info('Saved', data.interactions.length, 'interaction events');
      }

      // Save interaction summary
      if (data.interactionSummary) {
        if (!existsSync(interactionsPath)) mkdirSync(interactionsPath, { recursive: true });
        writeFileSync(join(interactionsPath, 'summary.json'), JSON.stringify(data.interactionSummary, null, 2));
      }

      // Save DOM mutations
      if (data.domMutations?.length) {
        if (!existsSync(interactionsPath)) mkdirSync(interactionsPath, { recursive: true });
        writeFileSync(join(interactionsPath, 'dom-mutations.json'), JSON.stringify(data.domMutations, null, 2));
        log.info('Saved', data.domMutations.length, 'DOM mutations');
      }

      // Save style changes
      if (data.styleChanges?.length) {
        if (!existsSync(interactionsPath)) mkdirSync(interactionsPath, { recursive: true });
        writeFileSync(join(interactionsPath, 'style-changes.json'), JSON.stringify(data.styleChanges, null, 2));
        log.info('Saved', data.styleChanges.length, 'style changes');
      }

      // Save visibility events
      if (data.visibilityEvents?.length) {
        if (!existsSync(interactionsPath)) mkdirSync(interactionsPath, { recursive: true });
        writeFileSync(join(interactionsPath, 'visibility-events.json'), JSON.stringify(data.visibilityEvents, null, 2));
        log.info('Saved', data.visibilityEvents.length, 'visibility events');
      }

      // Save causal chains
      if (data.causalChains?.length) {
        if (!existsSync(interactionsPath)) mkdirSync(interactionsPath, { recursive: true });
        writeFileSync(join(interactionsPath, 'causal-chains.json'), JSON.stringify(data.causalChains, null, 2));
        log.info('Saved', data.causalChains.length, 'causal chains');
      }

      // Save cursor targets
      if (data.cursorTargets?.length) {
        const narrationPath = join(sitePath, 'narration');
        if (!existsSync(narrationPath)) mkdirSync(narrationPath, { recursive: true });
        writeFileSync(join(narrationPath, 'cursor-targets.json'), JSON.stringify(data.cursorTargets, null, 2));
        log.info('Saved', data.cursorTargets.length, 'cursor targets');
      }

      // Save section tree
      if (data.sectionTree?.length) {
        if (!existsSync(codePath)) mkdirSync(codePath, { recursive: true });
        writeFileSync(join(codePath, 'section-tree.json'), JSON.stringify(data.sectionTree, null, 2));
        log.info('Saved section tree with', data.sectionTree.length, 'top-level sections');
      }

      // Save end scroll elements
      if (data.endScrollElements?.length) {
        if (!existsSync(effectsPath)) mkdirSync(effectsPath, { recursive: true });
        writeFileSync(join(effectsPath, 'scroll-effects-end.json'), JSON.stringify(data.endScrollElements, null, 2));
      }

      log.info('All extension data saved');

      // ── Now stop audio and screen recorder ──
      await this.audioManager.stopRecording();

      let framesDir: string;
      let frameCount = 0;
      try {
        framesDir = await this.screenRecorder.stop();
        log.info('Recording stopped, frames:', framesDir);
        const frameFiles = readdirSync(framesDir).filter(f => f.endsWith('.png') || f.endsWith('.jpg'));
        frameCount = frameFiles.length;
      } catch (recError) {
        log.warn('Screen recorder stop error (extension data already saved):', recError);
        // Still count frames from raw_frames dir
        const rawDir = join(sitePath, 'recording', 'raw_frames');
        framesDir = rawDir;
        if (existsSync(rawDir)) {
          frameCount = readdirSync(rawDir).filter(f => f.endsWith('.png') || f.endsWith('.jpg')).length;
        }
      }

      this.onFrameExtracted?.(frameCount);

      // Update metadata with final stats
      const metadataPath = join(sitePath, 'metadata.json');
      if (existsSync(metadataPath)) {
        const metadata = JSON.parse(readFileSync(metadataPath, 'utf-8'));
        metadata.endTime = Date.now();
        metadata.duration = Date.now() - session.startTime;
        metadata.frameCount = frameCount;
        metadata.interactionCount = data.interactions?.length || 0;
        metadata.interactionSummary = data.interactionSummary || {};
        writeFileSync(metadataPath, JSON.stringify(metadata, null, 2));
      }

      this.onProcessingComplete?.('refresh');
      this.currentSession = null;

      return {
        type: 'recording_stopped',
        framesDir,
        frameCount,
        frameworkCount: session.frameworks.length,
        animationCount: session.cssAnimations?.animations?.length || 0,
        scrollEffectCount: session.scrollElements.length,
        hoverEffectCount: session.hoverEffects.length
      };
    } catch (error) {
      log.error('Failed to stop recording:', error);
      return { type: 'error', message: 'Failed to stop recording: ' + (error as Error).message };
    }
  }

  private handlePushInteractionData(data: {
    interactions?: any[];
    domMutations?: any[];
    styleChanges?: any[];
    visibilityEvents?: any[];
    causalChains?: any[];
    sectionTree?: any[];
    cursorTargets?: any[];
  }): any {
    if (!this.currentSession) {
      return { type: 'error', message: 'No active session' };
    }

    const sitePath = this.currentSession.sitePath;
    const interactionsPath = join(sitePath, 'interactions');
    const narrationPath = join(sitePath, 'narration');
    const codePath = join(sitePath, 'code');

    let saved = 0;

    if (data.interactions?.length) {
      if (!existsSync(interactionsPath)) mkdirSync(interactionsPath, { recursive: true });
      writeFileSync(join(interactionsPath, 'events.json'), JSON.stringify(data.interactions, null, 2));
      log.info('Direct push: saved', data.interactions.length, 'interactions');
      saved += data.interactions.length;
    }

    if (data.domMutations?.length) {
      if (!existsSync(interactionsPath)) mkdirSync(interactionsPath, { recursive: true });
      writeFileSync(join(interactionsPath, 'dom-mutations.json'), JSON.stringify(data.domMutations, null, 2));
      log.info('Direct push: saved', data.domMutations.length, 'DOM mutations');
      saved += data.domMutations.length;
    }

    if (data.styleChanges?.length) {
      if (!existsSync(interactionsPath)) mkdirSync(interactionsPath, { recursive: true });
      writeFileSync(join(interactionsPath, 'style-changes.json'), JSON.stringify(data.styleChanges, null, 2));
      log.info('Direct push: saved', data.styleChanges.length, 'style changes');
      saved += data.styleChanges.length;
    }

    if (data.visibilityEvents?.length) {
      if (!existsSync(interactionsPath)) mkdirSync(interactionsPath, { recursive: true });
      writeFileSync(join(interactionsPath, 'visibility-events.json'), JSON.stringify(data.visibilityEvents, null, 2));
      log.info('Direct push: saved', data.visibilityEvents.length, 'visibility events');
      saved += data.visibilityEvents.length;
    }

    if (data.causalChains?.length) {
      if (!existsSync(interactionsPath)) mkdirSync(interactionsPath, { recursive: true });
      writeFileSync(join(interactionsPath, 'causal-chains.json'), JSON.stringify(data.causalChains, null, 2));
      log.info('Direct push: saved', data.causalChains.length, 'causal chains');
    }

    if (data.cursorTargets?.length) {
      if (!existsSync(narrationPath)) mkdirSync(narrationPath, { recursive: true });
      writeFileSync(join(narrationPath, 'cursor-targets.json'), JSON.stringify(data.cursorTargets, null, 2));
      log.info('Direct push: saved', data.cursorTargets.length, 'cursor targets');
    }

    if (data.sectionTree?.length) {
      if (!existsSync(codePath)) mkdirSync(codePath, { recursive: true });
      writeFileSync(join(codePath, 'section-tree.json'), JSON.stringify(data.sectionTree, null, 2));
      log.info('Direct push: saved', data.sectionTree.length, 'section tree entries');
    }

    return { type: 'ok', saved };
  }

  private handlePushEvents(data: { events?: any[] }): any {
    if (!data.events?.length) {
      return { type: 'ok', buffered: this.eventBuffer.length };
    }

    this.eventBuffer.push(...data.events);
    log.info('Buffered', data.events.length, 'events, total:', this.eventBuffer.length);

    // Start flush timer if not already running
    if (!this.flushTimer) {
      this.flushTimer = setInterval(() => this.flushEventBuffer(), 5000);
    }

    return { type: 'ok', buffered: this.eventBuffer.length };
  }

  private flushEventBuffer(): void {
    if (!this.eventBuffer.length || !this.currentSession) return;

    const eventsDir = join(this.currentSession.sitePath, 'events');
    if (!existsSync(eventsDir)) {
      mkdirSync(eventsDir, { recursive: true });
    }

    const stream = {
      session_id: this.currentSession.sessionPath,
      clock_sync: {
        recording_start_epoch_ms: this.currentSession.startTime
      },
      events: this.eventBuffer
    };

    writeFileSync(join(eventsDir, 'browser_events.json'), JSON.stringify(stream, null, 2));
    log.info('Flushed', this.eventBuffer.length, 'browser events to disk');
  }

  private async handleCapturePage(data: { url: string; pageData?: any }): Promise<any> {
    try {
      const domain = this.extractDomain(data.url);
      const status = this.screenRecorder.getStatus();

      let sitePath: string;
      if (status.isRecording && this.currentSession) {
        sitePath = this.currentSession.sitePath;
      } else {
        sitePath = this.fileManager.createSession(data.url);
      }

      const codePath = join(sitePath, 'code');

      if (data.pageData) {
        this.savePageData(codePath, 'snapshot-manual.html', data.pageData, 'manual');
      }

      return { type: 'page_captured', domain, path: codePath };
    } catch (error) {
      log.error('Failed to capture page:', error);
      return { type: 'error', message: 'Failed to capture page: ' + (error as Error).message };
    }
  }

  private savePageData(codePath: string, filename: string, pageData: any, suffix: string): void {
    if (!existsSync(codePath)) {
      mkdirSync(codePath, { recursive: true });
    }

    // Save HTML
    writeFileSync(join(codePath, filename), pageData.html || '', 'utf-8');

    // Save structured metadata
    const metadata: any = {
      url: pageData.url,
      title: pageData.title,
      capturedAt: Date.now(),
      captureType: suffix
    };

    // Scripts with inline content
    if (pageData.scripts) {
      metadata.scripts = pageData.scripts;
      const inlineScripts = (pageData.scripts || []).filter((s: any) => s.inline);
      if (inlineScripts.length > 0) {
        writeFileSync(join(codePath, `inline-scripts-${suffix}.json`), JSON.stringify(inlineScripts, null, 2));
      }
    }

    // Stylesheets
    if (pageData.stylesheets) {
      metadata.stylesheets = pageData.stylesheets;
      const inlineStyles = (pageData.stylesheets || []).filter((s: any) => s.type === 'inline');
      if (inlineStyles.length > 0) {
        writeFileSync(join(codePath, `inline-styles-${suffix}.json`), JSON.stringify(inlineStyles, null, 2));
      }
    }

    // Meta tags
    if (pageData.meta) {
      metadata.meta = pageData.meta;
    }

    // Fonts
    if (pageData.fonts) {
      metadata.fonts = pageData.fonts;
    }

    writeFileSync(join(codePath, `metadata-${suffix}.json`), JSON.stringify(metadata, null, 2));
    log.info('Page data saved to:', codePath);
  }
}
