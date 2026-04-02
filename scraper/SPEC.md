# Web Curator - Technical Specification

## 1. Project Overview

**Project Name**: Web Curator  
**Project Type**: macOS Desktop Application (Electron)  
**Core Functionality**: A Human-in-the-Loop (HITL) website curation system that enables users to record screen sessions while browsing interesting websites, automatically extracting frames and generating AI captions for LoRA training datasets.  
**Target Users**: AI/ML engineers, designers, and researchers building LoRA models for web design generation.

---

## 2. UI/UX Specification

### 2.1 Window Structure

- **Main Window**: Single primary window (1200×800 default, min 900×600)
- **Frameless Design**: Custom title bar with native-like controls
- **Always on Top**: Optional toggle during recording sessions

### 2.2 Visual Design

#### Color Palette
| Role | Color | Hex |
|------|-------|-----|
| Background Primary | Dark Charcoal | `#1A1A1E` |
| Background Secondary | Soft Black | `#242428` |
| Surface | Elevated Gray | `#2E2E34` |
| Border | Subtle Gray | `#3A3A42` |
| Text Primary | Off-White | `#F0F0F2` |
| Text Secondary | Muted Gray | `#8E8E96` |
| Accent Primary | Electric Blue | `#3B82F6` |
| Accent Hover | Bright Blue | `#60A5FA` |
| Success | Emerald | `#10B981` |
| Warning | Amber | `#F59E0B` |
| Error | Rose | `#EF4444` |
| Recording Active | Vivid Red | `#DC2626` |

#### Typography
- **Font Family**: `Inter, -apple-system, BlinkMacSystemFont, sans-serif`
- **Heading 1**: 24px, 600 weight
- **Heading 2**: 18px, 600 weight
- **Body**: 14px, 400 weight
- **Caption**: 12px, 400 weight
- **Monospace**: `JetBrains Mono, Menlo, monospace` for paths/code

#### Spacing System
- Base unit: 4px
- Padding small: 8px
- Padding medium: 16px
- Padding large: 24px
- Gap between elements: 12px
- Border radius: 8px (buttons), 12px (cards), 16px (modals)

#### Visual Effects
- Card shadows: `0 4px 12px rgba(0, 0, 0, 0.3)`
- Hover transitions: 150ms ease-out
- Recording pulse animation: subtle red glow on active indicator

### 2.3 Layout Structure

```
┌─────────────────────────────────────────────────────────────┐
│  [Custom Title Bar]  Web Curator          [─] [□] [×]     │
├─────────────────────────────────────────────────────────────┤
│  ┌─────────────────────────────────────────────────────┐   │
│  │                    HEADER AREA                       │   │
│  │  [Status Badge]  Session: 20260321_143052            │   │
│  │  [Hotkey Hint: Cmd+Shift+S]                         │   │
│  └─────────────────────────────────────────────────────┘   │
│                                                             │
│  ┌─────────────────────────────────────────────────────┐   │
│  │                   MAIN CONTENT                      │   │
│  │                                                      │   │
│  │   ┌──────────────┐    ┌──────────────────────────┐  │   │
│  │   │   PREVIEW    │    │      SESSION INFO        │  │   │
│  │   │   (Video    │    │  - Duration: 00:05:23     │  │   │
│  │   │    Thumbnail│    │  - Frames: 64 extracted   │  │   │
│  │   │    or Web   │    │  - Captions: 64/64 done   │  │   │
│  │   │    Preview) │    │  - Status: Processing     │  │   │
│  │   │              │    │                          │  │   │
│  │   └──────────────┘    └──────────────────────────┘  │   │
│  │                                                      │   │
│  │   ┌──────────────────────────────────────────────┐  │   │
│  │   │              OUTPUT PREVIEW                  │  │   │
│  │   │  📁 ~/ScraperOutput/20260321_143052/         │  │   │
│  │   │  ├── video/session.mp4                        │  │   │
│  │   │  ├── frames/ (64 images)                     │  │   │
│  │   │  ├── code/snapshot.html                      │  │   │
│  │   │  └── captions/ (64 JSON files)                │  │   │
│  │   └──────────────────────────────────────────────┘  │   │
│  │                                                      │   │
│  └─────────────────────────────────────────────────────┘   │
│                                                             │
│  ┌─────────────────────────────────────────────────────┐   │
│  │                    FOOTER                            │   │
│  │  [▶ Start Recording]  [Open Folder]  [Settings ⚙]  │   │
│  └─────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────┘
```

### 2.4 Components

#### Recording Button
- States: Idle (blue), Recording (red with pulse), Processing (amber spinner)
- Size: 48px height, full-width in footer
- Icon changes based on state

#### Status Badge
- Pill-shaped indicator
- Colors: Gray (idle), Red pulsing (recording), Green (complete), Amber (processing)

#### Session Card
- Shows thumbnail preview
- Displays session metadata
- Hover: subtle elevation increase

#### Progress Indicator
- Linear progress bar for frame extraction
- Circular spinner for AI captioning

---

## 3. Functional Specification

### 3.1 Core Features

#### F1: Global Hotkey (Cmd+Shift+S)
- Register system-wide keyboard shortcut
- Toggle between start/stop recording
- Works even when app is minimized/unfocused
- Visual/audio feedback on activation

#### F2: Screen Recording
- Use `capturekit` npm package (wraps ScreenCaptureKit)
- Record selected display at native resolution
- Output: H.264 MP4 at 30fps
- Audio: Optional system audio capture

#### F3: Page Capture (Chrome Extension)
- Chrome extension with SingleFile integration
- Native Messaging to communicate with Electron app
- Capture full HTML/CSS/JS on demand
- Manifest V3 format

