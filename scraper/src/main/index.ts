import { app, BrowserWindow, globalShortcut, ipcMain, dialog, shell, systemPreferences, desktopCapturer, screen as electronScreen, powerSaveBlocker } from 'electron';
import { join } from 'path';
import { existsSync, readFileSync, readdirSync, rmSync } from 'fs';
import log from 'electron-log';
import { ShortcutManager } from './shortcutManager';
import { ScreenRecorder } from './screenRecorder';
import { AudioManager } from './audioManager';
import { FileManager } from './fileManager';
import { FrameExtractor } from './frameExtractor';
import { NativeMessagingHost } from './nativeMessaging';
import { PipelineRunner } from './pipelineRunner';

log.initialize();
log.transports.file.level = 'info';
log.transports.console.level = 'debug';

log.info('Web Curator starting...');

let mainWindow: BrowserWindow | null = null;
let shortcutManager: ShortcutManager;
let screenRecorder: ScreenRecorder;
let fileManager: FileManager;
let frameExtractor: FrameExtractor;
let nativeMessaging: NativeMessagingHost;
let audioManager: AudioManager;
let pipelineRunner: PipelineRunner;

let isRecording = false;
let isProcessingToggle = false;
let currentSessionPath: string | null = null;
let powerSaveBlockerId: number | null = null;

function startPowerSaveBlock(): void {
  if (powerSaveBlockerId !== null && powerSaveBlocker.isStarted(powerSaveBlockerId)) {
    return; // already blocking
  }
  // 'prevent-app-suspension' keeps the system awake but allows screen to dim/off
  powerSaveBlockerId = powerSaveBlocker.start('prevent-app-suspension');
  log.info('Power save blocker started (id:', powerSaveBlockerId, ')');
}

function stopPowerSaveBlock(): void {
  if (powerSaveBlockerId !== null && powerSaveBlocker.isStarted(powerSaveBlockerId)) {
    powerSaveBlocker.stop(powerSaveBlockerId);
    log.info('Power save blocker stopped (id:', powerSaveBlockerId, ')');
  }
  powerSaveBlockerId = null;
}

process.on('uncaughtException', (error) => {
  log.error('Uncaught exception:', error);
  dialog.showErrorBox('Error', `An unexpected error occurred: ${error.message}`);
  app.exit(1);
});

process.on('unhandledRejection', (reason) => {
  log.error('Unhandled rejection:', reason);
});

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    frame: false,
    backgroundColor: '#1A1A1E',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false
    }
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  log.info('Main window created');
}

function initializeManagers(): void {
  fileManager = new FileManager();
  screenRecorder = new ScreenRecorder();
  frameExtractor = new FrameExtractor();
  audioManager = new AudioManager();
  pipelineRunner = new PipelineRunner();
  nativeMessaging = new NativeMessagingHost(fileManager, screenRecorder, audioManager);
  shortcutManager = new ShortcutManager();

  // Set up callbacks for native messaging
  nativeMessaging.setCallbacks(
    (count) => mainWindow?.webContents.send('frames-extracted', { count }),
    (sessionPath) => mainWindow?.webContents.send('processing-complete', { sessionPath })
  );

  // Broadcast frame count to renderer
  screenRecorder.setOnFrameCountChanged((count) => {
    mainWindow?.webContents.send('frame-count-update', { count });
  });

  // Start HTTP server for Chrome extension communication
  nativeMessaging.start();

  shortcutManager.onToggle(async () => {
    if (isProcessingToggle) {
      log.warn('Toggle already in progress, ignoring');
      return;
    }
    
    isProcessingToggle = true;
    try {
      log.info('Global shortcut toggled');
      if (isRecording) {
        await stopRecording();
      } else {
        await startRecording();
      }
    } finally {
      isProcessingToggle = false;
    }
  });

  import('child_process').then(({ exec }) => {
    const env = { ...process.env, PATH: `/opt/homebrew/bin:/usr/local/bin:${process.env.PATH || '/usr/bin:/bin'}` };
    exec('which ffmpeg', { env }, (err) => {
      if (err) {
        log.warn('ffmpeg not found — audio concatenation and transcription will be unavailable');
      } else {
        log.info('ffmpeg found');
      }
    });
  });

  log.info('Managers initialized');
}

