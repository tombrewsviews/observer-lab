import { contextBridge, ipcRenderer } from 'electron';

export interface SessionInfo {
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

export interface ElectronAPI {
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
  getNarrationStatus: () => Promise<{ isAudioActive: boolean; chunkCount: number; lastChunkTime: number; totalDuration: number }>;
  runPipeline: (sessionPath: string) => Promise<{ started: boolean }>;
  getPipelineStatus: () => Promise<any>;
  cancelPipeline: () => Promise<{ cancelled: boolean }>;
  onPipelineStatusUpdate: (callback: (status: any) => void) => void;
  onInteractionStateUpdate: (callback: (states: any) => void) => void;
  getSessionDetails: (sessionPath: string) => Promise<any>;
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
  getPipelineMonitor: () => Promise<{
    vlmProcess: { running: boolean; cpu: string; memory: string; pid: string };
    appProcess: { running: boolean; pid: string };
    sessions: Array<{
      domain: string; date: string; totalFrames: number; analyzedFrames: number;
      hasTranscript: boolean; hasAlignment: boolean; alignmentCount: number;
      hasCatalogs: boolean; pipelineSteps: Record<string, string>; lastModified: string;
    }>;
  }>;
}

const api: ElectronAPI = {
  getRecordingStatus: () => ipcRenderer.invoke('get-recording-status'),
  startRecording: () => ipcRenderer.invoke('start-recording'),
  stopRecording: () => ipcRenderer.invoke('stop-recording'),
  resetRecordingState: () => ipcRenderer.invoke('reset-recording-state'),
  openFolder: (folderPath: string) => ipcRenderer.invoke('open-folder', folderPath),
  selectOutputDirectory: () => ipcRenderer.invoke('select-output-directory'),
  getSettings: () => ipcRenderer.invoke('get-settings'),
  getSessions: () => ipcRenderer.invoke('get-sessions'),
  saveSettings: (settings: Record<string, unknown>) => ipcRenderer.invoke('save-settings', settings),
  windowMinimize: () => ipcRenderer.invoke('window-minimize'),
  windowMaximize: () => ipcRenderer.invoke('window-maximize'),
  windowClose: () => ipcRenderer.invoke('window-close'),
  windowIsMaximized: () => ipcRenderer.invoke('window-is-maximized'),
  onRecordingStarted: (callback) => {
    ipcRenderer.on('recording-started', (_, data) => callback(data));
  },
  onRecordingStopped: (callback) => {
    ipcRenderer.on('recording-stopped', (_, data) => callback(data));
  },
  onRecordingError: (callback) => {
    ipcRenderer.on('recording-error', (_, data) => callback(data));
  },
  onProcessingStarted: (callback) => {
    ipcRenderer.on('processing-started', () => callback());
  },
  onFramesExtracted: (callback) => {
    ipcRenderer.on('frames-extracted', (_, data) => callback(data));
  },
  onCaptionsGenerated: (callback) => {
    ipcRenderer.on('captions-generated', (_, data) => callback(data));
  },
  onProcessingComplete: (callback) => {
    ipcRenderer.on('processing-complete', (_, data) => callback(data));
  },
  onProcessingError: (callback) => {
    ipcRenderer.on('processing-error', (_, data) => callback(data));
  },
  getFrameCount: () => ipcRenderer.invoke('get-frame-count'),
  getTodayCount: () => ipcRenderer.invoke('get-today-count'),
  onFrameCountUpdate: (callback) => {
    ipcRenderer.on('frame-count-update', (_, data) => callback(data));
  },
  getNarrationStatus: () => ipcRenderer.invoke('get-narration-status'),
  runPipeline: (sessionPath: string) => ipcRenderer.invoke('run-pipeline', sessionPath),
  getPipelineStatus: () => ipcRenderer.invoke('get-pipeline-status'),
  cancelPipeline: () => ipcRenderer.invoke('cancel-pipeline'),
  onPipelineStatusUpdate: (callback) => {
    ipcRenderer.on('pipeline-status-update', (_, status) => callback(status));
  },
  onInteractionStateUpdate: (callback) => {
    ipcRenderer.on('interaction-state-update', (_, states) => callback(states));
  },
  getSessionDetails: (sessionPath: string) => ipcRenderer.invoke('get-session-details', sessionPath),
  getScreenPermission: () => ipcRenderer.invoke('get-screen-permission'),
  openScreenRecordingSettings: () => ipcRenderer.invoke('open-screen-recording-settings'),
  restartApp: () => ipcRenderer.invoke('restart-app'),
  compileTrainingData: (sessionPaths: string[]) => ipcRenderer.invoke('compile-training-data', sessionPaths),
  getUnprocessedSessions: () => ipcRenderer.invoke('get-unprocessed-sessions'),
  runBatchPipeline: (sessionPaths: string[]) => ipcRenderer.invoke('run-batch-pipeline', sessionPaths),
  getBatchPipelineStatus: () => ipcRenderer.invoke('get-batch-pipeline-status'),
  onBatchPipelineStatusUpdate: (callback) => {
    ipcRenderer.on('batch-pipeline-status-update', (_, status) => callback(status));
  },
  clearPipelineData: (sessionPath: string) => ipcRenderer.invoke('clear-pipeline-data', sessionPath),
  checkSystemSetup: () => ipcRenderer.invoke('check-system-setup'),
  getPipelineMonitor: () => ipcRenderer.invoke('get-pipeline-monitor'),
};

contextBridge.exposeInMainWorld('electronAPI', api);