#### F4: Frame Extraction
- FFmpeg for high-quality frame extraction
- Extract every N seconds (configurable, default 5s)
- Output: PNG format (lossless for LoRA)
- Naming: 3-digit zero-padded (001.png, 002.png, ...)

#### F5: AI Captioning
- Use llama.cpp with Metal acceleration
- LLaVA-1.6-34B model for rich descriptions
- Output: JSON files with caption + metadata
- Batch processing for efficiency

#### F6: Output Organization
- Create structured folder per session
- Generate dataset.json manifest
- Ready for LoRA training pipeline

### 3.2 User Interactions & Flows

#### Recording Flow
1. User presses Cmd+Shift+S (or clicks Start)
2. App creates session folder with timestamp
3. Screen recording begins
4. User browses normally
5. User presses Cmd+Shift+S again to stop
6. Recording stops, post-processing begins

#### Post-Processing Flow
1. Extract frames from video (configurable interval)
2. Generate captions for each frame via LLaVA
3. Compile dataset.json
4. Show completion notification

### 3.3 Data Flow & Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                     MAIN PROCESS                            │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐    │
│  │  Global      │  │  Screen       │  │  File        │    │
│  │  Shortcut   │  │  Recorder    │  │  Manager     │    │
│  │  Manager    │  │  (capturekit)│  │              │    │
│  └──────────────┘  └──────────────┘  └──────────────┘    │
│         │                │                  │             │
│         └────────────────┼──────────────────┘             │
│                          │                                  │
│                    ┌─────┴─────┐                           │
│                    │   IPC     │                           │
│                    │   Bridge   │                           │
│                    └─────┬─────┘                           │
└──────────────────────────┼──────────────────────────────────┘
                           │
┌──────────────────────────┼──────────────────────────────────┐
│                    RENDERER PROCESS                         │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐      │
│  │  React UI    │  │  Session    │  │  Settings   │      │
│  │  Components  │  │  Manager    │  │  Manager    │      │
│  └──────────────┘  └──────────────┘  └──────────────┘      │
└──────────────────────────────────────────────────────────────┘

Native Messaging (Chrome Extension)
┌──────────────┐         ┌──────────────┐
│  Chrome      │  JSON   │  Native      │
│  Extension   │ ──────► │  Messaging   │
│  (SingleFile)│ ◄────── │  Host        │
└──────────────┘         └──────────────┘
```

### 3.4 Key Modules

#### Main Process Modules

| Module | Responsibility | Public API |
|--------|----------------|------------|
| `ShortcutManager` | Register/unregister global hotkeys | `register()`, `unregister()`, `onToggle()` |
| `ScreenRecorder` | Manage capturekit recording | `start(outputPath)`, `stop()`, `getStatus()` |
| `FrameExtractor` | Extract frames via FFmpeg | `extract(videoPath, outputDir, interval)` |
| `CaptionGenerator` | Run LLaVA inference | `generateCaptions(framesDir, outputDir)` |
| `FileManager` | Create/manage output folders | `createSession()`, `savePageData()`, `compileDataset()` |
| `NativeMessaging` | Chrome extension communication | `startServer()`, `onMessage()`, `sendMessage()` |

#### Renderer Process Modules

| Module | Responsibility | Public API |
|--------|----------------|------------|
| `SessionStore` | Manage session state (Zustand) | `startSession()`, `stopSession()`, `getSession()` |
| `SettingsStore` | Manage user preferences | `get()`, `set()`, `reset()` |
| `ipcClient` | Communicate with main process | `invoke()`, `on()`, `send()` |

### 3.5 Edge Cases

1. **No screen recording permission**: Show prompt with System Preferences link
2. **Disk full during recording**: Stop gracefully, save what was captured
3. **Chrome extension not installed**: Show setup instructions
4. **LLaVA model not found**: Fall back to simpler captioning or skip
5. **FFmpeg not installed**: Bundle with app or show installation instructions
6. **Session interrupted (crash)**: Auto-recover on next launch if possible
7. **Very long sessions**: Implement max duration or auto-split

---

## 4. Acceptance Criteria

### 4.1 Success Conditions

- [ ] Global hotkey (Cmd+Shift+S) works system-wide
- [ ] Screen recording produces valid MP4 files
- [ ] Frames extracted at configured intervals as PNG files
- [ ] LLaVA generates captions for each frame
- [ ] Output folder structure matches specification
- [ ] dataset.json contains correct paths and captions
- [ ] App launches without errors
- [ ] UI displays current session status correctly

### 4.2 Visual Checkpoints

1. **Idle State**: Blue "Start Recording" button, gray status badge
2. **Recording State**: Red pulsing button, red "REC" badge with session timer
3. **Processing State**: Amber spinner, progress bars visible
4. **Complete State**: Green checkmark, folder structure shown

### 4.3 Output Structure Validation

```
~/ScraperOutput/{session}/
├── video/
│   └── session.mp4          # Valid MP4 file
├── frames/
│   ├── 001.png              # Valid PNG, extracted correctly
│   ├── 002.png
│   └── ...
├── code/
│   ├── snapshot.html        # Full page HTML
│   └── metadata.json        # URL, title, timestamp
├── captions/
│   ├── 001.json             # {"caption": "...", "timestamp": ...}
│   ├── 002.json
│   └── ...
└── dataset.json             # Array of all entries
```

---

## 5. Technical Constraints

- **Platform**: macOS 13+ (Ventura and later)
- **Node.js**: 20.x LTS
- **Electron**: 33.x
- **React**: 19.x
- **TypeScript**: 5.x
- **Memory**: ~40GB recommended for LLaVA inference
- **Disk**: Minimum 10GB free space recommended