async function startRecording(): Promise<void> {
  log.info('startRecording called, isRecording:', isRecording);
  
  if (isRecording) {
    log.warn('Already recording, ignoring start request');
    return;
  }
  
  // Additional check via screenRecorder
  const status = screenRecorder.getStatus();
  if (status.isRecording) {
    log.warn('ScreenRecorder reports recording in progress, resetting state');
    screenRecorder.reset();
  }
  
  try {
    const sessionPath = fileManager.createSession();
    currentSessionPath = sessionPath;
    log.info('Session created:', sessionPath);
    
    await screenRecorder.start(sessionPath);
    
    isRecording = true;
    mainWindow?.webContents.send('recording-started', { sessionPath });
    log.info('Recording started successfully:', sessionPath);
  } catch (error) {
    log.error('Failed to start recording:', error);
    screenRecorder.reset();
    currentSessionPath = null;
    const errorMsg = (error as Error).message || String(error);
    
    if (errorMsg.includes('permission') || errorMsg.includes('Permission') || errorMsg.includes('timeout')) {
      dialog.showErrorBox('Permission Required', 'Screen recording permission is required. Please enable it in System Preferences > Privacy & Security > Screen Recording, then restart the app.');
    } else {
      dialog.showErrorBox('Recording Error', `Failed to start recording: ${errorMsg}`);
    }
  }
}

async function stopRecording(): Promise<void> {
  try {
    const framesDir = await screenRecorder.stop();
    isRecording = false;

    mainWindow?.webContents.send('recording-stopped', { framesDir });
    log.info('Recording stopped, frames:', framesDir);

    await processRecording();
  } catch (error) {
    log.error('Failed to stop recording:', error);
    mainWindow?.webContents.send('recording-error', { error: (error as Error).message });
  }
}

async function processRecording(): Promise<void> {
  if (!currentSessionPath) return;

  const settings = fileManager.getSettings();
  if (settings.autoRunPipeline) {
    log.info('Auto-running pipeline for session:', currentSessionPath);
    startPowerSaveBlock();
    pipelineRunner.run(currentSessionPath, settings).finally(() => {
      stopPowerSaveBlock();
    });
  } else {
    log.info('autoRunPipeline disabled, skipping pipeline for session:', currentSessionPath);
  }
}

