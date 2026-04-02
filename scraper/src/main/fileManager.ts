import { existsSync, mkdirSync, writeFileSync, readFileSync, readdirSync, statSync } from 'fs';
import { join, basename } from 'path';
import { app } from 'electron';
import log from 'electron-log';
import { AppSettings, DEFAULT_SETTINGS } from './types';

export class FileManager {
  private settingsPath: string;
  private settings: AppSettings;

  constructor() {
    const userDataPath = app.getPath('userData');
    this.settingsPath = join(userDataPath, 'settings.json');
    this.settings = this.loadSettings();

    if (!this.settings.outputDirectory) {
      this.settings.outputDirectory = join(app.getPath('home'), 'ScraperOutput');
    }

    if (!existsSync(this.settings.outputDirectory)) {
      mkdirSync(this.settings.outputDirectory, { recursive: true });
    }

    log.info('FileManager initialized, output directory:', this.settings.outputDirectory);
  }

  private loadSettings(): AppSettings {
    try {
      if (existsSync(this.settingsPath)) {
        const data = readFileSync(this.settingsPath, 'utf-8');
        return { ...DEFAULT_SETTINGS, ...JSON.parse(data) };
      }
    } catch (error) {
      log.error('Failed to load settings:', error);
    }
    return { ...DEFAULT_SETTINGS };
  }

  getSettings(): AppSettings {
    return { ...this.settings };
  }

