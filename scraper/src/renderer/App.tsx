import { useState, useEffect, useCallback, useRef } from 'react';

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
}

interface SessionDetails {
  capture: {
    rawFrames: number;
    extractedFrames: number;
    interactionEvents: number;
    effects: number;
    audioDuration: number;
    hasStartSnapshot: boolean;
    hasEndSnapshot: boolean;
    hasTranscript: boolean;
  };
  pipeline: {
    timelineWindows: number;
    windowDuration: number;
    vlmAnalyzed: number;
    vlmTotal: number;
    patternsFound: number;
    styleEntries: number;
    qualityEntries: number;
    eventEntries: number;
    avgSlopScore: number | null;
    antiPatterns: { minor: number; moderate: number; critical: number };
    dominantAesthetic: string | null;
    dominantPrinciple: string | null;
    topAntiPatterns: string[];
  };
  deliverables: { path: string; label: string; count: number }[];
}

declare global {
  interface Window {
    electronAPI: {
      getRecordingStatus: () => Promise<{ isRecording: boolean; sessionPath: string | null }>;
      startRecording: () => Promise<{ success: boolean }>;
      stopRecording: () => Promise<{ success: boolean }>;
      resetRecordingState: () => Promise<{ success: boolean }>;
      openFolder: (folderPath: string) => Promise<{ success: boolean }>;
      selectOutputDirectory: () => Promise<string | null>;
      getSettings: () => Promise<{
        outputDirectory: string;
        frameInterval: number;
        vlmModel: string;
        extractAtEventBoundaries: boolean;
        windowDurationS: number;
        autoRunPipeline: boolean;
        deleteFramesAfterAnalysis: boolean;
      }>;
      getSessions: () => Promise<SessionInfo[]>;
      saveSettings: (settings: Record<string, unknown>) => Promise<{ success: boolean }>;
      windowMinimize: () => Promise<void>;
      windowMaximize: () => Promise<void>;
      windowClose: () => Promise<void>;
      windowIsMaximized: () => Promise<boolean>;
      onRecordingStarted: (callback: (data: { sessionPath: string }) => void) => void;
      onRecordingStopped: (callback: (data: { videoPath: string }) => void) => void;
      onRecordingError: (callback: (data: { error: string }) => void) => void;
      onProcessingStarted: (callback: () => void) => void;
      onFramesExtracted: (callback: (data: { count: number }) => void) => void;
      onCaptionsGenerated: (callback: (data: { count: number }) => void) => void;
      onProcessingComplete: (callback: (data: { sessionPath: string }) => void) => void;
      onProcessingError: (callback: (data: { error: string }) => void) => void;
      getFrameCount: () => Promise<number>;
      getTodayCount: () => Promise<{ sites: number; date: string }>;
      onFrameCountUpdate: (callback: (data: { count: number }) => void) => void;
      runPipeline: (sessionPath: string) => Promise<{ started: boolean }>;
      cancelPipeline: () => Promise<{ cancelled: boolean }>;
      onPipelineStatusUpdate: (callback: (status: any) => void) => void;
      onInteractionStateUpdate: (callback: (states: any) => void) => void;
      getSessionDetails: (sessionPath: string) => Promise<SessionDetails>;
      getScreenPermission: () => Promise<string>;
      openScreenRecordingSettings: () => Promise<void>;
      restartApp: () => Promise<void>;
      compileTrainingData: (sessionPaths: string[]) => Promise<{ success: boolean; outputDir?: string; error?: string }>;
      getUnprocessedSessions: () => Promise<Array<{ path: string; domain: string; date: string }>>;
      runBatchPipeline: (sessionPaths: string[]) => Promise<{ started: boolean; count: number }>;
      getBatchPipelineStatus: () => Promise<any>;
      onBatchPipelineStatusUpdate: (callback: (status: any) => void) => void;
      clearPipelineData: (sessionPath: string) => Promise<{ success: boolean }>;
      checkSystemSetup: () => Promise<Record<string, { ok: boolean; detail: string; fix?: string }>>;
      getPipelineMonitor: () => Promise<any>;
    };
  }
}

type AppState = 'idle' | 'recording' | 'processing' | 'complete';

// ─── Prompt Library ───
interface PromptTemplate {
  id: string;
  title: string;
  category: 'pipeline' | 'data' | 'errors' | 'dependencies' | 'insights' | 'system';
  keywords: string[];
  template: string;
}

const PROMPT_LIBRARY: PromptTemplate[] = [
  // Pipeline
  { id: 'p1', title: 'Pipeline Status Overview', category: 'pipeline', keywords: ['status', 'progress', 'running', 'batch'],
    template: 'Show me the current pipeline status for all sessions. Which ones are complete, which are still processing, and which have errors?' },
  { id: 'p2', title: 'Re-run Failed Pipeline', category: 'pipeline', keywords: ['retry', 'failed', 'error', 'rerun'],
    template: 'Identify all sessions where the pipeline failed or is incomplete. For each one, tell me what step failed and why, then re-run them.' },
  { id: 'p3', title: 'Pipeline Performance Analysis', category: 'pipeline', keywords: ['slow', 'performance', 'time', 'speed'],
    template: 'Analyze the pipeline processing times across all sessions. Which step is the bottleneck? What is the average VLM analysis time per frame?' },
  { id: 'p4', title: 'Batch All Unprocessed', category: 'pipeline', keywords: ['batch', 'unprocessed', 'all', 'queue'],
    template: 'Find all sessions that have raw frames but no catalogs yet. List them and run the pipeline for all of them in batch mode.' },
  // Data Quality
  { id: 'd1', title: 'Quality Tier Report', category: 'data', keywords: ['quality', 'tier', 'gold', 'silver', 'bronze'],
    template: 'Generate a quality report across all processed sessions. How many windows are gold/silver/bronze? Which sessions have the highest gold ratio?' },
  { id: 'd2', title: 'Slop Score Analysis', category: 'data', keywords: ['slop', 'score', 'anti-pattern', 'quality'],
    template: 'Analyze the slop scores across all sessions. Which sessions have the highest slop? What are the most common anti-patterns detected?' },
  { id: 'd3', title: 'Alignment Coverage', category: 'data', keywords: ['alignment', 'narration', 'claims', 'match'],
    template: 'Check the alignment data quality. How many sessions have non-empty keyClaims? What is the distribution of styleMatch values (full/partial/mismatch)?' },
  { id: 'd4', title: 'Schema Version Check', category: 'data', keywords: ['schema', 'version', 'drift', 'compatibility'],
    template: 'Scan all session metadata.json files for schema version mismatches. Are there any sessions with outdated catalogSchemaVersion that need re-processing?' },
  // Errors & Debugging
  { id: 'e1', title: 'Window Error Summary', category: 'errors', keywords: ['window', 'error', 'failed', 'crash'],
    template: 'Collect all window-level errors across sessions. Group by error type (vlm_timeout, vlm_crash, frame_missing, vlm_parse). Which error type is most common?' },
  { id: 'e2', title: 'Broken Path Detection', category: 'errors', keywords: ['path', 'broken', 'absolute', 'missing'],
    template: 'Scan all windows.json files for broken or absolute file paths. Are there any sessions where frame paths don\'t resolve to actual files on disk?' },
  { id: 'e3', title: 'VLM Server Health', category: 'errors', keywords: ['vlm', 'server', 'gpu', 'memory', 'crash'],
    template: 'Check the VLM server health. Has it crashed during any recent pipeline runs? How many GPU flushes / restarts happened? What is the current memory usage?' },
  // Dependencies
  { id: 'dep1', title: 'System Health Check', category: 'dependencies', keywords: ['setup', 'dependencies', 'health', 'check'],
    template: 'Run a full system health check. Are all dependencies installed (Python, MLX-VLM, Whisper, Chrome extension)? Report any issues with fix commands.' },
  { id: 'dep2', title: 'Disk Space Report', category: 'dependencies', keywords: ['disk', 'space', 'storage', 'size'],
    template: 'Check the output directory size. How much disk space are raw frames using vs. analysis results? Which sessions are the largest? Should I delete frames after analysis?' },
  // Insights
  { id: 'i1', title: 'Aesthetic Patterns Summary', category: 'insights', keywords: ['aesthetic', 'pattern', 'style', 'movement'],
    template: 'Summarize the aesthetic patterns across all processed sessions. What are the most common art movements, color profiles, and motion styles observed?' },
  { id: 'i2', title: 'Session Comparison', category: 'insights', keywords: ['compare', 'difference', 'similar', 'contrast'],
    template: 'Compare the last 5 processed sessions. How do they differ in style, motion density, sophistication score, and quality tier distribution?' },
  { id: 'i3', title: 'Training Data Readiness', category: 'insights', keywords: ['training', 'ready', 'compile', 'export'],
    template: 'Assess training data readiness. How many sessions are fully processed? What is the overall gold/silver/bronze distribution? Are there enough high-quality records for training?' },
  // System
  { id: 's1', title: 'Session Directory Audit', category: 'system', keywords: ['directory', 'structure', 'audit', 'files'],
    template: 'Audit the session directory structure. Are there any sessions with missing or incomplete directories? Which sessions have all expected output files?' },
  { id: 's2', title: 'Metadata Consistency Check', category: 'system', keywords: ['metadata', 'consistency', 'counts', 'mismatch'],
    template: 'Check metadata consistency across sessions. Do the catalog counts in metadata.json match the actual file contents? Flag any mismatches.' },
];