function setupIPC(): void {
  ipcMain.handle('get-recording-status', () => ({ isRecording, sessionPath: currentSessionPath }));

  ipcMain.handle('start-recording', async () => {
    if (!isRecording) {
      await startRecording();
    }
    return { success: true };
  });

  ipcMain.handle('stop-recording', async () => {
    if (isRecording) {
      await stopRecording();
    }
    return { success: true };
  });

  ipcMain.handle('reset-recording-state', async () => {
    log.info('Manual state reset requested');
    isRecording = false;
    screenRecorder.reset();
    currentSessionPath = null;
    return { success: true };
  });

  ipcMain.handle('open-folder', async (_, folderPath: string) => {
    // shell.openPath can misinterpret folder names as app bundles on macOS
    // Use the 'open' command directly to force Finder to open the directory
    const { execFile } = await import('child_process');
    execFile('open', [folderPath]);
    return { success: true };
  });

  ipcMain.handle('select-output-directory', async () => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      properties: ['openDirectory'],
      title: 'Select Output Directory'
    });
    return result.canceled ? null : result.filePaths[0];
  });

  ipcMain.handle('get-settings', () => {
    return fileManager.getSettings();
  });

  ipcMain.handle('get-today-count', () => {
    return fileManager.getTodayCount();
  });

  ipcMain.handle('get-sessions', () => {
    return fileManager.getSessions();
  });

  ipcMain.handle('save-settings', async (_, settings: Record<string, unknown>) => {
    await fileManager.saveSettings(settings);
    return { success: true };
  });

  ipcMain.handle('get-frame-count', () => {
    return screenRecorder.getStatus().frameCount;
  });

  ipcMain.handle('window-minimize', () => {
    mainWindow?.minimize();
  });

  ipcMain.handle('window-maximize', () => {
    if (mainWindow?.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow?.maximize();
    }
  });

  ipcMain.handle('window-close', () => {
    mainWindow?.close();
  });

  ipcMain.handle('window-is-maximized', () => {
    return mainWindow?.isMaximized() ?? false;
  });

  ipcMain.handle('get-narration-status', () => {
    return audioManager.getStatus();
  });

  ipcMain.handle('run-pipeline', async (_, sessionPath: string) => {
    startPowerSaveBlock();
    pipelineRunner.run(sessionPath, fileManager.getSettings()).catch((err) => {
      log.error('Pipeline run failed:', err);
    }).finally(() => {
      // Only stop if no batch is running
      if (!pipelineRunner.getBatchStatus() || pipelineRunner.getBatchStatus().state !== 'running') {
        stopPowerSaveBlock();
      }
    });
    return { started: true };
  });

  ipcMain.handle('get-pipeline-status', () => {
    return pipelineRunner.getStatus();
  });

  ipcMain.handle('cancel-pipeline', () => {
    pipelineRunner.cancel();
    stopPowerSaveBlock();
    return { cancelled: true };
  });

  ipcMain.handle('get-unprocessed-sessions', () => {
    const settings = fileManager.getSettings();
    const outputDir = settings.outputDirectory;
    const unprocessed: Array<{ path: string; domain: string; date: string }> = [];

    if (!existsSync(outputDir)) return unprocessed;

    const dateFolders = readdirSync(outputDir).filter(f => {
      try { return require('fs').statSync(join(outputDir, f)).isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(f); } catch { return false; }
    });

    for (const dateFolder of dateFolders) {
      const datePath = join(outputDir, dateFolder);
      const domainFolders = readdirSync(datePath).filter(f => {
        try { return require('fs').statSync(join(datePath, f)).isDirectory(); } catch { return false; }
      });

      for (const domain of domainFolders) {
        const sessionPath = join(datePath, domain);
        // Check if pipeline has completed (has catalogs with content)
        const catalogsPath = join(sessionPath, 'catalogs', 'patterns.json');
        const hasRawFrames = existsSync(join(sessionPath, 'recording', 'raw_frames'));

        if (hasRawFrames && !existsSync(catalogsPath)) {
          unprocessed.push({ path: sessionPath, domain, date: dateFolder });
        } else if (existsSync(catalogsPath)) {
          // Check if catalogs are empty (pipeline started but didn't finish)
          try {
            const data = JSON.parse(readFileSync(catalogsPath, 'utf-8'));
            if (!Array.isArray(data) || data.length === 0) {
              unprocessed.push({ path: sessionPath, domain, date: dateFolder });
            }
          } catch {
            unprocessed.push({ path: sessionPath, domain, date: dateFolder });
          }
        }
      }
    }

    return unprocessed;
  });

  ipcMain.handle('run-batch-pipeline', async (_, sessionPaths: string[]) => {
    const settings = fileManager.getSettings();
    startPowerSaveBlock();
    pipelineRunner.runBatch(sessionPaths, settings).catch((err) => {
      log.error('Batch pipeline failed:', err);
    }).finally(() => {
      stopPowerSaveBlock();
    });
    return { started: true, count: sessionPaths.length };
  });

  ipcMain.handle('get-batch-pipeline-status', () => {
    return pipelineRunner.getBatchStatus();
  });

  ipcMain.handle('clear-pipeline-data', async (_, sessionPath: string) => {
    const dirsToRemove = ['analysis', 'alignment', 'catalogs', 'enrichment'];
    const filesToRemove = ['metadata.json'];
    let cleared = 0;

    for (const dir of dirsToRemove) {
      const fullPath = join(sessionPath, dir);
      if (existsSync(fullPath)) {
        rmSync(fullPath, { recursive: true, force: true });
        log.info('Cleared pipeline directory:', fullPath);
        cleared++;
      }
    }
    for (const file of filesToRemove) {
      const fullPath = join(sessionPath, file);
      if (existsSync(fullPath)) {
        rmSync(fullPath, { force: true });
        log.info('Cleared pipeline file:', fullPath);
        cleared++;
      }
    }

    log.info(`Clear pipeline: removed ${cleared} items from ${sessionPath}`);
    return { success: true, cleared };
  });

  ipcMain.handle('get-screen-permission', async () => {
    if (process.platform !== 'darwin') return 'granted';
    // Use the cached API — it doesn't trigger the system popup.
    // It won't update mid-process, but the status bar "Restart app" button
    // handles that case.
    return systemPreferences.getMediaAccessStatus('screen');
  });

  ipcMain.handle('open-screen-recording-settings', async () => {
    await shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture');
  });

  ipcMain.handle('restart-app', () => {
    app.relaunch();
    app.exit(0);
  });

  ipcMain.handle('get-session-details', async (_, sessionPath: string) => {
    const details = {
      capture: {
        rawFrames: 0,
        extractedFrames: 0,
        interactionEvents: 0,
        effects: 0,
        audioDuration: 0,
        hasStartSnapshot: false,
        hasEndSnapshot: false,
        hasTranscript: false,
      },
      pipeline: {
        timelineWindows: 0,
        windowDuration: 0,
        vlmAnalyzed: 0,
        vlmTotal: 0,
        patternsFound: 0,
        styleEntries: 0,
        qualityEntries: 0,
        eventEntries: 0,
        avgSlopScore: null as number | null,
        antiPatterns: { minor: 0, moderate: 0, critical: 0 },
        dominantAesthetic: null as string | null,
        dominantPrinciple: null as string | null,
        topAntiPatterns: [] as string[],
      },
      deliverables: [] as { path: string; label: string; count: number }[],
    };

    try {
      // --- CAPTURE DATA ---

      // Raw frames (recording/raw_frames/)
      const rawFramesDir = join(sessionPath, 'recording', 'raw_frames');
      if (existsSync(rawFramesDir)) {
        try {
          details.capture.rawFrames = readdirSync(rawFramesDir).filter(f => f.endsWith('.png') || f.endsWith('.jpg')).length;
        } catch {}
      }

      // Extracted frames (frames/)
      const framesDir = join(sessionPath, 'frames');
      if (existsSync(framesDir)) {
        try {
          details.capture.extractedFrames = readdirSync(framesDir).filter(f => f.endsWith('.png') || f.endsWith('.jpg')).length;
        } catch {}
      }

      // Interaction events - try v1 path then v2
      const v1EventsPath = join(sessionPath, 'interactions', 'events.json');
      const v2EventsPath = join(sessionPath, 'events', 'browser_events.json');
      const v2EventsAlt = join(sessionPath, 'events', 'events.json');
      for (const evPath of [v1EventsPath, v2EventsPath, v2EventsAlt]) {
        if (existsSync(evPath)) {
          try {
            const data = JSON.parse(readFileSync(evPath, 'utf-8'));
            details.capture.interactionEvents = Array.isArray(data) ? data.length : 0;
            break;
          } catch {}
        }
      }

      // Effects
      const effectsCatalog = join(sessionPath, 'effects', 'catalog.json');
      if (existsSync(effectsCatalog)) {
        try {
          const data = JSON.parse(readFileSync(effectsCatalog, 'utf-8'));
          details.capture.effects = Array.isArray(data) ? data.length : 0;
        } catch {}
      }

      // Audio duration
      const audioMeta1 = join(sessionPath, 'recording', 'audio-metadata.json');
      const audioMeta2 = join(sessionPath, 'audio', 'audio-metadata.json');
      for (const aPath of [audioMeta1, audioMeta2]) {
        if (existsSync(aPath)) {
          try {
            const data = JSON.parse(readFileSync(aPath, 'utf-8'));
            details.capture.audioDuration = data.totalDuration || data.duration || 0;
            break;
          } catch {}
        }
      }

      // HTML snapshots
      details.capture.hasStartSnapshot =
        existsSync(join(sessionPath, 'code', 'snapshot-start.html')) ||
        existsSync(join(sessionPath, 'events', 'snapshot.html'));
      details.capture.hasEndSnapshot =
        existsSync(join(sessionPath, 'code', 'snapshot-end.html')) ||
        existsSync(join(sessionPath, 'events', 'snapshot-end.html'));

      // Transcript
      details.capture.hasTranscript =
        existsSync(join(sessionPath, 'transcript', 'transcript.json')) ||
        existsSync(join(sessionPath, 'transcript', 'narration.txt'));

      // --- PIPELINE DATA ---

      // Timeline windows
      const timelinePath = join(sessionPath, 'timeline', 'windows.json');
      if (existsSync(timelinePath)) {
        try {
          const data = JSON.parse(readFileSync(timelinePath, 'utf-8'));
          if (Array.isArray(data)) {
            details.pipeline.timelineWindows = data.length;
            if (data.length > 0 && data[0].timeRangeS) {
              details.pipeline.windowDuration = data[0].timeRangeS[1] - data[0].timeRangeS[0];
            }
          }
        } catch {}
      }

      // VLM analysis counts
      const patternDir = join(sessionPath, 'analysis', 'pattern');
      const styleDir = join(sessionPath, 'analysis', 'style');
      if (existsSync(patternDir)) {
        try {
          details.pipeline.vlmAnalyzed = readdirSync(patternDir).filter(f => f.endsWith('.json')).length;
        } catch {}
      }
      details.pipeline.vlmTotal = details.pipeline.timelineWindows;

      // Catalogs
      const catalogsDir = join(sessionPath, 'catalogs');

      // patterns.json
      const patternsPath = join(catalogsDir, 'patterns.json');
      if (existsSync(patternsPath)) {
        try {
          const data = JSON.parse(readFileSync(patternsPath, 'utf-8'));
          details.pipeline.patternsFound = Array.isArray(data) ? data.length : 0;
        } catch {}
      }

      // styles.json
      const stylesPath = join(catalogsDir, 'styles.json');
      if (existsSync(stylesPath)) {
        try {
          const data = JSON.parse(readFileSync(stylesPath, 'utf-8'));
          if (Array.isArray(data)) {
            details.pipeline.styleEntries = data.length;

            // Compute average slop score from vocabularyProfile
            const slopScores: number[] = [];
            const antiPatternNames: Record<string, number> = {};
            for (const entry of data) {
              if (entry.vocabularyProfile?.spicinessScore !== undefined) {
                slopScores.push(entry.vocabularyProfile.spicinessScore);
              } else if (entry.slopScore !== undefined) {
                slopScores.push(entry.slopScore);
              }
              if (entry.antiPatterns && Array.isArray(entry.antiPatterns)) {
                for (const ap of entry.antiPatterns) {
                  const severity = (ap.severity || 'minor').toLowerCase();
                  if (severity === 'critical') details.pipeline.antiPatterns.critical++;
                  else if (severity === 'moderate') details.pipeline.antiPatterns.moderate++;
                  else details.pipeline.antiPatterns.minor++;
                  if (ap.name) {
                    antiPatternNames[ap.name] = (antiPatternNames[ap.name] || 0) + 1;
                  }
                }
              }
            }
            if (slopScores.length > 0) {
              details.pipeline.avgSlopScore =
                Math.round((slopScores.reduce((a, b) => a + b, 0) / slopScores.length) * 100) / 100;
            }
            // Top anti-patterns by frequency
            details.pipeline.topAntiPatterns = Object.entries(antiPatternNames)
              .sort((a, b) => b[1] - a[1])
              .slice(0, 5)
              .map(([name, count]) => `${name} (${count})`);

            // Dominant aesthetic direction
            const aestheticCounts: Record<string, number> = {};
            for (const entry of data) {
              const aesthetic = entry.aestheticDirection || entry.aesthetic;
              if (aesthetic) {
                aestheticCounts[aesthetic] = (aestheticCounts[aesthetic] || 0) + 1;
              }
            }
            const topAesthetic = Object.entries(aestheticCounts).sort((a, b) => b[1] - a[1])[0];
            if (topAesthetic) details.pipeline.dominantAesthetic = topAesthetic[0];
          }
        } catch {}
      }

      // quality.json
      const qualityPath = join(catalogsDir, 'quality.json');
      if (existsSync(qualityPath)) {
        try {
          const data = JSON.parse(readFileSync(qualityPath, 'utf-8'));
          details.pipeline.qualityEntries = Array.isArray(data) ? data.length : 0;
        } catch {}
      }

      // events.json catalog
      const eventsCatalogPath = join(catalogsDir, 'events.json');
      if (existsSync(eventsCatalogPath)) {
        try {
          const data = JSON.parse(readFileSync(eventsCatalogPath, 'utf-8'));
          details.pipeline.eventEntries = Array.isArray(data) ? data.length : 0;
        } catch {}
      }

      // Dominant Ramachandran principle from patterns catalog
      if (existsSync(patternsPath)) {
        try {
          const data = JSON.parse(readFileSync(patternsPath, 'utf-8'));
          if (Array.isArray(data)) {
            const principleCounts: Record<string, number> = {};
            for (const entry of data) {
              const principle = entry.ramachandranPrinciple || entry.principle;
              if (principle) {
                principleCounts[principle] = (principleCounts[principle] || 0) + 1;
              }
            }
            const topPrinciple = Object.entries(principleCounts).sort((a, b) => b[1] - a[1])[0];
            if (topPrinciple) details.pipeline.dominantPrinciple = topPrinciple[0];
          }
        } catch {}
      }

      // --- DELIVERABLES ---
      const addDeliverable = (relPath: string, label: string) => {
        const fullPath = join(sessionPath, relPath);
        if (existsSync(fullPath)) {
          try {
            const stat = require('fs').statSync(fullPath);
            if (stat.isDirectory()) {
              const files = readdirSync(fullPath).filter(f => f.endsWith('.json'));
              if (files.length > 0) {
                details.deliverables.push({ path: relPath, label, count: files.length });
              }
            } else {
              const data = JSON.parse(readFileSync(fullPath, 'utf-8'));
              const count = Array.isArray(data) ? data.length : 1;
              details.deliverables.push({ path: relPath, label, count });
            }
          } catch {
            details.deliverables.push({ path: relPath, label, count: 0 });
          }
        }
      };

      addDeliverable('timeline/windows.json', 'windows');
      addDeliverable('analysis/pattern', 'files');
      addDeliverable('analysis/style', 'files');
      addDeliverable('alignment/alignment.json', 'records');
      addDeliverable('catalogs/patterns.json', 'patterns');
      addDeliverable('catalogs/styles.json', 'entries');
      addDeliverable('catalogs/quality.json', 'entries');
      addDeliverable('catalogs/events.json', 'entries');

    } catch (error) {
      log.error('Error reading session details:', error);
    }

    return details;
  });

  ipcMain.handle('compile-training-data', async (_, sessionPaths: string[]) => {
    const { compileTrainingData } = await import('../training')
    const settings = fileManager.getSettings()
    const taxonomyDir = join(__dirname, '..', '..', 'src', 'training', 'taxonomy')

    // Also try packaged-app taxonomy path
    const taxonomyCandidates = [
      taxonomyDir,
      ...(process.resourcesPath ? [join(process.resourcesPath, 'resources', 'taxonomy')] : []),
      join(__dirname, '../../resources/taxonomy'),
    ]
    const resolvedTaxonomy = taxonomyCandidates.find(p => existsSync(p)) || taxonomyDir

    const outputDir = join(settings.outputDirectory, 'training-output')

    try {
      await compileTrainingData({
        sessionPaths,
        taxonomyDir: resolvedTaxonomy,
        outputDir,
        formats: ['sft', 'dpo', 'contrastive'],
        clusteringThreshold: 0.75,
        classificationThreshold: 0.6,
        minClusterSize: 2,
      })
      log.info('Training compilation complete:', outputDir)
      return { success: true, outputDir }
    } catch (err) {
      log.error('Training compilation failed:', err)
      return { success: false, error: String(err) }
    }
  })

  // ── Setup / dependency checks ──
  ipcMain.handle('check-system-setup', async () => {
    const { execFile: execFileCb } = await import('child_process')
    const { promisify } = await import('util')
    const execFileAsync = promisify(execFileCb)
    const SPAWN_ENV = {
      ...process.env,
      PATH: `/opt/homebrew/bin:/usr/local/bin:${process.env.PATH || '/usr/bin:/bin'}`
    }

    const checks: Record<string, { ok: boolean; detail: string; fix?: string }> = {}

    // 1. Screen recording permission
    const screenStatus = systemPreferences.getMediaAccessStatus('screen')
    checks.screenRecording = {
      ok: screenStatus === 'granted',
      detail: screenStatus === 'granted' ? 'Granted' : `Status: ${screenStatus}`,
      fix: 'Open System Settings > Privacy & Security > Screen Recording, enable Web Curator, then restart the app',
    }

    // 2. Python 3
    try {
      const { stdout } = await execFileAsync('python3', ['--version'], { env: SPAWN_ENV })
      checks.python = { ok: true, detail: stdout.trim() }
    } catch {
      checks.python = {
        ok: false,
        detail: 'Not found',
        fix: 'brew install python@3.14',
      }
    }

    // 3. mlx-vlm
    try {
      await execFileAsync('python3', ['-c', 'import mlx_vlm; print(mlx_vlm.__version__)'], { env: SPAWN_ENV, timeout: 15000 })
      checks.mlxVlm = { ok: true, detail: 'Installed' }
    } catch {
      checks.mlxVlm = {
        ok: false,
        detail: 'Not installed',
        fix: 'pip install mlx-vlm',
      }
    }

    // 4. Whisper (any variant)
    let whisperFound = false
    let whisperDetail = 'Not found'
    for (const cmd of ['whisper-cli', 'whisper', 'mlx_whisper']) {
      try {
        await execFileAsync('which', [cmd], { env: SPAWN_ENV })
        whisperFound = true
        whisperDetail = `Found: ${cmd}`
        break
      } catch { /* try next */ }
    }
    checks.whisper = {
      ok: whisperFound,
      detail: whisperDetail,
      fix: 'brew install whisper-cpp   (or: pip install openai-whisper)',
    }

    // 5. Whisper model
    const { existsSync: exists } = await import('fs')
    const { join: joinPath } = await import('path')
    const home = process.env.HOME || ''
    const whisperModelPaths = [
      joinPath(home, '.cache', 'whisper', 'ggml-large-v3.bin'),
      joinPath(home, '.cache', 'whisper', 'ggml-base.en.bin'),
      joinPath(home, '.cache', 'whisper', 'ggml-base.bin'),
      joinPath(home, 'LLM Models', 'ggml-large-v3.bin'),
    ]
    const foundModel = whisperModelPaths.find(p => exists(p))
    checks.whisperModel = {
      ok: !!foundModel,
      detail: foundModel ? foundModel.split('/').pop()! : 'No model found',
      fix: 'whisper-cli -m download ggml-large-v3   (or download to ~/.cache/whisper/)',
    }

    // 6. VLM model cached
    const settings = fileManager.getSettings()
    const modelName = settings.vlmModel || 'mlx-community/Qwen2.5-VL-32B-Instruct-4bit'
    const modelCachePath = joinPath(home, '.cache', 'huggingface', 'hub', 'models--' + modelName.replace('/', '--'))
    checks.vlmModel = {
      ok: exists(modelCachePath),
      detail: exists(modelCachePath) ? modelName.split('/').pop()! : 'Not downloaded yet',
      fix: `python3 -c "from huggingface_hub import snapshot_download; snapshot_download('${modelName}')"`,
    }

    // 7. Chrome extension (native messaging host)
    const nmhPath = joinPath(home, 'Library', 'Application Support', 'Google', 'Chrome', 'NativeMessagingHosts', 'com.webcurator.native.json')
    checks.chromeExtension = {
      ok: exists(nmhPath),
      detail: exists(nmhPath) ? 'Native messaging host registered' : 'Not registered',
      fix: 'Install the Chrome extension from extension/ folder, then relaunch the app',
    }

    // 8. Output directory
    const outputDir = settings.outputDirectory || joinPath(home, 'ScraperOutput')
    checks.outputDirectory = {
      ok: exists(outputDir),
      detail: outputDir,
    }

    return checks
  })

  // ── Pipeline monitor — filesystem-level progress check ──
  ipcMain.handle('get-pipeline-monitor', async () => {
    const { existsSync: exists, readdirSync, readFileSync, statSync } = await import('fs')
    const { join: joinPath } = await import('path')
    const { execFile: execFileCb } = await import('child_process')
    const { promisify } = await import('util')
    const execFileAsync = promisify(execFileCb)

    const settings = fileManager.getSettings()
    const outputDir = settings.outputDirectory || joinPath(process.env.HOME || '', 'ScraperOutput')

    // Check VLM server process
    let vlmProcess = { running: false, cpu: '', memory: '', pid: '' }
    try {
      const { stdout } = await execFileAsync('bash', ['-c', 'ps aux | grep "[v]lm_server" | head -1'])
      if (stdout.trim()) {
        const parts = stdout.trim().split(/\s+/)
        vlmProcess = { running: true, pid: parts[1], cpu: parts[2] + '%', memory: parts[3] + '%' }
      }
    } catch {}

    // Check Web Curator process
    let appProcess = { running: false, pid: '' }
    try {
      const { stdout } = await execFileAsync('bash', ['-c', 'ps aux | grep "[W]eb Curator" | grep -v Helper | head -1'])
      if (stdout.trim()) {
        appProcess = { running: true, pid: stdout.trim().split(/\s+/)[1] }
      }
    } catch {}

    // Scan sessions
    const sessions: Array<{
      domain: string
      date: string
      totalFrames: number
      analyzedFrames: number
      hasTranscript: boolean
      hasAlignment: boolean
      alignmentCount: number
      hasCatalogs: boolean
      pipelineSteps: Record<string, string>
      lastModified: string
    }> = []

    if (exists(outputDir)) {
      const dateFolders = readdirSync(outputDir).filter(f => /^\d{4}-\d{2}-\d{2}$/.test(f)).sort().reverse()
      for (const dateFolder of dateFolders) {
        const datePath = joinPath(outputDir, dateFolder)
        try {
          const domains = readdirSync(datePath).filter(f => {
            try { return statSync(joinPath(datePath, f)).isDirectory() } catch { return false }
          })
          for (const domain of domains) {
            const sessionPath = joinPath(datePath, domain)
            const framesDir = joinPath(sessionPath, 'frames')
            const patternDir = joinPath(sessionPath, 'analysis', 'pattern')
            const windowsPath = joinPath(sessionPath, 'timeline', 'windows.json')

            const totalFrames = exists(framesDir) ? readdirSync(framesDir).filter(f => f.endsWith('.jpg') || f.endsWith('.png')).length : 0
            const analyzedFrames = exists(patternDir) ? readdirSync(patternDir).filter(f => f.endsWith('.json')).length : 0

            // Get analyzable count from windows
            let analyzableCount = totalFrames
            if (exists(windowsPath)) {
              try {
                const wins = JSON.parse(readFileSync(windowsPath, 'utf-8'))
                analyzableCount = wins.filter((w: any) => w.representativeFrame).length
              } catch {}
            }

            const hasTranscript = ['transcript/transcript.json', 'narration/transcript.json'].some(p => exists(joinPath(sessionPath, p)))
            const alignmentPath = joinPath(sessionPath, 'alignment', 'alignment.json')
            let alignmentCount = 0
            if (exists(alignmentPath)) {
              try { alignmentCount = JSON.parse(readFileSync(alignmentPath, 'utf-8')).length } catch {}
            }

            const hasCatalogs = exists(joinPath(sessionPath, 'catalogs', 'patterns.json'))

            // Read metadata for pipeline steps
            let pipelineSteps: Record<string, string> = {}
            const metaPath = joinPath(sessionPath, 'metadata.json')
            if (exists(metaPath)) {
              try { pipelineSteps = JSON.parse(readFileSync(metaPath, 'utf-8')).pipelineSteps || {} } catch {}
            }

            // Find most recently modified file in analysis
            let lastModified = ''
            if (exists(patternDir)) {
              try {
                const files = readdirSync(patternDir).filter(f => f.endsWith('.json'))
                let latestMs = 0
                for (const f of files) {
                  const mt = statSync(joinPath(patternDir, f)).mtimeMs
                  if (mt > latestMs) latestMs = mt
                }
                if (latestMs > 0) lastModified = new Date(latestMs).toLocaleString()
              } catch {}
            }

            sessions.push({
              domain,
              date: dateFolder,
              totalFrames: analyzableCount,
              analyzedFrames,
              hasTranscript,
              hasAlignment: alignmentCount > 0,
              alignmentCount,
              hasCatalogs,
              pipelineSteps,
              lastModified,
            })
          }
        } catch {}
      }
    }

    return { vlmProcess, appProcess, sessions }
  })
}