  async saveSettings(settings: Partial<AppSettings>): Promise<void> {
    this.settings = { ...this.settings, ...settings };
    try {
      const dir = join(app.getPath('userData'));
      if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true });
      }
      writeFileSync(this.settingsPath, JSON.stringify(this.settings, null, 2));
      log.info('Settings saved');
    } catch (error) {
      log.error('Failed to save settings:', error);
      throw error;
    }
  }

  /**
   * Create a session directory for a given URL/domain.
   *
   * v2 structure:
   *   {outputDir}/{YYYY-MM-DD}/{domain}/
   *   ├── recording/
   *   │   └── raw_frames/
   *   ├── frames/
   *   ├── events/
   *   ├── transcript/
   *   ├── timeline/
   *   ├── analysis/
   *   │   ├── pattern/
   *   │   └── style/
   *   ├── alignment/
   *   └── catalogs/
   *
   * A metadata.json is written at the session root on creation and can be
   * updated later (via updateSessionMetadata) with duration/frameCount.
   */
  createSession(url?: string): string {
    const now = new Date();
    const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    // Derive a safe domain slug from the URL when provided
    let domain = 'unknown';
    let hostname = '';
    if (url) {
      try {
        hostname = new URL(url).hostname;
        domain = hostname.replace(/^www\./, '').replace(/[^a-zA-Z0-9.-]/g, '_');
      } catch {
        domain = url.replace(/[^a-zA-Z0-9.-]/g, '_').slice(0, 64);
      }
    }

    // macOS treats folders ending in .app as application bundles — escape it
    if (domain.endsWith('.app')) {
      domain = domain.slice(0, -4) + '_app';
    }

    const sessionPath = join(this.settings.outputDirectory, dateStr, domain);

    // Create all v2 subdirectories
    const subdirs = [
      join(sessionPath, 'recording', 'raw_frames'),
      join(sessionPath, 'frames'),
      join(sessionPath, 'events'),
      join(sessionPath, 'transcript'),
      join(sessionPath, 'timeline'),
      join(sessionPath, 'analysis', 'pattern'),
      join(sessionPath, 'analysis', 'style'),
      join(sessionPath, 'alignment'),
      join(sessionPath, 'catalogs'),
    ];

    for (const dir of subdirs) {
      if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true });
      }
    }

    // Write initial metadata.json
    const metadata = {
      url: url || '',
      domain: hostname || domain,
      timestamp: now.toISOString(),
      viewport: null as { width: number; height: number } | null,
      settings: { ...this.settings },
      duration: null as number | null,
      frameCount: null as number | null,
    };

    writeFileSync(
      join(sessionPath, 'metadata.json'),
      JSON.stringify(metadata, null, 2),
      'utf-8'
    );

    log.info('Session created:', sessionPath);
    return sessionPath;
  }

  /**
   * Update metadata.json at session end with duration and frame count.
   */
  updateSessionMetadata(
    sessionPath: string,
    updates: { duration?: number; frameCount?: number; viewport?: { width: number; height: number } }
  ): void {
    const metadataPath = join(sessionPath, 'metadata.json');
    try {
      let metadata: Record<string, unknown> = {};
      if (existsSync(metadataPath)) {
        metadata = JSON.parse(readFileSync(metadataPath, 'utf-8'));
      }
      if (updates.duration !== undefined) metadata.duration = updates.duration;
      if (updates.frameCount !== undefined) metadata.frameCount = updates.frameCount;
      if (updates.viewport !== undefined) metadata.viewport = updates.viewport;
      writeFileSync(metadataPath, JSON.stringify(metadata, null, 2), 'utf-8');
    } catch (error) {
      log.error('Failed to update session metadata:', error);
    }
  }

  getTodayCount(): { sites: number; date: string } {
    const now = new Date();
    const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const todayPath = join(this.settings.outputDirectory, dateStr);

    if (!existsSync(todayPath)) {
      return { sites: 0, date: dateStr };
    }

    try {
      const folders = readdirSync(todayPath).filter(f => {
        try { return statSync(join(todayPath, f)).isDirectory(); } catch { return false; }
      });
      return { sites: folders.length, date: dateStr };
    } catch {
      return { sites: 0, date: dateStr };
    }
  }

  async savePageData(sessionPath: string, pageData: { html: string; url: string; title: string; timestamp: number }): Promise<void> {
    // In v2, HTML snapshots live in events/
    const eventsDir = join(sessionPath, 'events');
    if (!existsSync(eventsDir)) {
      mkdirSync(eventsDir, { recursive: true });
    }

    writeFileSync(join(eventsDir, 'snapshot.html'), pageData.html, 'utf-8');

    // Also keep metadata.json up-to-date with title
    const metadataPath = join(sessionPath, 'metadata.json');
    try {
      let metadata: Record<string, unknown> = {};
      if (existsSync(metadataPath)) {
        metadata = JSON.parse(readFileSync(metadataPath, 'utf-8'));
      }
      metadata.title = pageData.title;
      metadata.url = pageData.url;
      writeFileSync(metadataPath, JSON.stringify(metadata, null, 2), 'utf-8');
    } catch (e) {
      log.warn('Failed to update metadata with page data:', e);
    }

    log.info('Page data saved');
  }

  getOutputDirectory(): string {
    return this.settings.outputDirectory;
  }

  getSessions(): SessionInfo[] {
    const sessions: SessionInfo[] = [];
    const outputDir = this.settings.outputDirectory;

    if (!existsSync(outputDir)) {
      return sessions;
    }

    try {
      const dateFolders = readdirSync(outputDir).filter(f => {
        try { return statSync(join(outputDir, f)).isDirectory(); } catch { return false; }
      });

      for (const dateFolder of dateFolders) {
        const datePath = join(outputDir, dateFolder);

        // Check for domain subfolders
        const domainFolders = readdirSync(datePath).filter(f => {
          try { return statSync(join(datePath, f)).isDirectory(); } catch { return false; }
        });

        for (const domain of domainFolders) {
          const sitePath = join(datePath, domain);
          const info = this.getSessionInfo(sitePath, dateFolder, domain);
          sessions.push(info);
        }
      }
    } catch (error) {
      log.error('Error reading sessions:', error);
    }

    return sessions.sort((a, b) => b.timestamp - a.timestamp);
  }

  private getSessionInfo(sitePath: string, sessionName: string, domain: string): SessionInfo {
    // v2 paths
    const timelinePath = join(sitePath, 'timeline', 'windows.json');
    const patternDir = join(sitePath, 'analysis', 'pattern');
    const catalogsPatternPath = join(sitePath, 'catalogs', 'patterns.json');

    // v1 legacy paths (backward compat)
    const framesPath = join(sitePath, 'frames');
    const captionsPath = join(sitePath, 'captions');
    const videoPath = join(sitePath, 'video');
    const codePath = join(sitePath, 'code');

    let hasFrames = false;
    let frameCount = 0;
    let hasCaptions = false;
    let captionCount = 0;
    let hasVideo = false;
    let hasCode = false;
    let hasEffects = false;
    let effectCount = 0;
    let hasInteractions = false;
    let interactionCount = 0;
    let hasSummary = false;
    let hasDataset = false;
    let duration = 0;
    let url = '';
    let title = '';
    let timestamp = 0;

    // v2-specific fields
    let windowCount = 0;
    let vlmAnalysisCount = 0;
    let catalogStatus: 'none' | 'partial' | 'complete' = 'none';

    try {
      // ── v2: timeline/windows.json → windowCount ──
      if (existsSync(timelinePath)) {
        try {
          const data = JSON.parse(readFileSync(timelinePath, 'utf-8'));
          windowCount = Array.isArray(data) ? data.length : 0;
        } catch (e) {}
      }

      // ── v2: analysis/pattern/ → vlmAnalysisCount ──
      if (existsSync(patternDir)) {
        try {
          vlmAnalysisCount = readdirSync(patternDir).filter(f => f.endsWith('.json')).length;
        } catch (e) {}
      }

      // ── v2: catalogs/patterns.json → catalogStatus ──
      if (existsSync(catalogsPatternPath)) {
        try {
          const data = JSON.parse(readFileSync(catalogsPatternPath, 'utf-8'));
          if (Array.isArray(data) && data.length > 0) {
            catalogStatus = windowCount > 0 && data.length >= windowCount ? 'complete' : 'partial';
          }
        } catch (e) {}
      }

      // ── frames: try frames/ first, fall back to recording/raw_frames/ ──
      if (existsSync(framesPath)) {
        const frameFiles = readdirSync(framesPath).filter(f => f.endsWith('.png') || f.endsWith('.jpg'));
        if (frameFiles.length > 0) {
          hasFrames = true;
          frameCount = frameFiles.length;
        } else {
          // frames/ exists but is empty — check recording/raw_frames/ too
          const rawFramesPath = join(sitePath, 'recording', 'raw_frames');
          if (existsSync(rawFramesPath)) {
            const rawFiles = readdirSync(rawFramesPath).filter(f => f.endsWith('.png') || f.endsWith('.jpg'));
            hasFrames = rawFiles.length > 0;
            frameCount = rawFiles.length;
          }
        }
      } else {
        // v1 fallback: recording/raw_frames/
        const rawFramesPath = join(sitePath, 'recording', 'raw_frames');
        if (existsSync(rawFramesPath)) {
          const frameFiles = readdirSync(rawFramesPath).filter(f => f.endsWith('.png') || f.endsWith('.jpg'));
          hasFrames = frameFiles.length > 0;
          frameCount = frameFiles.length;
        }
      }

      // ── v1 backward compat: captions/ ──
      if (existsSync(captionsPath)) {
        const captionFiles = readdirSync(captionsPath).filter(f => f.endsWith('.json'));
        hasCaptions = captionFiles.length > 0;
        captionCount = captionFiles.length;
      } else if (vlmAnalysisCount > 0) {
        // v2: analysis counts as captions
        hasCaptions = true;
        captionCount = vlmAnalysisCount;
      }

      // ── v1 backward compat: video/ ──
      if (existsSync(videoPath)) {
        const videoFiles = readdirSync(videoPath).filter(f => f.endsWith('.mov') || f.endsWith('.mp4'));
        hasVideo = videoFiles.length > 0;
      }

      // ── v1 backward compat: code/ ──
      if (existsSync(codePath)) {
        hasCode = existsSync(join(codePath, 'snapshot-start.html')) ||
                  existsSync(join(codePath, 'snapshot-end.html')) ||
                  existsSync(join(codePath, 'snapshot-manual.html'));
      } else {
        // v2: events/snapshot.html
        hasCode = existsSync(join(sitePath, 'events', 'snapshot.html'));
      }

      // ── metadata.json ──
      const metadataPath = join(sitePath, 'metadata.json');
      if (existsSync(metadataPath)) {
        try {
          const metadata = JSON.parse(readFileSync(metadataPath, 'utf-8'));
          url = metadata.url || '';
          title = metadata.title || domain;
          // Support both v1 startTime and v2 ISO timestamp
          if (metadata.startTime) {
            timestamp = metadata.startTime;
          } else if (metadata.timestamp) {
            timestamp = typeof metadata.timestamp === 'number'
              ? metadata.timestamp
              : new Date(metadata.timestamp).getTime();
          }
          duration = metadata.duration || 0;
        } catch (e) {}
      }

      // ── effects: catalog.json or aggregate individual effect files ──
      if (existsSync(join(sitePath, 'effects'))) {
        const catalog = join(sitePath, 'effects', 'catalog.json');
        if (existsSync(catalog)) {
          hasEffects = true;
          try {
            const data = JSON.parse(readFileSync(catalog, 'utf-8'));
            effectCount = Array.isArray(data) ? data.length : 0;
          } catch (e) {}
        } else {
          // No catalog.json — count entries across individual effect files
          const effectFiles = ['css-animations.json', 'scroll-effects.json', 'hover-effects.json'];
          let total = 0;
          for (const ef of effectFiles) {
            const efPath = join(sitePath, 'effects', ef);
            if (existsSync(efPath)) {
              try {
                const data = JSON.parse(readFileSync(efPath, 'utf-8'));
                total += Array.isArray(data) ? data.length : 0;
              } catch (e) {}
            }
          }
          if (total > 0) {
            hasEffects = true;
            effectCount = total;
          }
        }
      }

      // ── interactions: v1 interactions/events.json → v2 events/events.json → v2 events/browser_events.json ──
      if (existsSync(join(sitePath, 'interactions'))) {
        const events = join(sitePath, 'interactions', 'events.json');
        if (existsSync(events)) {
          hasInteractions = true;
          try {
            const data = JSON.parse(readFileSync(events, 'utf-8'));
            interactionCount = Array.isArray(data) ? data.length : 0;
          } catch (e) {}
        }
      } else if (existsSync(join(sitePath, 'events', 'events.json'))) {
        hasInteractions = true;
        try {
          const data = JSON.parse(readFileSync(join(sitePath, 'events', 'events.json'), 'utf-8'));
          interactionCount = Array.isArray(data) ? data.length : 0;
        } catch (e) {}
      } else if (existsSync(join(sitePath, 'events', 'browser_events.json'))) {
        // v2: browser_events.json
        hasInteractions = true;
        try {
          const data = JSON.parse(readFileSync(join(sitePath, 'events', 'browser_events.json'), 'utf-8'));
          const events = data.events || data;
          interactionCount = Array.isArray(events) ? events.length : 0;
        } catch (e) {}
      }

      // ── summary / dataset ──
      hasSummary = existsSync(join(sitePath, 'SUMMARY.md'));
      hasDataset = existsSync(join(sitePath, 'dataset.json')) ||
                  existsSync(join(sitePath, 'catalogs', 'dataset.json'));

      // Fallback timestamp from filesystem
      if (timestamp === 0) {
        try {
          const stat = statSync(sitePath);
          timestamp = stat.mtimeMs;
        } catch (e) {}
      }
    } catch (error) {
      log.error('Error reading session info:', error);
    }

    return {
      path: sitePath,
      name: `${sessionName}/${domain}`,
      domain,
      url,
      title: title || domain,
      timestamp,
      hasVideo,
      hasFrames,
      frameCount,
      hasCaptions,
      captionCount,
      hasCode,
      hasEffects,
      effectCount,
      hasInteractions,
      interactionCount,
      hasSummary,
      hasDataset,
      duration,
      // v2 fields
      windowCount,
      vlmAnalysisCount,
      catalogStatus,
    };
  }
}

interface SessionInfo {
  path: string;
  name: string;
  domain: string;
  url: string;
  title: string;
  timestamp: number;
  hasVideo: boolean;
  hasFrames: boolean;
  frameCount: number;
  hasCaptions: boolean;
  captionCount: number;
  hasCode: boolean;
  hasEffects: boolean;
  effectCount: number;
  hasInteractions: boolean;
  interactionCount: number;
  hasSummary: boolean;
  hasDataset: boolean;
  duration: number;
  // v2 fields
  windowCount: number;
  vlmAnalysisCount: number;
  catalogStatus: 'none' | 'partial' | 'complete';
}