function App() {
  const [state, setState] = useState<AppState>('idle');
  const [sessionPath, setSessionPath] = useState<string | null>(null);
  const [duration, setDuration] = useState(0);
  const [frameCount, setFrameCount] = useState(0);
  const [captionCount, setCaptionCount] = useState(0);
  const [outputDir, setOutputDir] = useState<string>('');
  const [isMaximized, setIsMaximized] = useState(false);
  const [settings, setSettings] = useState({
    outputDirectory: '',
    frameInterval: 2,
    vlmModel: '',
    extractAtEventBoundaries: true,
    windowDurationS: 2,
    autoRunPipeline: false,
    deleteFramesAfterAnalysis: false,
  });
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [frameCountLive, setFrameCountLive] = useState(0);
  const [todayCount, setTodayCount] = useState({ sites: 0, date: '' });
  const [pipelineStatusMap, setPipelineStatusMap] = useState<Record<string, any>>({});
  const [interactionStates, setInteractionStates] = useState<any>(null);
  const [expandedSessionPath, setExpandedSessionPath] = useState<string | null>(null);
  const [sessionDetailsMap, setSessionDetailsMap] = useState<Record<string, SessionDetails>>({});
  const [showSettings, setShowSettings] = useState(false);
  const [pipelineElapsedMap, setPipelineElapsedMap] = useState<Record<string, number>>({});
  const [compileStatus, setCompileStatus] = useState<'idle' | 'running' | 'complete' | 'error'>('idle');
  const [compileError, setCompileError] = useState<string | null>(null);
  const [compileOutputDir, setCompileOutputDir] = useState<string | null>(null);
  const [screenPermission, setScreenPermission] = useState<string>('unknown');
  const [showSetup, setShowSetup] = useState(false);
  const [setupChecks, setSetupChecks] = useState<Record<string, { ok: boolean; detail: string; fix?: string }> | null>(null);
  const [setupLoading, setSetupLoading] = useState(false);
  const [batchStatus, setBatchStatus] = useState<any>(null);
  const [unprocessedCount, setUnprocessedCount] = useState(0);
  const [confirmClearPath, setConfirmClearPath] = useState<string | null>(null);
  // Monitor data merged into dashboard
  const [monitorData, setMonitorData] = useState<any>(null);
  const monitorIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Prompt library
  const [showPrompts, setShowPrompts] = useState(false);
  const [promptSearch, setPromptSearch] = useState('');
  const [copiedPromptId, setCopiedPromptId] = useState<string | null>(null);

  const handleRunBatch = async () => {
    const unprocessed = await window.electronAPI.getUnprocessedSessions()
    if (unprocessed.length === 0) return
    await window.electronAPI.runBatchPipeline(unprocessed.map(s => s.path))
  }

  const handleClearPipeline = async (sessionPath: string) => {
    await window.electronAPI.clearPipelineData(sessionPath);
    setConfirmClearPath(null);
    loadSessions();
    const details = await window.electronAPI.getSessionDetails(sessionPath);
    setSessionDetailsMap(prev => ({ ...prev, [sessionPath]: details }));
    window.electronAPI.getUnprocessedSessions?.().then(s => setUnprocessedCount(s.length));
  };

  const handleCompileTraining = async () => {
    const allPaths = sessions.map(s => s.path)
    if (allPaths.length === 0) return
    setCompileStatus('running')
    setCompileError(null)
    setCompileOutputDir(null)
    try {
      const result = await window.electronAPI.compileTrainingData(allPaths)
      if (result.success) {
        setCompileStatus('complete')
        setCompileOutputDir(result.outputDir || null)
      } else {
        setCompileStatus('error')
        setCompileError(result.error || 'Unknown error')
      }
    } catch (err: any) {
      setCompileStatus('error')
      setCompileError(err.message || String(err))
    }
  }

  const loadSessions = async () => {
    const s = await window.electronAPI.getSessions();
    setSessions(s);
    const today = await window.electronAPI.getTodayCount();
    setTodayCount(today);
  };

  const selectedSession = expandedSessionPath ? sessions.find(s => s.path === expandedSessionPath) || null : null;
  const sessionDetails = expandedSessionPath ? sessionDetailsMap[expandedSessionPath] || null : null;

  const loadSessionDetails = useCallback(async (session: SessionInfo) => {
    try {
      const details = await window.electronAPI.getSessionDetails(session.path);
      setSessionDetailsMap(prev => ({ ...prev, [session.path]: details }));
    } catch (err) {
      console.error('Failed to load session details:', err);
    }
  }, []);

  const toggleSession = useCallback((session: SessionInfo) => {
    setExpandedSessionPath(prev => {
      if (prev === session.path) return null;
      if (!sessionDetailsMap[session.path]) {
        loadSessionDetails(session);
      }
      return session.path;
    });
  }, [sessionDetailsMap, loadSessionDetails]);

  useEffect(() => {
    if (expandedSessionPath) {
      const session = sessions.find(s => s.path === expandedSessionPath);
      if (session) loadSessionDetails(session);
    }
  }, [expandedSessionPath, sessions, loadSessionDetails]);

  // Register IPC listeners once on mount
  useEffect(() => {
    const init = async () => {
      const status = await window.electronAPI.getRecordingStatus();
      if (status.isRecording) {
        setState('recording');
        setSessionPath(status.sessionPath);
      }

      const loadedSettings = await window.electronAPI.getSettings();
      setSettings(loadedSettings);
      setOutputDir(loadedSettings.outputDirectory);

      const maxed = await window.electronAPI.windowIsMaximized();
      setIsMaximized(maxed);

      loadSessions();
    };

    init();

    window.electronAPI.onFrameCountUpdate?.((data) => {
      setFrameCountLive(data.count);
    });

    window.electronAPI.onRecordingStarted((data) => {
      setState('recording');
      setSessionPath(data.sessionPath);
      setDuration(0);
      setFrameCountLive(0);
    });

    window.electronAPI.onRecordingStopped(() => {
      setState('processing');
    });

    window.electronAPI.onProcessingStarted(() => {
      setState('processing');
    });

    window.electronAPI.onFramesExtracted((data) => {
      setFrameCount(data.count);
    });

    window.electronAPI.onCaptionsGenerated((data) => {
      setCaptionCount(data.count);
    });

    window.electronAPI.onProcessingComplete((data) => {
      setState('complete');
      setSessionPath(data.sessionPath);
      loadSessions();
    });

    window.electronAPI.onRecordingError((data) => {
      console.error('Recording error:', data.error);
      setState('idle');
    });

    window.electronAPI.onProcessingError((data) => {
      console.error('Processing error:', data.error);
      setState('idle');
    });

    window.electronAPI.onPipelineStatusUpdate?.((status: any) => {
      if (status.sessionPath) {
        setPipelineStatusMap(prev => ({ ...prev, [status.sessionPath]: status }));
      }
    });
    window.electronAPI.onInteractionStateUpdate?.((states: any) => setInteractionStates(states));
    window.electronAPI.onBatchPipelineStatusUpdate?.((status: any) => {
      setBatchStatus(status);
      if (status.state === 'complete' || status.state === 'cancelled') loadSessions();
    });
    window.electronAPI.getUnprocessedSessions?.().then(s => setUnprocessedCount(s.length));

    // Start monitor polling for dashboard (merged from Monitor tab)
    const fetchMonitor = async () => {
      try { setMonitorData(await window.electronAPI.getPipelineMonitor()) } catch {}
    };
    fetchMonitor();
    const monitorTimer = setInterval(fetchMonitor, 10000);

    return () => clearInterval(monitorTimer);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    window.electronAPI.getScreenPermission().then(setScreenPermission);
  }, []);

  useEffect(() => {
    const statuses = Object.values(pipelineStatusMap);
    const anyFinished = statuses.some(s => s?.state === 'complete' || s?.state === 'error');
    if (anyFinished) {
      loadSessions();
      if (selectedSession) {
        loadSessionDetails(selectedSession);
      }
      window.electronAPI.getUnprocessedSessions?.().then(s => setUnprocessedCount(s.length));
    }
  }, [pipelineStatusMap]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const timer = setInterval(() => {
      if (state === 'recording') {
        setDuration(d => d + 1);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [state]);

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showPrompts) setShowPrompts(false);
        else if (showSetup) setShowSetup(false);
        else if (showSettings) setShowSettings(false);
        else if (expandedSessionPath) setExpandedSessionPath(null);
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [showSettings, showSetup, showPrompts, expandedSessionPath]);

  useEffect(() => {
    const runningPaths = Object.entries(pipelineStatusMap)
      .filter(([, s]) => s?.state === 'running' && s.startedAt)
      .map(([p]) => p);

    if (runningPaths.length === 0) return;

    const timer = setInterval(() => {
      setPipelineElapsedMap(prev => {
        const next = { ...prev };
        for (const p of runningPaths) {
          const s = pipelineStatusMap[p];
          if (s?.state === 'running' && s.startedAt) {
            next[p] = Math.floor((Date.now() - s.startedAt) / 1000);
          }
        }
        return next;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [pipelineStatusMap]);

  useEffect(() => {
    for (const [p, s] of Object.entries(pipelineStatusMap)) {
      if ((s?.state === 'complete' || s?.state === 'error') && s.startedAt && s.completedAt) {
        setPipelineElapsedMap(prev => ({ ...prev, [p]: Math.floor((s.completedAt - s.startedAt) / 1000) }));
      }
    }
  }, [pipelineStatusMap]);

  const handleToggleRecording = async () => {
    if (state === 'recording') {
      await window.electronAPI.stopRecording();
    } else {
      await window.electronAPI.startRecording();
    }
  };

  const handleOpenFolder = async (path: string) => {
    await window.electronAPI.openFolder(path);
  };

  const handleSelectOutput = async () => {
    const dir = await window.electronAPI.selectOutputDirectory();
    if (dir) {
      await window.electronAPI.saveSettings({ outputDirectory: dir });
      setSettings(s => ({ ...s, outputDirectory: dir }));
      setOutputDir(dir);
      loadSessions();
    }
  };

  const handleMinimize = () => window.electronAPI.windowMinimize();
  const handleMaximize = async () => {
    await window.electronAPI.windowMaximize();
    const maxed = await window.electronAPI.windowIsMaximized();
    setIsMaximized(maxed);
  };
  const handleClose = () => window.electronAPI.windowClose();

  const formatDuration = (seconds: number) => {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const formatDate = (timestamp: number) => {
    const d = new Date(timestamp);
    return d.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });
  };

  const formatNumber = (n: number) => {
    if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k+`;
    return n.toString();
  };

  const handleRefresh = () => {
    loadSessions();
    if (selectedSession) loadSessionDetails(selectedSession);
  };

  const getStatusText = () => {
    switch (state) {
      case 'idle': return 'Ready';
      case 'recording': return 'Recording';
      case 'processing': return 'Processing';
      case 'complete': return 'Complete';
    }
  };

  const STEP_LABELS: Record<number, string> = {
    1: 'Transcribe & Extract',
    2: 'Timeline Assembly',
    3: 'VLM Analysis',
    4: 'Narration Alignment',
    5: 'Catalog Compilation',
  };

  const getSlopColor = (score: number) => {
    if (score < 0.3) return 'slop-low';
    if (score < 0.6) return 'slop-medium';
    return 'slop-high';
  };

  const getSlopLabel = (score: number) => {
    if (score < 0.3) return 'low';
    if (score < 0.6) return 'moderate';
    return 'high';
  };

  const handleCopyPrompt = (pt: PromptTemplate) => {
    navigator.clipboard.writeText(pt.template);
    setCopiedPromptId(pt.id);
    setTimeout(() => setCopiedPromptId(null), 2000);
  };

  const filteredPrompts = promptSearch.trim()
    ? PROMPT_LIBRARY.filter(p =>
        p.title.toLowerCase().includes(promptSearch.toLowerCase()) ||
        p.keywords.some(k => k.includes(promptSearch.toLowerCase())) ||
        p.category.includes(promptSearch.toLowerCase())
      )
    : PROMPT_LIBRARY;

  // Get monitor data for a session by domain/date match
  const getMonitorSession = (session: SessionInfo) => {
    if (!monitorData?.sessions) return null;
    const pathParts = session.path.split('/');
    const domain = session.domain;
    return monitorData.sessions.find((s: any) => s.domain === domain) || null;
  };

  // Compute session pipeline status for visual badges
  const getSessionStatus = (session: SessionInfo) => {
    const ps = pipelineStatusMap[session.path];
    const ms = getMonitorSession(session);
    const catalogStatus = (session as any).catalogStatus;

    if (ps?.state === 'running') return 'running';
    if (ps?.state === 'error') return 'error';
    if (catalogStatus === 'complete' || (ms?.hasCatalogs && ms?.analyzedFrames >= ms?.totalFrames)) return 'complete';
    if (catalogStatus === 'partial' || (ms?.analyzedFrames > 0)) return 'partial';
    if (session.frameCount > 0) return 'captured';
    return 'empty';
  };

  const getSessionStatusTag = (status: string) => {
    switch (status) {
      case 'running': return { label: 'Processing', cls: 'tag-running' };
      case 'error': return { label: 'Error', cls: 'tag-error' };
      case 'complete': return { label: 'Ready', cls: 'tag-success' };
      case 'partial': return { label: 'Partial', cls: 'tag-warning' };
      case 'captured': return { label: 'Captured', cls: 'tag-neutral' };
      default: return { label: 'Empty', cls: 'tag-dim' };
    }
  };

  // Category display info
  const CATEGORY_META: Record<string, { label: string; icon: string }> = {
    pipeline: { label: 'Pipeline', icon: '\u2699' },
    data: { label: 'Data Quality', icon: '\u2605' },
    errors: { label: 'Errors', icon: '\u26A0' },
    dependencies: { label: 'Dependencies', icon: '\u2713' },
    insights: { label: 'Insights', icon: '\u2604' },
    system: { label: 'System', icon: '\u2318' },
  };

  return (
    <div className="app">
      <div className="title-bar">
        <span className="title-bar-title">Web Curator</span>
        <div className="title-bar-controls">
          <button className="title-bar-btn" onClick={handleMinimize} title="Minimize window">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor">
              <rect x="2" y="5.5" width="8" height="1" />
            </svg>
          </button>
          <button className="title-bar-btn" onClick={handleMaximize} title={isMaximized ? "Restore window size" : "Maximize window"}>
            {isMaximized ? (
              <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor">
                <path d="M3 1h6v2h2v6H9v2H1V5h2V1zm1 2v1h5v5h1V3H4zm-2 2v5h5V5H2z"/>
              </svg>
            ) : (
              <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor">
                <rect x="1.5" y="1.5" width="9" height="9" fill="none" stroke="currentColor" strokeWidth="1"/>
              </svg>
            )}
          </button>
          <button className="title-bar-btn close" onClick={handleClose} title="Close application">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor">
              <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="1.5" fill="none"/>
            </svg>
          </button>
        </div>
      </div>

      <div className="main-content">
        <div className="header">
          <div className="header-top">
            <div className="header-left">
              <div className={`status-badge ${state}`}>
                <span className={`status-dot ${state}`}></span>
                {getStatusText()}
                {state === 'recording' && ` \u2022 ${formatDuration(duration)}`}
              </div>
              <div className="today-count">
                <span className="today-count-number">{todayCount.sites}</span>
                <span className="today-count-label">today</span>
              </div>
              {/* Screen capture status — moved from footer center to header left */}
              <div
                className={`capture-status ${screenPermission === 'granted' ? 'granted' : 'denied'}`}
                onClick={async () => {
                  if (screenPermission !== 'granted') {
                    await window.electronAPI.openScreenRecordingSettings();
                  }
                }}
                title={screenPermission === 'granted' ? 'Screen recording permission is enabled' : 'Screen recording not granted \u2014 click to open settings'}
              >
                <span className={`capture-dot ${screenPermission === 'granted' ? 'dot-green' : 'dot-red'}`} />
                <span className="capture-label">
                  {screenPermission === 'granted' ? 'Capture ready' : 'Capture off'}
                </span>
              </div>
            </div>
            <div className="output-dir" onClick={handleSelectOutput} title="Click to change output directory" style={{ cursor: 'pointer' }}>
              {outputDir.split('/').slice(-2).join('/')}
            </div>
          </div>
        </div>

        {state === 'recording' && (
          <div className="recording-live">
            <div className="live-counter">
              <span className="live-dot"></span>
              <span className="live-label">RECORDING</span>
            </div>
            <div className="live-stats-row">
              <div className="live-stat">
                <span className="live-stat-value">{frameCountLive}</span>
                <span className="live-stat-label">frames captured</span>
              </div>
              <div className="live-stat">
                <span className="live-stat-value">{formatDuration(duration)}</span>
                <span className="live-stat-label">duration</span>
              </div>
            </div>
          </div>
        )}

        {state === 'recording' && interactionStates && (
          <div className="interaction-checklist">
            <h3>Capture Coverage</h3>
            {Object.entries(interactionStates).map(([key, value]) => (
              <div key={key} className={`checklist-state-item ${value ? 'done' : ''}`}>
                {value ? '\u2713' : '\u25CB'} {key.replace(/([A-Z])/g, ' $1').toLowerCase()}
              </div>
            ))}
          </div>
        )}

        <div className="sessions-section">
          <div className="section-header">
            <h2 className="section-title">Recorded Projects</h2>
            <div className="section-header-actions">
              {unprocessedCount > 0 && (!batchStatus || batchStatus.state === 'idle' || batchStatus.state === 'complete') && (
                <button className="btn btn-sm btn-primary" onClick={handleRunBatch} title="Run the 5-step analysis pipeline on all unprocessed sessions">
                  Run Pipeline for All ({unprocessedCount})
                </button>
              )}
              {batchStatus?.state === 'running' && (
                <button className="btn btn-sm btn-danger" onClick={() => window.electronAPI.cancelPipeline()} title="Stop the current batch pipeline run">
                  Cancel Batch
                </button>
              )}
              {compileStatus === 'running' ? (
                <button className="btn btn-sm btn-secondary" disabled title="Compiling training records from all sessions">Compiling...</button>
              ) : (
                <button className="btn btn-sm btn-secondary" onClick={handleCompileTraining} title="Compile all processed sessions into training-ready records">
                  {compileStatus === 'error' ? 'Retry Compile' : compileStatus === 'complete' ? 'Re-compile' : 'Compile Training Data'}
                </button>
              )}
              {compileStatus === 'error' && compileError && (
                <span className="compile-inline-error" title={compileError}>Compile failed</span>
              )}
              {compileStatus === 'complete' && compileOutputDir && (
                <button className="link-button" onClick={() => window.electronAPI.openFolder(compileOutputDir)} title="Open the compiled training data output folder">Open output</button>
              )}
              <button className="btn btn-sm btn-secondary" onClick={handleRefresh} title="Reload the session list from disk">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" style={{ marginRight: 4 }}>
                  <path d="M17.65 6.35C16.2 4.9 14.21 4 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08c-.82 2.33-3.04 4-5.65 4-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z"/>
                </svg>
                Refresh
              </button>
            </div>
          </div>

          {/* Batch progress */}
          {batchStatus?.state === 'running' && (() => {
            const currentPath = batchStatus.currentSessionPath;
            const currentPs = currentPath ? pipelineStatusMap[currentPath] : null;
            return (
              <div className="batch-progress">
                <div className="batch-progress-header">
                  <span className="batch-progress-title">
                    <span className="spinner-inline" /> Batch: {batchStatus.currentSession || '...'}
                  </span>
                  <span className="batch-progress-counter">
                    Session {batchStatus.completedSessions + 1} of {batchStatus.totalSessions}
                    {batchStatus.failedSessions > 0 && <span className="batch-failed"> \u00B7 {batchStatus.failedSessions} failed</span>}
                  </span>
                </div>
                <div className="progress-bar batch-overall-bar">
                  <div className="progress-fill animated" style={{ width: `${((batchStatus.completedSessions + (currentPs ? 0.5 : 0)) / batchStatus.totalSessions) * 100}%` }} />
                </div>
                {currentPs && (
                  <div className="batch-step-detail">
                    <div className="batch-steps-row">
                      {[1, 2, 3, 4, 5].map((step) => {
                        const stepStatus = currentPs.stepProgress?.[`step${step}`] || 'pending';
                        return (
                          <div key={step} className={`batch-step-pill ${stepStatus}`}>
                            <span className="batch-step-icon">
                              {stepStatus === 'complete' ? '\u2713' : stepStatus === 'running' ? '\u25CF' : stepStatus === 'error' ? '\u2717' : '\u25CB'}
                            </span>
                            <span className="batch-step-name">{STEP_LABELS[step]}</span>
                          </div>
                        );
                      })}
                    </div>
                    {currentPs.vlmStatus && (
                      <div className="batch-vlm-progress">
                        <div className="batch-vlm-text">
                          <span>VLM: {currentPs.vlmStatus.framesProcessed}/{currentPs.vlmStatus.analyzableFrames ?? currentPs.vlmStatus.framesTotal} frames{currentPs.vlmStatus.skippedFrames ? ` (${currentPs.vlmStatus.skippedFrames} skipped)` : ''}</span>
                          <span className="batch-vlm-meta">
                            {currentPs.vlmStatus.avgFrameMs > 0 && (
                              <>{(currentPs.vlmStatus.avgFrameMs / 1000).toFixed(1)}s/frame</>
                            )}
                            {currentPs.vlmStatus.estimatedRemainingMs > 0 && (
                              <> \u00B7 ~{formatDuration(Math.ceil(currentPs.vlmStatus.estimatedRemainingMs / 1000))} left</>
                            )}
                          </span>
                        </div>
                        <div className="progress-bar">
                          <div
                            className={`progress-fill frames${currentPs.vlmStatus.framesProcessed >= (currentPs.vlmStatus.analyzableFrames ?? currentPs.vlmStatus.framesTotal) && currentPs.vlmStatus.framesProcessed > 0 ? ' complete' : ' animated'}`}
                            style={{ width: `${(currentPs.vlmStatus.analyzableFrames ?? currentPs.vlmStatus.framesTotal) > 0 ? (currentPs.vlmStatus.framesProcessed / (currentPs.vlmStatus.analyzableFrames ?? currentPs.vlmStatus.framesTotal)) * 100 : 0}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}
                {batchStatus.results.length > 0 && (
                  <div className="batch-log">
                    {batchStatus.results.slice(-5).map((r: any, i: number) => (
                      <div key={i} className={`batch-log-entry ${r.status}`}>
                        <span className="batch-log-icon">{r.status === 'complete' ? '\u2713' : '\u2717'}</span>
                        <span className="batch-log-domain">{r.domain}</span>
                        {r.error && <span className="batch-log-error">{r.error.slice(0, 60)}</span>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}
          {batchStatus?.state === 'cancelled' && (
            <div className="batch-complete batch-cancelled">
              Batch cancelled: {batchStatus.completedSessions} processed, {batchStatus.totalSessions - batchStatus.completedSessions - batchStatus.failedSessions} remaining
              {batchStatus.failedSessions > 0 && `, ${batchStatus.failedSessions} failed`}
            </div>
          )}
          {batchStatus?.state === 'complete' && (
            <div className="batch-complete">
              Batch complete: {batchStatus.completedSessions} processed{batchStatus.failedSessions > 0 ? `, ${batchStatus.failedSessions} failed` : ''}
            </div>
          )}

          {sessions.length === 0 ? (
            <div className="empty-state">
              <p>No recordings yet. Use the Chrome extension to start recording.</p>
            </div>
          ) : (
            <div className="sessions-list">
              {sessions.map((session) => {
                const isExpanded = expandedSessionPath === session.path;
                const details = sessionDetailsMap[session.path] || null;
                const sessionStatus = getSessionStatus(session);
                const statusTag = getSessionStatusTag(sessionStatus);
                const ms = getMonitorSession(session);
                const ps = pipelineStatusMap[session.path];

                const detailHasCaptureData = details && (
                  details.capture.rawFrames > 0 ||
                  details.capture.interactionEvents > 0 ||
                  details.capture.effects > 0
                );

                const detailHasPipelineData = details && (
                  details.pipeline.timelineWindows > 0 ||
                  details.pipeline.vlmAnalyzed > 0
                );

                const detailHasInsights = details && (
                  details.pipeline.dominantAesthetic ||
                  details.pipeline.dominantPrinciple ||
                  details.pipeline.avgSlopScore !== null ||
                  details.pipeline.topAntiPatterns.length > 0
                );

                const detailTotalAntiPatterns = details
                  ? details.pipeline.antiPatterns.minor +
                    details.pipeline.antiPatterns.moderate +
                    details.pipeline.antiPatterns.critical
                  : 0;

                // Compute mini progress bar from monitor data or pipeline status
                const miniProgress = (() => {
                  if (ps?.vlmStatus) {
                    const total = ps.vlmStatus.analyzableFrames ?? ps.vlmStatus.framesTotal;
                    return total > 0 ? Math.round((ps.vlmStatus.framesProcessed / total) * 100) : 0;
                  }
                  if (ms) {
                    return ms.totalFrames > 0 ? Math.round((ms.analyzedFrames / ms.totalFrames) * 100) : 0;
                  }
                  return 0;
                })();

                return (
                  <div key={session.path} className={`session-accordion ${isExpanded ? 'expanded' : ''}`}>
                    <div
                      className={`session-card ${isExpanded ? 'selected' : ''}`}
                      onClick={() => toggleSession(session)}
                      onDoubleClick={() => handleOpenFolder(session.path)}
                    >
                      <div className="session-header">
                        <span className="session-domain">{session.domain}</span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span className="session-date">{formatDate(session.timestamp)}</span>
                          {isExpanded && (
                            <button
                              className="accordion-close-btn"
                              onClick={(e) => { e.stopPropagation(); setExpandedSessionPath(null); }}
                              title="Collapse this session detail"
                            >
                              <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor">
                                <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="1.5" fill="none"/>
                              </svg>
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="session-url">{session.url}</div>
                      <div className="session-summary-row">
                        {/* Pipeline status tag */}
                        <span className={`session-tag ${statusTag.cls}`}>
                          {sessionStatus === 'running' && <span className="spinner-micro" />}
                          {statusTag.label}
                        </span>
                        {session.frameCount > 0 && (
                          <span className="session-tag">{formatNumber(session.frameCount)} frames</span>
                        )}
                        {session.interactionCount > 0 && (
                          <span className="session-tag">{formatNumber(session.interactionCount)} events</span>
                        )}
                        {/* Mini progress bar for at-a-glance visual */}
                        {(sessionStatus === 'running' || sessionStatus === 'partial' || sessionStatus === 'complete') && (
                          <span className="session-mini-progress" title={`Pipeline: ${miniProgress}% analyzed`}>
                            <span className={`session-mini-bar ${sessionStatus === 'complete' ? 'bar-complete' : sessionStatus === 'running' ? 'bar-running' : ''}`} style={{ width: `${miniProgress}%` }} />
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Accordion detail panel */}
                    {isExpanded && (
                      <div className="accordion-detail">
                        {!details ? (
                          <div className="loading-skeleton">
                            <div className="skeleton-line" style={{ width: '60%' }} />
                            <div className="skeleton-line" style={{ width: '80%' }} />
                            <div className="skeleton-line" style={{ width: '45%' }} />
                          </div>
                        ) : (
                          <>
                            <div className="detail-card-body">
                              {detailHasCaptureData && (
                                <div className="detail-column">
                                  <div className="detail-column-label">CAPTURE</div>
                                  <div className="detail-column-items">
                                    {details.capture.rawFrames > 0 && (
                                      <div className="detail-stat">
                                        <span className="detail-bullet" />
                                        {formatNumber(details.capture.rawFrames)} frames captured
                                        {details.capture.extractedFrames > 0 && (
                                          <span className="detail-secondary"> ({details.capture.extractedFrames} extracted)</span>
                                        )}
                                      </div>
                                    )}
                                    {details.capture.interactionEvents > 0 && (
                                      <div className="detail-stat">
                                        <span className="detail-bullet" />
                                        {formatNumber(details.capture.interactionEvents)} interaction events
                                      </div>
                                    )}
                                    {details.capture.effects > 0 && (
                                      <div className="detail-stat">
                                        <span className="detail-bullet" />
                                        {details.capture.effects} CSS effects detected
                                      </div>
                                    )}
                                    {details.capture.audioDuration > 0 && (
                                      <div className="detail-stat">
                                        <span className="detail-bullet" />
                                        {details.capture.audioDuration.toFixed(1)}s narration recorded
                                      </div>
                                    )}
                                    {(details.capture.hasStartSnapshot || details.capture.hasEndSnapshot) && (
                                      <div className="detail-stat">
                                        <span className="detail-bullet" />
                                        HTML snapshots: {[
                                          details.capture.hasStartSnapshot && 'start',
                                          details.capture.hasEndSnapshot && 'end',
                                        ].filter(Boolean).join(' + ')}
                                      </div>
                                    )}
                                    {details.capture.hasTranscript && (
                                      <div className="detail-stat">
                                        <span className="detail-bullet" />
                                        Transcript available
                                      </div>
                                    )}
                                  </div>
                                </div>
                              )}

                              {detailHasPipelineData && (
                                <div className="detail-column">
                                  <div className="detail-column-label">PIPELINE</div>
                                  <div className="detail-column-items">
                                    {details.pipeline.timelineWindows > 0 && (
                                      <div className="detail-stat">
                                        <span className="detail-bullet" />
                                        Timeline: {details.pipeline.timelineWindows} windows
                                        {details.pipeline.windowDuration > 0 && (
                                          <span className="detail-secondary"> ({details.pipeline.windowDuration}s each)</span>
                                        )}
                                      </div>
                                    )}
                                    {details.pipeline.vlmAnalyzed > 0 && (
                                      <div className="detail-stat">
                                        <span className="detail-bullet" />
                                        VLM Analysis: {details.pipeline.vlmAnalyzed}/{details.pipeline.vlmTotal} complete
                                      </div>
                                    )}
                                    {details.pipeline.patternsFound > 0 && (
                                      <div className="detail-stat">
                                        <span className="detail-bullet" />
                                        Patterns found: {details.pipeline.patternsFound}
                                      </div>
                                    )}
                                    {details.pipeline.styleEntries > 0 && (
                                      <div className="detail-stat">
                                        <span className="detail-bullet" />
                                        Style entries: {details.pipeline.styleEntries}
                                      </div>
                                    )}
                                    {details.pipeline.qualityEntries > 0 && (
                                      <div className="detail-stat">
                                        <span className="detail-bullet" />
                                        Quality entries: {details.pipeline.qualityEntries}
                                      </div>
                                    )}
                                    {details.pipeline.avgSlopScore !== null && (
                                      <div className="detail-stat">
                                        <span className="detail-bullet" />
                                        Slop score: <span className={getSlopColor(details.pipeline.avgSlopScore)}>
                                          {details.pipeline.avgSlopScore.toFixed(2)} ({getSlopLabel(details.pipeline.avgSlopScore)})
                                        </span>
                                      </div>
                                    )}
                                    {detailTotalAntiPatterns > 0 && (
                                      <div className="detail-stat">
                                        <span className="detail-bullet" />
                                        Anti-patterns: {[
                                          details.pipeline.antiPatterns.critical > 0 && `${details.pipeline.antiPatterns.critical} critical`,
                                          details.pipeline.antiPatterns.moderate > 0 && `${details.pipeline.antiPatterns.moderate} moderate`,
                                          details.pipeline.antiPatterns.minor > 0 && `${details.pipeline.antiPatterns.minor} minor`,
                                        ].filter(Boolean).join(', ')}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>

                            {/* Deliverables tree */}
                            {details.deliverables.length > 0 && (
                              <div className="deliverables-section">
                                <div className="deliverables-header">Pipeline Complete</div>
                                <div className="deliverables-tree">
                                  {details.deliverables.map((d, i) => {
                                    const isLast = i === details.deliverables.length - 1;
                                    return (
                                      <div key={d.path} className="deliverable-row">
                                        <span className="tree-branch">{isLast ? '\u2514\u2500\u2500' : '\u251C\u2500\u2500'}</span>
                                        <span className="deliverable-path">{d.path}</span>
                                        <span className="deliverable-count">{d.count} {d.label}</span>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}

                            {/* Insights panel */}
                            {detailHasInsights && (
                              <div className="insights-panel">
                                <div className="insights-label">INSIGHTS</div>
                                <div className="insights-grid">
                                  {details.pipeline.dominantAesthetic && (
                                    <div className="insight-item">
                                      <span className="insight-key">Aesthetic</span>
                                      <span className="insight-value">{details.pipeline.dominantAesthetic}</span>
                                    </div>
                                  )}
                                  {details.pipeline.dominantPrinciple && (
                                    <div className="insight-item">
                                      <span className="insight-key">Principle</span>
                                      <span className="insight-value">{details.pipeline.dominantPrinciple}</span>
                                    </div>
                                  )}
                                  {details.pipeline.avgSlopScore !== null && (
                                    <div className="insight-item">
                                      <span className="insight-key">Slop Score</span>
                                      <span className={`insight-value ${getSlopColor(details.pipeline.avgSlopScore)}`}>
                                        {details.pipeline.avgSlopScore.toFixed(2)}
                                      </span>
                                    </div>
                                  )}
                                  {details.pipeline.topAntiPatterns.length > 0 && (
                                    <div className="insight-item insight-wide">
                                      <span className="insight-key">Top Anti-patterns</span>
                                      <span className="insight-value insight-list">
                                        {details.pipeline.topAntiPatterns.join(', ')}
                                      </span>
                                    </div>
                                  )}
                                </div>
                              </div>
                            )}

                            {/* Action buttons */}
                            {(() => {
                              const ps = pipelineStatusMap[session.path];
                              const psElapsed = pipelineElapsedMap[session.path] || 0;
                              return (
                                <>
                                  <div className="detail-card-actions">
                                    {!ps || ps.state === 'idle' || ps.state === 'complete' || ps.state === 'error' || ps.state === 'cancelled' ? (
                                      <button className="btn btn-primary" title="Run the 5-step analysis pipeline on this session" onClick={async (e) => {
                                        e.stopPropagation();
                                        setPipelineStatusMap(prev => {
                                          const next = { ...prev };
                                          delete next[session.path];
                                          return next;
                                        });
                                        await window.electronAPI.runPipeline(session.path);
                                      }}>
                                        {ps?.state === 'error' ? 'Retry Pipeline' : 'Run Pipeline'}
                                      </button>
                                    ) : ps.state === 'running' ? (
                                      <button className="btn btn-danger" title="Cancel the currently running pipeline" onClick={(e) => { e.stopPropagation(); window.electronAPI.cancelPipeline(); }}>
                                        Cancel Pipeline
                                      </button>
                                    ) : null}
                                    <button className="btn btn-secondary" title="Open this session's folder in Finder" onClick={(e) => { e.stopPropagation(); handleOpenFolder(session.path); }}>
                                      Open Folder
                                    </button>
                                    {confirmClearPath === session.path ? (
                                      <>
                                        <button className="btn btn-danger" title="Permanently delete all pipeline outputs for this session" onClick={(e) => { e.stopPropagation(); handleClearPipeline(session.path); }}>
                                          Confirm Clear
                                        </button>
                                        <button className="btn btn-secondary" onClick={(e) => { e.stopPropagation(); setConfirmClearPath(null); }}>
                                          Cancel
                                        </button>
                                      </>
                                    ) : (
                                      <button className="btn btn-secondary btn-danger-outline" title="Remove all pipeline outputs and re-process from scratch" onClick={(e) => { e.stopPropagation(); setConfirmClearPath(session.path); }}>
                                        Clear Pipeline
                                      </button>
                                    )}
                                  </div>

                                  {/* Pipeline error */}
                                  {ps?.state === 'error' && ps.error && (
                                    <div className="pipeline-error">
                                      Pipeline failed: {ps.error}
                                    </div>
                                  )}

                                  {/* Pipeline progress */}
                                  {(ps?.state === 'running' || ps?.state === 'complete') && (
                                    <div className="pipeline-progress-section">
                                      <div className="pipeline-progress-header">
                                        <span className="pipeline-progress-title">
                                          {ps.state === 'running' && <span className="spinner-inline" />}
                                          {ps.state === 'complete' ? 'Pipeline Complete' : 'Pipeline Running'}
                                        </span>
                                        <span className="pipeline-elapsed">{formatDuration(psElapsed)}</span>
                                      </div>
                                      <div className="pipeline-steps">
                                        {[1, 2, 3, 4, 5].map((step) => {
                                          const stepStatus = ps.stepProgress?.[`step${step}`] || 'pending';
                                          return (
                                            <div key={step} className={`pipeline-step ${stepStatus}`}>
                                              <span className="pipeline-step-icon">
                                                {stepStatus === 'complete' ? '\u2713' : stepStatus === 'running' ? '\u25CF' : stepStatus === 'error' ? '\u2717' : '\u25CB'}
                                              </span>
                                              <span className="pipeline-step-label">{STEP_LABELS[step]}</span>
                                              <span className="pipeline-step-status">{stepStatus}</span>
                                            </div>
                                          );
                                        })}
                                      </div>
                                      {ps.vlmStatus && (
                                        <div className="vlm-progress">
                                          <div className="vlm-progress-header">
                                            <span className="vlm-progress-label">
                                              VLM: {ps.vlmStatus.framesProcessed}/{ps.vlmStatus.analyzableFrames ?? ps.vlmStatus.framesTotal} frames{ps.vlmStatus.skippedFrames ? ` (${ps.vlmStatus.skippedFrames} skipped)` : ''}
                                            </span>
                                            <span className="vlm-progress-meta">
                                              {ps.vlmStatus.avgFrameMs > 0 && (
                                                <span>{(ps.vlmStatus.avgFrameMs / 1000).toFixed(1)}s/frame</span>
                                              )}
                                              {ps.vlmStatus.estimatedRemainingMs > 0 && (
                                                <span> &middot; ~{formatDuration(Math.ceil(ps.vlmStatus.estimatedRemainingMs / 1000))} left</span>
                                              )}
                                            </span>
                                          </div>
                                          <div className="progress-bar">
                                            <div
                                              className={`progress-fill frames${ps.vlmStatus.framesProcessed >= (ps.vlmStatus.analyzableFrames ?? ps.vlmStatus.framesTotal) && ps.vlmStatus.framesProcessed > 0 ? ' complete' : ps.state === 'running' ? ' animated' : ''}`}
                                              style={{ width: `${(ps.vlmStatus.analyzableFrames ?? ps.vlmStatus.framesTotal) > 0 ? (ps.vlmStatus.framesProcessed / (ps.vlmStatus.analyzableFrames ?? ps.vlmStatus.framesTotal)) * 100 : 0}%` }}
                                            />
                                          </div>
                                        </div>
                                      )}
                                      {ps.windowErrors && ps.windowErrors.length > 0 && (
                                        <div className="window-errors">
                                          <div className="window-errors-header">
                                            {ps.windowErrors.length} window error{ps.windowErrors.length > 1 ? 's' : ''}
                                          </div>
                                          <div className="window-errors-list">
                                            {ps.windowErrors.slice(0, 10).map((we: any, idx: number) => (
                                              <div key={idx} className={`window-error-entry ${we.errorType}`}>
                                                <span className="window-error-id">{we.windowId}</span>
                                                <span className="window-error-type">{we.errorType.replace(/_/g, ' ')}</span>
                                                <span className="window-error-msg">{we.message}</span>
                                              </div>
                                            ))}
                                            {ps.windowErrors.length > 10 && (
                                              <div className="window-error-overflow">
                                                +{ps.windowErrors.length - 10} more errors
                                              </div>
                                            )}
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </>
                              );
                            })()}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {state === 'processing' && Object.values(pipelineStatusMap).every(s => !s || s.state === 'idle') && (
          <div className="processing-section">
            <div className="processing-header">
              <div className="spinner" />
              <h3>Processing capture...</h3>
            </div>
            {frameCount > 0 && (
              <div className="progress-item">
                <span className="progress-label-text">Frames extracted</span>
                <span className="progress-count">{frameCount}</span>
              </div>
            )}
            {captionCount > 0 && (
              <div className="progress-item">
                <span className="progress-label-text">Captions generated</span>
                <span className="progress-count">{captionCount}/{frameCount}</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="footer">
        <div className="footer-left">
          {/* VLM server status (merged from Monitor tab) */}
          {monitorData?.vlmProcess && (
            <div className={`vlm-status-badge ${monitorData.vlmProcess.running ? 'vlm-running' : 'vlm-stopped'}`}
                 title={monitorData.vlmProcess.running
                   ? `VLM Server: PID ${monitorData.vlmProcess.pid}, CPU ${monitorData.vlmProcess.cpu}, MEM ${monitorData.vlmProcess.memory}`
                   : 'VLM Server is not running \u2014 starts automatically when pipeline runs'}>
              <span className={`vlm-dot ${monitorData.vlmProcess.running ? 'dot-green' : 'dot-dim'}`} />
              <span className="vlm-label">VLM {monitorData.vlmProcess.running ? 'Active' : 'Off'}</span>
            </div>
          )}
          {screenPermission !== 'granted' && screenPermission !== 'unknown' && (
            <button className="btn-restart-hint" onClick={() => window.electronAPI.restartApp()} title="Restart the app to apply screen recording permission changes">
              Restart to apply
            </button>
          )}
        </div>
        <div className="footer-right">
          <button className="btn btn-secondary btn-small" onClick={() => setShowPrompts(true)} title="Open the prompt library for quick copy-paste prompts to use with Claude">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z" />
            </svg>
            Prompts
          </button>
          <button className="btn btn-secondary btn-small" onClick={async () => {
            setShowSetup(true);
            setSetupLoading(true);
            try {
              const checks = await window.electronAPI.checkSystemSetup();
              setSetupChecks(checks);
            } catch (err) {
              setSetupChecks({ error: { ok: false, detail: String(err) } });
            }
            setSetupLoading(false);
          }} title="Check system dependencies and installation status">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M9 11l3 3L22 4" /><path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11" />
            </svg>
            Setup
          </button>
          <button className="btn btn-secondary btn-small" onClick={() => setShowSettings(true)} title="Configure output directory, VLM model, and pipeline settings">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
              <path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 00.12-.61l-1.92-3.32a.49.49 0 00-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.48.48 0 00-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96a.49.49 0 00-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.07.62-.07.94s.02.64.07.94l-2.03 1.58a.49.49 0 00-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6A3.6 3.6 0 1112 8.4a3.6 3.6 0 010 7.2z"/>
            </svg>
            Settings
          </button>
        </div>
      </div>

      {/* Settings Modal */}
      {showSettings && (
        <div className="modal-overlay" onClick={() => setShowSettings(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Settings</h3>
              <button className="modal-close" onClick={() => setShowSettings(false)} title="Close settings">
                <svg width="14" height="14" viewBox="0 0 12 12" fill="currentColor">
                  <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="1.5" fill="none"/>
                </svg>
              </button>
            </div>
            <div className="modal-body">
              <div className="setting-group">
                <label className="setting-label">Output Directory</label>
                <div className="setting-row">
                  <span className="setting-value-text">{settings.outputDirectory || 'Not set'}</span>
                  <button className="btn btn-secondary btn-small" onClick={handleSelectOutput}>Change</button>
                </div>
              </div>

              <div className="setting-group">
                <label className="setting-label">Frame Interval (seconds)</label>
                <p className="setting-desc">How often to extract frames from the recording</p>
                <input
                  type="number"
                  className="setting-input"
                  value={settings.frameInterval}
                  min={1}
                  max={30}
                  onChange={async (e) => {
                    const val = parseInt(e.target.value);
                    if (val >= 1 && val <= 30) {
                      await window.electronAPI.saveSettings({ frameInterval: val });
                      setSettings(s => ({ ...s, frameInterval: val }));
                    }
                  }}
                />
              </div>

              <div className="setting-group">
                <label className="setting-label">VLM Model</label>
                <p className="setting-desc">Vision language model for frame analysis</p>
                <input
                  type="text"
                  className="setting-input"
                  value={settings.vlmModel || ''}
                  placeholder="mlx-community/Qwen2.5-VL-32B"
                  onChange={async (e) => {
                    const val = e.target.value;
                    await window.electronAPI.saveSettings({ vlmModel: val });
                    setSettings(s => ({ ...s, vlmModel: val }));
                  }}
                />
              </div>

              <div className="setting-group">
                <label className="setting-label">Window Duration (seconds)</label>
                <p className="setting-desc">Timeline window size for grouping frames and events</p>
                <input
                  type="number"
                  className="setting-input"
                  value={settings.windowDurationS || 2}
                  min={1}
                  max={10}
                  onChange={async (e) => {
                    const val = parseInt(e.target.value);
                    if (val >= 1 && val <= 10) {
                      await window.electronAPI.saveSettings({ windowDurationS: val });
                      setSettings(s => ({ ...s, windowDurationS: val }));
                    }
                  }}
                />
              </div>

              <div className="setting-group">
                <label className="setting-toggle-label">
                  <input
                    type="checkbox"
                    checked={settings.extractAtEventBoundaries ?? true}
                    onChange={async (e) => {
                      const val = e.target.checked;
                      await window.electronAPI.saveSettings({ extractAtEventBoundaries: val });
                      setSettings(s => ({ ...s, extractAtEventBoundaries: val }));
                    }}
                  />
                  <span>Extract frames at event boundaries</span>
                </label>
                <p className="setting-desc">Capture extra frames when animations or interactions occur</p>
              </div>

              <div className="setting-group">
                <label className="setting-toggle-label">
                  <input
                    type="checkbox"
                    checked={settings.autoRunPipeline ?? false}
                    onChange={async (e) => {
                      const val = e.target.checked;
                      await window.electronAPI.saveSettings({ autoRunPipeline: val });
                      setSettings(s => ({ ...s, autoRunPipeline: val }));
                    }}
                  />
                  <span>Auto-run pipeline after recording</span>
                </label>
                <p className="setting-desc">Automatically start the processing pipeline when recording stops</p>
              </div>

              <div className="setting-group">
                <label className="setting-toggle-label">
                  <input
                    type="checkbox"
                    checked={settings.deleteFramesAfterAnalysis ?? false}
                    onChange={async (e) => {
                      const val = e.target.checked;
                      await window.electronAPI.saveSettings({ deleteFramesAfterAnalysis: val });
                      setSettings(s => ({ ...s, deleteFramesAfterAnalysis: val }));
                    }}
                  />
                  <span>Delete frames after VLM analysis</span>
                </label>
                <p className="setting-desc">Remove extracted frame images after they've been analyzed to save disk space</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Setup Modal (no more Monitor tab) */}
      {showSetup && (
        <div className="modal-overlay" onClick={() => setShowSetup(false)}>
          <div className="modal setup-modal" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3>System Setup</h3>
              <button className="modal-close" onClick={() => setShowSetup(false)} title="Close setup">
                <svg width="14" height="14" viewBox="0 0 12 12" fill="currentColor">
                  <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="1.5" fill="none"/>
                </svg>
              </button>
            </div>
            <div className="modal-body">
              {setupLoading && <div className="setup-loading">Checking dependencies...</div>}
              {setupChecks && !setupLoading && (() => {
                const labels: Record<string, string> = {
                  screenRecording: 'Screen Recording Permission',
                  python: 'Python 3',
                  mlxVlm: 'MLX-VLM (vision-language model)',
                  whisper: 'Whisper (speech-to-text)',
                  whisperModel: 'Whisper Model',
                  vlmModel: 'VLM Model (cached)',
                  chromeExtension: 'Chrome Extension',
                  outputDirectory: 'Output Directory',
                }
                const order = ['screenRecording', 'python', 'mlxVlm', 'vlmModel', 'whisper', 'whisperModel', 'chromeExtension', 'outputDirectory']
                const allOk = order.every(k => setupChecks[k]?.ok)
                return (
                  <>
                    <div className={`setup-summary ${allOk ? 'setup-ok' : 'setup-incomplete'}`}>
                      {allOk
                        ? 'All dependencies are set up. Ready to record and process.'
                        : 'Some dependencies need attention. Follow the steps below.'}
                    </div>
                    <div className="setup-checks">
                      {order.map((key, i) => {
                        const check = setupChecks[key]
                        if (!check) return null
                        return (
                          <div key={key} className={`setup-check ${check.ok ? 'check-ok' : 'check-fail'}`}>
                            <div className="setup-check-header">
                              <span className="setup-check-number">{i + 1}</span>
                              <span className={`setup-check-icon ${check.ok ? 'icon-ok' : 'icon-fail'}`}>
                                {check.ok ? '\u2713' : '\u2717'}
                              </span>
                              <span className="setup-check-label">{labels[key] || key}</span>
                              <span className="setup-check-detail">{check.detail}</span>
                            </div>
                            {!check.ok && check.fix && (
                              <div className="setup-check-fix">
                                <code onClick={() => navigator.clipboard.writeText(check.fix!)}>{check.fix}</code>
                                <span className="setup-copy-hint">click to copy</span>
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </div>
                    <button
                      className="btn btn-primary setup-recheck"
                      onClick={async () => {
                        setSetupLoading(true)
                        try { setSetupChecks(await window.electronAPI.checkSystemSetup()) } catch {}
                        setSetupLoading(false)
                      }}
                    >
                      Re-check
                    </button>
                  </>
                )
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Prompt Library Modal */}
      {showPrompts && (
        <div className="modal-overlay" onClick={() => setShowPrompts(false)}>
          <div className="modal prompt-modal" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Prompt Library</h3>
              <button className="modal-close" onClick={() => setShowPrompts(false)} title="Close prompt library">
                <svg width="14" height="14" viewBox="0 0 12 12" fill="currentColor">
                  <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="1.5" fill="none"/>
                </svg>
              </button>
            </div>
            <div className="prompt-search-bar">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>
              </svg>
              <input
                type="text"
                className="prompt-search-input"
                placeholder="Search prompts by keyword..."
                value={promptSearch}
                onChange={e => setPromptSearch(e.target.value)}
                autoFocus
              />
              {promptSearch && (
                <button className="prompt-search-clear" onClick={() => setPromptSearch('')}>&times;</button>
              )}
            </div>
            <div className="prompt-list">
              {Object.entries(CATEGORY_META).map(([cat, meta]) => {
                const catPrompts = filteredPrompts.filter(p => p.category === cat);
                if (catPrompts.length === 0) return null;
                return (
                  <div key={cat} className="prompt-category">
                    <div className="prompt-category-header">
                      <span className="prompt-category-icon">{meta.icon}</span>
                      <span className="prompt-category-label">{meta.label}</span>
                    </div>
                    {catPrompts.map(pt => (
                      <div key={pt.id} className="prompt-item">
                        <div className="prompt-item-header">
                          <span className="prompt-item-title">{pt.title}</span>
                          <button
                            className={`prompt-copy-btn ${copiedPromptId === pt.id ? 'copied' : ''}`}
                            onClick={() => handleCopyPrompt(pt)}
                            title="Copy prompt to clipboard"
                          >
                            {copiedPromptId === pt.id ? 'Copied!' : 'Copy'}
                          </button>
                        </div>
                        <div className="prompt-item-body">{pt.template}</div>
                        <div className="prompt-item-tags">
                          {pt.keywords.map(k => (
                            <span key={k} className="prompt-keyword">{k}</span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })}
              {filteredPrompts.length === 0 && (
                <div className="prompt-empty">No prompts match "{promptSearch}"</div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