async function checkPermissions(): Promise<void> {
  if (process.platform !== 'darwin') return;

  const screenStatus = systemPreferences.getMediaAccessStatus('screen');
  log.info('Screen recording permission status:', screenStatus);

  if (screenStatus !== 'granted') {
    // Probe desktopCapturer once to register the app with macOS.
    // Track by the app's executable path hash so it re-probes after rebuilds.
    const flagPath = join(app.getPath('userData'), '.screen-permission-probed');
    const fs = require('fs');
    const appPath = app.getPath('exe');
    const appStat = fs.statSync(appPath);
    const buildKey = `${appPath}:${appStat.size}:${appStat.mtimeMs}`;

    let shouldProbe = true;
    if (fs.existsSync(flagPath)) {
      try {
        const stored = fs.readFileSync(flagPath, 'utf-8');
        if (stored === buildKey) shouldProbe = false;
      } catch {}
    }
    if (shouldProbe) {
      log.info('Probing desktopCapturer to register app with macOS');
      mainWindow?.minimize();
      try {
        await desktopCapturer.getSources({
          types: ['screen'],
          thumbnailSize: { width: 1, height: 1 },
        });
      } catch (e) {
        log.warn('desktopCapturer probe failed:', e);
      }
      try { fs.writeFileSync(flagPath, buildKey); } catch {}
    }
  } else {
    // Screen recording granted — prompt for mic if needed
    const micStatus = systemPreferences.getMediaAccessStatus('microphone');
    log.info('Microphone permission status:', micStatus);
    if (micStatus !== 'granted') {
      const granted = await systemPreferences.askForMediaAccess('microphone');
      log.info('Microphone permission granted:', granted);
    }
  }
}

app.whenReady().then(async () => {
  log.info('App ready');
  initializeManagers();
  createWindow();
  pipelineRunner.setMainWindow(mainWindow!);
  nativeMessaging.setMainWindow(mainWindow!);
  nativeMessaging.setPipelineRunner(pipelineRunner);
  setupIPC();

  await checkPermissions();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', async () => {
  // Stop recording if running before quitting
  if (isRecording) {
    log.info('Stopping recording before quit...');
    try {
      await stopRecording();
    } catch (error) {
      log.error('Error stopping recording on quit:', error);
    }
  }
  shortcutManager?.unregister();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('will-quit', async () => {
  // Ensure recording is stopped
  if (isRecording) {
    log.info('Force stopping recording on quit...');
    try {
      screenRecorder?.reset();
    } catch (error) {
      log.error('Error cleaning up on quit:', error);
    }
  }
  
  // Stop native messaging server
  nativeMessaging?.stop();

  // Release power save blocker
  stopPowerSaveBlock();

  shortcutManager?.unregister();
  globalShortcut.unregisterAll();
  log.info('App quitting');
});
