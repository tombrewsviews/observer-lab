# Complete Website Capture Pipeline Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transform the existing screen-recording tool into a comprehensive website design pattern capture system that extracts HTML/CSS/JS, detects animations/interactions, captures visual frames with real-time feedback, and produces richly annotated datasets for multimodal model fine-tuning.

**Architecture:** The Chrome extension becomes the primary data collector — it captures full page source, computed styles, inline scripts, external resource URLs, framework detection, and logs all user interactions (clicks, hovers, scrolls) with timestamps that correlate to frame numbers. The Electron app manages screen recording with real-time frame count feedback, organizes output into domain-named folders, and runs post-processing to compile structured annotations. Output is a single folder per site containing frames, code snapshots, interaction logs, effect catalogs, and a training-ready dataset manifest.

**Tech Stack:** Electron 33 + React 19 + TypeScript, Chrome Extension Manifest V3, `screencapture` CLI for frames, FFmpeg for video compilation

---

## File Structure

### New Files
- `extension/content-script.js` — Injected into pages to observe DOM mutations, track interactions, detect animations/frameworks, extract computed styles
- `src/main/interactionLog.ts` — Stores and manages the interaction event timeline (clicks, hovers, scrolls with timestamps + frame correlation)
- `src/main/effectCatalog.ts` — Detects, categorizes, and catalogs animation/interaction effects from captured data
- `src/main/annotationCompiler.ts` — Compiles all captured data into structured training annotations (replaces simple dataset.json)

### Modified Files
- `extension/manifest.json` — Add content_scripts, storage permission
- `extension/popup.js` — Add real-time frame counter display, capture-on-stop for end snapshot, improved UX
- `extension/popup.html` — Add frame counter UI, interaction count, capture checklist
- `extension/background.js` — Relay messages between content script and popup
- `src/main/nativeMessaging.ts` — Handle new data types (interactions, effects, end-snapshot), fix processCaptions stub, correlate frame timestamps
- `src/main/screenRecorder.ts` — Add frame count broadcasting, timestamp per frame, reduce CPU overhead
- `src/main/fileManager.ts` — Domain-named folders, richer session info, new data categories in checklist
- `src/main/index.ts` — Wire new IPC events for real-time frame count, interaction count
- `src/main/preload.ts` — Expose new IPC channels
- `src/renderer/App.tsx` — Real-time frame counter during recording, richer checklist, interaction/effect counts

---

## Task 1: Enhanced Chrome Extension Content Script (Deep Web Extraction)

**Files:**
- Create: `extension/content-script.js`
- Modify: `extension/manifest.json`
- Modify: `extension/background.js`

This is the most critical piece — it runs in the page context and captures everything.

- [ ] **Step 1: Create content-script.js with framework detection**

```javascript
// extension/content-script.js
// Injected into every page to capture web technologies, interactions, and animations

(function() {
  'use strict';

  const state = {
    isRecording: false,
    interactions: [],
    detectedEffects: [],
    scrollPositions: [],
    recordingStartTime: 0,
    observers: [],
    eventListeners: []
  };

  // === FRAMEWORK DETECTION ===
  function detectFrameworks() {
    const frameworks = [];

    // CSS/Animation libraries
    if (document.querySelector('[data-aos]')) frameworks.push({ name: 'AOS', type: 'scroll-animation', version: window.AOS?.version || 'unknown' });
    if (window.gsap || document.querySelector('[data-gsap]') || document.querySelector('.gsap-marker-start')) frameworks.push({ name: 'GSAP', type: 'animation', version: window.gsap?.version || 'unknown' });
    if (window.ScrollTrigger || window.gsap?.plugins?.scrollTrigger) frameworks.push({ name: 'GSAP ScrollTrigger', type: 'scroll-animation' });
    if (window.Lenis || document.querySelector('[data-lenis]')) frameworks.push({ name: 'Lenis', type: 'smooth-scroll' });
    if (window.LocomotiveScroll) frameworks.push({ name: 'Locomotive Scroll', type: 'smooth-scroll' });
    if (document.querySelector('.swiper') || window.Swiper) frameworks.push({ name: 'Swiper', type: 'slider' });
    if (window.anime) frameworks.push({ name: 'Anime.js', type: 'animation' });
    if (window.THREE) frameworks.push({ name: 'Three.js', type: '3d' });
    if (window.PIXI) frameworks.push({ name: 'PixiJS', type: '2d-canvas' });
    if (document.querySelector('.parallax') || document.querySelector('[data-parallax]') || window.Rellax) frameworks.push({ name: 'Parallax', type: 'scroll-effect' });
    if (window.Splitting) frameworks.push({ name: 'Splitting.js', type: 'text-animation' });
    if (window.Typed) frameworks.push({ name: 'Typed.js', type: 'text-animation' });
    if (window.counterUp) frameworks.push({ name: 'CounterUp', type: 'counter-animation' });
    if (document.querySelector('.wow') || window.WOW) frameworks.push({ name: 'WOW.js', type: 'scroll-animation' });
    if (window.Flickity) frameworks.push({ name: 'Flickity', type: 'carousel' });
    if (window.Isotope || window.Masonry) frameworks.push({ name: 'Masonry/Isotope', type: 'layout' });
    if (window.Barba) frameworks.push({ name: 'Barba.js', type: 'page-transition' });
    if (document.querySelector('lottie-player') || window.lottie) frameworks.push({ name: 'Lottie', type: 'vector-animation' });

    // JS Frameworks
    if (window.__NEXT_DATA__) frameworks.push({ name: 'Next.js', type: 'framework' });
    if (window.__NUXT__) frameworks.push({ name: 'Nuxt.js', type: 'framework' });
    if (document.querySelector('[data-reactroot]') || document.querySelector('#__next')) frameworks.push({ name: 'React', type: 'framework' });
    if (document.querySelector('[ng-version]')) frameworks.push({ name: 'Angular', type: 'framework' });
    if (document.querySelector('[data-v-]')) frameworks.push({ name: 'Vue.js', type: 'framework' });
    if (document.querySelector('[data-astro-cid]')) frameworks.push({ name: 'Astro', type: 'framework' });
    if (window.__svelte) frameworks.push({ name: 'Svelte', type: 'framework' });

    // CSS Frameworks
    if (document.querySelector('.tailwind') || document.querySelector('[class*="tw-"]') || detectTailwind()) frameworks.push({ name: 'Tailwind CSS', type: 'css-framework' });
    if (document.querySelector('.bootstrap') || document.querySelector('[class*="col-"]')) frameworks.push({ name: 'Bootstrap', type: 'css-framework' });

    // Framer Motion (React)
    if (document.querySelector('[data-framer-component-type]') || document.querySelector('[style*="--framer"]')) frameworks.push({ name: 'Framer Motion', type: 'animation' });

    return frameworks;
  }

  function detectTailwind() {
    const sheets = document.styleSheets;
    for (let i = 0; i < sheets.length; i++) {
      try {
        const rules = sheets[i].cssRules;
        if (rules) {
          for (let j = 0; j < Math.min(rules.length, 50); j++) {
            if (rules[j].selectorText && /^\.(bg|text|flex|grid|p|m|w|h)-/.test(rules[j].selectorText)) return true;
          }
        }
      } catch(e) {} // CORS blocks cross-origin stylesheets
    }
    return false;
  }

  // === CSS ANIMATION EXTRACTION ===
  function extractCSSAnimations() {
    const animations = [];
    const keyframeRules = {};

    // Extract @keyframes and transitions from all stylesheets
    for (const sheet of document.styleSheets) {
      try {
        for (const rule of sheet.cssRules) {
          if (rule instanceof CSSKeyframesRule) {
            const steps = [];
            for (const kf of rule.cssRules) {
              steps.push({ offset: kf.keyText, styles: kf.cssText });
            }
            keyframeRules[rule.name] = { name: rule.name, steps, source: sheet.href || 'inline' };
          }
        }
      } catch(e) {} // CORS
    }

    // Find all elements with animations or transitions
    const allElements = document.querySelectorAll('*');
    for (const el of allElements) {
      const computed = window.getComputedStyle(el);
      const animName = computed.animationName;
      const transition = computed.transition;
      const transform = computed.transform;

      if (animName && animName !== 'none') {
        animations.push({
          type: 'css-animation',
          selector: getCSSSelector(el),
          animationName: animName,
          duration: computed.animationDuration,
          timingFunction: computed.animationTimingFunction,
          delay: computed.animationDelay,
          iterationCount: computed.animationIterationCount,
          direction: computed.animationDirection,
          fillMode: computed.animationFillMode,
          keyframes: keyframeRules[animName] || null
        });
      }

      if (transition && transition !== 'all 0s ease 0s' && transition !== 'none') {
        animations.push({
          type: 'css-transition',
          selector: getCSSSelector(el),
          transition: transition,
          transitionProperty: computed.transitionProperty,
          transitionDuration: computed.transitionDuration,
          transitionTimingFunction: computed.transitionTimingFunction,
          transitionDelay: computed.transitionDelay
        });
      }

      if (transform && transform !== 'none') {
        animations.push({
          type: 'css-transform',
          selector: getCSSSelector(el),
          transform: transform,
          transformOrigin: computed.transformOrigin
        });
      }
    }

    return { animations, keyframes: keyframeRules };
  }

  // === INTERACTION TRACKING ===
  function startInteractionTracking() {
    const track = (eventType, e) => {
      if (!state.isRecording) return;

      const target = e.target;
      const rect = target.getBoundingClientRect();
      const elapsed = Date.now() - state.recordingStartTime;

      const interaction = {
        type: eventType,
        timestamp: Date.now(),
        elapsed_ms: elapsed,
        estimated_frame: Math.floor(elapsed / 50), // 20fps = 1 frame per 50ms
        target: {
          tag: target.tagName?.toLowerCase(),
          id: target.id || null,
          classes: Array.from(target.classList || []),
          text: target.textContent?.slice(0, 100) || null,
          selector: getCSSSelector(target),
          rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
        },
        viewport: {
          scrollX: window.scrollX,
          scrollY: window.scrollY,
          width: window.innerWidth,
          height: window.innerHeight
        }
      };

      // Add event-specific data
      if (eventType === 'click' || eventType === 'mouseover') {
        interaction.position = { x: e.clientX, y: e.clientY, pageX: e.pageX, pageY: e.pageY };
      }

      if (eventType === 'scroll') {
        interaction.scrollDelta = { x: window.scrollX, y: window.scrollY };
        interaction.scrollPercent = Math.round((window.scrollY / (document.body.scrollHeight - window.innerHeight)) * 100);
      }

      // Detect if target has hover/click styles
      if (eventType === 'mouseover') {
        const styles = window.getComputedStyle(target);
        const hoverStyles = {};
        // Capture current computed styles that commonly change on hover
        ['backgroundColor', 'color', 'transform', 'opacity', 'boxShadow', 'borderColor', 'scale'].forEach(prop => {
          hoverStyles[prop] = styles[prop];
        });
        interaction.computedStyles = hoverStyles;
      }

      state.interactions.push(interaction);
    };

    // Click tracking
    const clickHandler = (e) => track('click', e);
    document.addEventListener('click', clickHandler, true);
    state.eventListeners.push(['click', clickHandler, true]);

    // Hover tracking (throttled)
    let lastHoverTime = 0;
    const hoverHandler = (e) => {
      if (Date.now() - lastHoverTime < 500) return; // Max 2 hover events per second
      lastHoverTime = Date.now();
      track('mouseover', e);
    };
    document.addEventListener('mouseover', hoverHandler, true);
    state.eventListeners.push(['mouseover', hoverHandler, true]);

    // Scroll tracking (throttled)
    let lastScrollTime = 0;
    const scrollHandler = () => {
      if (Date.now() - lastScrollTime < 200) return; // Max 5 scroll events per second
      lastScrollTime = Date.now();
      track('scroll', { target: document.documentElement, clientX: 0, clientY: 0, pageX: 0, pageY: 0 });
    };
    window.addEventListener('scroll', scrollHandler, { passive: true });
    state.eventListeners.push(['scroll', scrollHandler, false]);
  }

  function stopInteractionTracking() {
    for (const [event, handler, capture] of state.eventListeners) {
      if (event === 'scroll') {
        window.removeEventListener(event, handler);
      } else {
        document.removeEventListener(event, handler, capture);
      }
    }
    state.eventListeners = [];
  }

  // === SCROLL ANIMATION DETECTION ===
  function detectScrollAnimatedElements() {
    const elements = [];
    const allEls = document.querySelectorAll('*');

    for (const el of allEls) {
      const dataset = el.dataset || {};
      const classes = Array.from(el.classList || []);
      const style = window.getComputedStyle(el);

      let scrollEffect = null;

      // AOS
      if (dataset.aos) {
        scrollEffect = { library: 'AOS', effect: dataset.aos, duration: dataset.aosDuration, delay: dataset.aosDelay, offset: dataset.aosOffset, easing: dataset.aosEasing };
      }

      // GSAP ScrollTrigger markers
      if (classes.some(c => c.includes('gsap') || c.includes('pin-spacer'))) {
        scrollEffect = { library: 'GSAP', effect: 'scrollTrigger', classes: classes.filter(c => c.includes('gsap')) };
      }

      // WOW.js
      if (classes.includes('wow')) {
        scrollEffect = { library: 'WOW.js', effect: dataset.wowAnimation || classes.find(c => c.startsWith('animate__')) || 'fadeIn', duration: dataset.wowDuration, delay: dataset.wowDelay };
      }

      // Intersection Observer candidates (elements with opacity:0 or transform)
      if (style.opacity === '0' || (style.transform && style.transform !== 'none' && style.visibility !== 'hidden')) {
        const isOffscreen = el.getBoundingClientRect().top > window.innerHeight;
        if (isOffscreen) {
          scrollEffect = { library: 'custom/IO', effect: 'reveal-on-scroll', currentOpacity: style.opacity, currentTransform: style.transform };
        }
      }

      // Parallax elements
      if (dataset.parallax || dataset.speed || dataset.rellax || classes.some(c => c.includes('parallax'))) {
        scrollEffect = { library: 'parallax', effect: 'parallax', speed: dataset.speed || dataset.rellaxSpeed || 'unknown' };
      }

      if (scrollEffect) {
        elements.push({
          selector: getCSSSelector(el),
          tag: el.tagName.toLowerCase(),
          ...scrollEffect,
          rect: el.getBoundingClientRect()
        });
      }
    }

    return elements;
  }

  // === HOVER EFFECT DETECTION ===
  function detectHoverEffects() {
    const effects = [];

    for (const sheet of document.styleSheets) {
      try {
        for (const rule of sheet.cssRules) {
          if (rule.selectorText && rule.selectorText.includes(':hover')) {
            const baseSelector = rule.selectorText.replace(/:hover/g, '').trim();
            const properties = {};
            for (let i = 0; i < rule.style.length; i++) {
              const prop = rule.style[i];
              properties[prop] = rule.style.getPropertyValue(prop);
            }
            if (Object.keys(properties).length > 0) {
              effects.push({
                selector: rule.selectorText,
                baseSelector,
                properties,
                source: sheet.href || 'inline'
              });
            }
          }
        }
      } catch(e) {} // CORS
    }

    return effects;
  }

  // === FULL PAGE SNAPSHOT ===
  function captureFullSnapshot() {
    const html = document.documentElement.outerHTML;
    const title = document.title;
    const url = window.location.href;

    // External resources
    const scripts = Array.from(document.querySelectorAll('script')).map(s => ({
      src: s.src || null,
      type: s.type || 'text/javascript',
      async: s.async,
      defer: s.defer,
      inline: !s.src ? s.textContent?.slice(0, 500) : null
    }));

    const stylesheets = Array.from(document.querySelectorAll('link[rel="stylesheet"], style')).map(s => {
      if (s.tagName === 'LINK') {
        return { type: 'external', href: s.href, media: s.media };
      } else {
        return { type: 'inline', content: s.textContent?.slice(0, 2000) };
      }
    });

    // Meta tags
    const meta = {};
    document.querySelectorAll('meta').forEach(m => {
      const name = m.getAttribute('name') || m.getAttribute('property');
      if (name) meta[name] = m.getAttribute('content');
    });

    // Fonts
    const fonts = [];
    document.querySelectorAll('link[rel="preload"][as="font"], link[href*="fonts"]').forEach(l => {
      fonts.push(l.href);
    });
    // Also check @font-face
    for (const sheet of document.styleSheets) {
      try {
        for (const rule of sheet.cssRules) {
          if (rule instanceof CSSFontFaceRule) {
            fonts.push({ family: rule.style.fontFamily, src: rule.style.src });
          }
        }
      } catch(e) {}
    }

    return { html, title, url, scripts, stylesheets, meta, fonts };
  }

  // === UTILITY ===
  function getCSSSelector(el) {
    if (!el || el === document.documentElement) return 'html';
    if (el.id) return '#' + el.id;

    const parts = [];
    let current = el;
    let depth = 0;

    while (current && current !== document.body && depth < 5) {
      let selector = current.tagName.toLowerCase();
      if (current.id) {
        parts.unshift('#' + current.id);
        break;
      }
      if (current.className && typeof current.className === 'string') {
        const meaningful = current.className.split(/\s+/).filter(c => c && c.length < 30 && !/^[a-z]{1,3}-[a-f0-9]+$/i.test(c)).slice(0, 2);
        if (meaningful.length) selector += '.' + meaningful.join('.');
      }
      parts.unshift(selector);
      current = current.parentElement;
      depth++;
    }

    return parts.join(' > ');
  }

  // === MESSAGE HANDLING ===
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.action === 'startCapture') {
      state.isRecording = true;
      state.interactions = [];
      state.detectedEffects = [];
      state.recordingStartTime = Date.now();
      startInteractionTracking();

      // Initial snapshot
      const snapshot = captureFullSnapshot();
      const frameworks = detectFrameworks();
      const cssAnimations = extractCSSAnimations();
      const scrollElements = detectScrollAnimatedElements();
      const hoverEffects = detectHoverEffects();

      sendResponse({
        status: 'capturing',
        snapshot,
        frameworks,
        cssAnimations,
        scrollElements,
        hoverEffects
      });
      return true;
    }

    if (msg.action === 'stopCapture') {
      state.isRecording = false;
      stopInteractionTracking();

      // End snapshot
      const endSnapshot = captureFullSnapshot();
      const endScrollElements = detectScrollAnimatedElements();

      sendResponse({
        status: 'stopped',
        interactions: state.interactions,
        endSnapshot,
        endScrollElements,
        interactionSummary: {
          totalClicks: state.interactions.filter(i => i.type === 'click').length,
          totalHovers: state.interactions.filter(i => i.type === 'mouseover').length,
          totalScrollEvents: state.interactions.filter(i => i.type === 'scroll').length,
          maxScrollPercent: Math.max(0, ...state.interactions.filter(i => i.type === 'scroll').map(i => i.scrollPercent || 0)),
          durationMs: Date.now() - state.recordingStartTime
        }
      });

      // Reset
      state.interactions = [];
      state.detectedEffects = [];
      return true;
    }

    if (msg.action === 'getInteractionCount') {
      sendResponse({ count: state.interactions.length, isRecording: state.isRecording });
      return true;
    }
  });
})();
```

- [ ] **Step 2: Update extension/manifest.json to inject content script**

Add `content_scripts` and `storage` permission:

```json
{
  "manifest_version": 3,
  "name": "Web Curator",
  "version": "1.0.0",
  "description": "Capture websites and screen recordings for LoRA training",
  "permissions": [
    "activeTab",
    "scripting",
    "tabs",
    "storage"
  ],
  "host_permissions": [
    "<all_urls>"
  ],
  "action": {
    "default_popup": "popup.html"
  },
  "background": {
    "service_worker": "background.js"
  },
  "content_scripts": [
    {
      "matches": ["<all_urls>"],
      "js": ["content-script.js"],
      "run_at": "document_idle"
    }
  ]
}
```

- [ ] **Step 3: Update background.js to relay messages between content script and popup**

```javascript
// Background script for Web Curator Chrome Extension
// Relays messages between popup <-> content script and popup <-> Electron

function log(message) {
  console.log('[Web Curator Background]', message);
}

// Relay messages from popup to content script
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.target === 'content-script') {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0]) {
        chrome.tabs.sendMessage(tabs[0].id, msg.data, (response) => {
          sendResponse(response);
        });
      } else {
        sendResponse({ error: 'No active tab' });
      }
    });
    return true; // async
  }
});

// Check if the app is running
async function checkAppStatus() {
  try {
    const response = await fetch('http://127.0.0.1:8765/api/command', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'get_status' })
    });
    return response.ok;
  } catch {
    return false;
  }
}

log('Web Curator background script loaded');
```

- [ ] **Step 4: Commit**

```bash
git add extension/content-script.js extension/manifest.json extension/background.js
git commit -m "feat: add content script for deep web extraction (frameworks, animations, interactions)"
```

---

## Task 2: Enhanced Extension Popup with Real-Time Feedback

**Files:**
- Modify: `extension/popup.html`
- Modify: `extension/popup.js`

- [ ] **Step 1: Rewrite popup.html with frame counter, interaction count, and capture checklist**

Replace the entire file — see implementation below. Key additions:
- Live frame counter during recording
- Interaction event counter
- Post-recording capture checklist
- Animated recording indicator

```html
<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>Web Curator</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      width: 340px;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: #1A1A1E;
      color: #F0F0F2;
      padding: 16px;
    }
    .header {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 16px;
      padding-bottom: 12px;
      border-bottom: 1px solid #3A3A42;
    }
    .logo {
      width: 32px; height: 32px;
      background: #3B82F6;
      border-radius: 8px;
      display: flex; align-items: center; justify-content: center;
      font-weight: bold; font-size: 16px;
    }
    .title { font-size: 16px; font-weight: 600; }
    .status {
      display: flex; align-items: center; gap: 8px;
      padding: 10px 12px; border-radius: 8px;
      margin-bottom: 12px; font-size: 13px;
    }
    .status.idle { background: #2E2E34; color: #8E8E96; }
    .status.recording { background: rgba(220, 38, 38, 0.15); color: #EF4444; }
    .status.disconnected { background: rgba(239, 68, 68, 0.1); color: #EF4444; }
    .status-dot {
      width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0;
    }
    .status.idle .status-dot { background: #8E8E96; }
    .status.recording .status-dot { background: #EF4444; animation: pulse 1s infinite; }
    .status.disconnected .status-dot { background: #EF4444; }
    @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }

    .live-stats {
      display: grid; grid-template-columns: 1fr 1fr; gap: 8px;
      margin-bottom: 12px;
    }
    .stat-box {
      background: #242428; border-radius: 8px; padding: 10px 12px;
      text-align: center;
    }
    .stat-value {
      font-size: 22px; font-weight: 700; color: #3B82F6;
      font-variant-numeric: tabular-nums;
    }
    .stat-value.recording { color: #EF4444; }
    .stat-label { font-size: 10px; color: #6B6B73; margin-top: 2px; text-transform: uppercase; letter-spacing: 0.5px; }

    .url-display {
      font-size: 11px; color: #8E8E96; background: #242428;
      padding: 8px 12px; border-radius: 6px; margin-bottom: 12px;
      word-break: break-all; max-height: 48px; overflow-y: auto;
    }
    .url-label { font-size: 10px; color: #6B6B73; margin-bottom: 4px; }
    .btn {
      width: 100%; padding: 12px 16px; border: none; border-radius: 8px;
      font-size: 14px; font-weight: 600; cursor: pointer;
      display: flex; align-items: center; justify-content: center; gap: 8px;
      transition: all 0.15s ease;
    }
    .btn-start { background: #3B82F6; color: white; }
    .btn-start:hover { background: #2563EB; }
    .btn-stop { background: #DC2626; color: white; }
    .btn-stop:hover { background: #B91C1C; }
    .btn:disabled { opacity: 0.5; cursor: not-allowed; }

    .capture-checklist {
      margin-top: 12px; background: #242428; border-radius: 8px; padding: 12px;
    }
    .checklist-title { font-size: 11px; font-weight: 600; color: #8E8E96; margin-bottom: 8px; text-transform: uppercase; letter-spacing: 0.5px; }
    .checklist-item {
      display: flex; align-items: center; gap: 6px;
      font-size: 12px; padding: 3px 0; color: #8E8E96;
    }
    .checklist-item.captured { color: #10B981; }
    .checklist-icon { font-size: 11px; width: 16px; text-align: center; }

    .log {
      margin-top: 12px; padding: 8px; background: #0D0D0F;
      border-radius: 6px; font-size: 10px; font-family: monospace;
      color: #10B981; max-height: 80px; overflow-y: auto;
    }
  </style>
</head>
<body>
  <div class="header">
    <div class="logo">W</div>
    <div class="title">Web Curator</div>
  </div>

  <div id="status" class="status idle">
    <span class="status-dot"></span>
    <span id="status-text">Ready</span>
  </div>

  <div id="live-stats" class="live-stats" style="display:none;">
    <div class="stat-box">
      <div id="frame-count" class="stat-value recording">0</div>
      <div class="stat-label">Frames</div>
    </div>
    <div class="stat-box">
      <div id="interaction-count" class="stat-value recording">0</div>
      <div class="stat-label">Interactions</div>
    </div>
  </div>

  <div class="url-display">
    <div class="url-label">CURRENT URL</div>
    <div id="current-url">No URL</div>
  </div>

  <button id="action-btn" class="btn btn-start">
    <span id="btn-icon">●</span>
    <span id="btn-text">Start Recording</span>
  </button>

  <div id="capture-checklist" class="capture-checklist" style="display:none;">
    <div class="checklist-title">Captured Data</div>
    <div id="checklist-items"></div>
  </div>

  <div id="log" class="log"></div>

  <script src="popup.js"></script>
</body>
</html>
```

- [ ] **Step 2: Rewrite popup.js with content script integration and real-time counters**

Complete replacement — integrates with content-script.js for deep capture:

```javascript
// Popup script for Web Curator Chrome Extension

let isRecording = false;
let currentUrl = '';
let frameCountInterval = null;
let interactionCountInterval = null;
const API_PORT = 8765;
const API_URL = `http://127.0.0.1:${API_PORT}/api/command`;

// DOM elements
const statusEl = document.getElementById('status');
const statusTextEl = document.getElementById('status-text');
const urlEl = document.getElementById('current-url');
const actionBtn = document.getElementById('action-btn');
const btnText = document.getElementById('btn-text');
const btnIcon = document.getElementById('btn-icon');
const logEl = document.getElementById('log');
const liveStatsEl = document.getElementById('live-stats');
const frameCountEl = document.getElementById('frame-count');
const interactionCountEl = document.getElementById('interaction-count');
const checklistEl = document.getElementById('capture-checklist');
const checklistItemsEl = document.getElementById('checklist-items');

function log(message) {
  const time = new Date().toLocaleTimeString();
  logEl.innerHTML = `[${time}] ${message}<br>` + logEl.innerHTML;
}

function updateUI() {
  if (isRecording) {
    statusEl.className = 'status recording';
    statusTextEl.textContent = 'Recording...';
    actionBtn.className = 'btn btn-stop';
    btnIcon.textContent = '■';
    btnText.textContent = 'Stop Recording';
    liveStatsEl.style.display = 'grid';
    checklistEl.style.display = 'none';
  } else {
    statusEl.className = 'status idle';
    statusTextEl.textContent = 'Ready';
    actionBtn.className = 'btn btn-start';
    btnIcon.textContent = '●';
    btnText.textContent = 'Start Recording';
    liveStatsEl.style.display = 'none';
  }
}

function showChecklist(data) {
  checklistEl.style.display = 'block';
  const items = [
    { label: 'HTML Snapshot (Start)', captured: !!data.startSnapshot },
    { label: 'HTML Snapshot (End)', captured: !!data.endSnapshot },
    { label: `Frames Captured: ${data.frameCount || 0}`, captured: (data.frameCount || 0) > 0 },
    { label: `Interactions Logged: ${data.interactionCount || 0}`, captured: (data.interactionCount || 0) > 0 },
    { label: `Frameworks Detected: ${data.frameworkCount || 0}`, captured: (data.frameworkCount || 0) > 0 },
    { label: `CSS Animations: ${data.animationCount || 0}`, captured: (data.animationCount || 0) > 0 },
    { label: `Scroll Effects: ${data.scrollEffectCount || 0}`, captured: (data.scrollEffectCount || 0) > 0 },
    { label: `Hover Effects: ${data.hoverEffectCount || 0}`, captured: (data.hoverEffectCount || 0) > 0 },
    { label: 'Scripts & Stylesheets', captured: !!data.hasResources },
    { label: 'Fonts & Meta', captured: !!data.hasMeta },
  ];

  checklistItemsEl.innerHTML = items.map(item =>
    `<div class="checklist-item ${item.captured ? 'captured' : ''}">
      <span class="checklist-icon">${item.captured ? '✓' : '○'}</span>
      <span>${item.label}</span>
    </div>`
  ).join('');
}

async function apiCall(data) {
  try {
    const response = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    return await response.json();
  } catch (error) {
    log('Desktop app not connected');
    statusEl.className = 'status disconnected';
    statusTextEl.textContent = 'App not running';
    return { type: 'error', message: error.message };
  }
}

async function getCurrentTab() {
  return new Promise((resolve) => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      resolve(tabs?.[0] || null);
    });
  });
}

async function sendToContentScript(action) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ target: 'content-script', data: { action } }, (response) => {
      resolve(response || {});
    });
  });
}

function startPolling() {
  // Poll frame count from Electron
  frameCountInterval = setInterval(async () => {
    const response = await apiCall({ type: 'get_status' });
    if (response.frameCount !== undefined) {
      frameCountEl.textContent = response.frameCount;
    }
  }, 500);

  // Poll interaction count from content script
  interactionCountInterval = setInterval(async () => {
    const response = await sendToContentScript('getInteractionCount');
    if (response.count !== undefined) {
      interactionCountEl.textContent = response.count;
    }
  }, 500);
}

function stopPolling() {
  if (frameCountInterval) { clearInterval(frameCountInterval); frameCountInterval = null; }
  if (interactionCountInterval) { clearInterval(interactionCountInterval); interactionCountInterval = null; }
}

async function handleAction() {
  const tab = await getCurrentTab();
  if (!tab || !tab.url) { log('No active tab'); return; }

  currentUrl = tab.url;
  urlEl.textContent = currentUrl;
  actionBtn.disabled = true;

  if (!isRecording) {
    // === START RECORDING ===
    log('Starting capture for: ' + new URL(currentUrl).hostname);

    // 1. Tell content script to start capturing interactions & extract initial data
    const captureData = await sendToContentScript('startCapture');
    log(`Detected ${captureData.frameworks?.length || 0} frameworks`);
    log(`Found ${captureData.cssAnimations?.animations?.length || 0} CSS animations`);
    log(`Found ${captureData.scrollElements?.length || 0} scroll effects`);
    log(`Found ${captureData.hoverEffects?.length || 0} hover effects`);

    // 2. Send all data to Electron app to start recording
    const response = await apiCall({
      type: 'start_recording',
      url: currentUrl,
      title: tab.title || 'Unknown',
      pageData: captureData.snapshot,
      frameworks: captureData.frameworks,
      cssAnimations: captureData.cssAnimations,
      scrollElements: captureData.scrollElements,
      hoverEffects: captureData.hoverEffects
    });

    if (response.type === 'recording_started') {
      isRecording = true;
      updateUI();
      startPolling();
      log('Recording started: ' + response.domain);
    } else {
      log('Error: ' + (response.message || 'Failed to start'));
    }
  } else {
    // === STOP RECORDING ===
    log('Stopping capture...');

    // 1. Tell content script to stop and get all interaction data
    const stopData = await sendToContentScript('stopCapture');
    log(`Captured ${stopData.interactions?.length || 0} interactions`);
    log(`Summary: ${stopData.interactionSummary?.totalClicks || 0} clicks, ${stopData.interactionSummary?.totalHovers || 0} hovers, ${stopData.interactionSummary?.totalScrollEvents || 0} scrolls`);

    // 2. Send stop + interaction data to Electron
    const response = await apiCall({
      type: 'stop_recording',
      url: currentUrl,
      interactions: stopData.interactions,
      interactionSummary: stopData.interactionSummary,
      endSnapshot: stopData.endSnapshot,
      endScrollElements: stopData.endScrollElements
    });

    stopPolling();

    if (response.type === 'recording_stopped') {
      isRecording = false;
      updateUI();
      log(`Saved ${response.frameCount} frames`);

      showChecklist({
        startSnapshot: true,
        endSnapshot: !!stopData.endSnapshot,
        frameCount: response.frameCount,
        interactionCount: stopData.interactions?.length || 0,
        frameworkCount: response.frameworkCount || 0,
        animationCount: response.animationCount || 0,
        scrollEffectCount: response.scrollEffectCount || 0,
        hoverEffectCount: response.hoverEffectCount || 0,
        hasResources: true,
        hasMeta: true
      });
    }
  }

  actionBtn.disabled = false;
}

// Check status periodically
async function checkStatus() {
  try {
    const response = await apiCall({ type: 'get_status' });
    if (response.type !== 'error') {
      if (response.isRecording !== isRecording) {
        isRecording = response.isRecording;
        updateUI();
        if (isRecording) startPolling();
        else stopPolling();
      }
    }
  } catch (e) {}
}

// Initialize
document.addEventListener('DOMContentLoaded', async () => {
  log('Popup loaded');
  const tab = await getCurrentTab();
  if (tab?.url) {
    currentUrl = tab.url;
    urlEl.textContent = currentUrl;
  }
  actionBtn.addEventListener('click', handleAction);
  checkStatus();
  setInterval(checkStatus, 2000);
});
```

- [ ] **Step 3: Commit**

```bash
git add extension/popup.html extension/popup.js
git commit -m "feat: extension popup with real-time frame/interaction counters and capture checklist"
```

---

## Task 3: Enhanced Screen Recorder with Frame Count Broadcasting

**Files:**
- Modify: `src/main/screenRecorder.ts`

- [ ] **Step 1: Add frame count callback and timestamp tracking**

The recorder needs to:
1. Broadcast frame count changes so the UI and API can report them
2. Track timestamp per frame for interaction correlation
3. Be resilient to slow `screencapture` calls

Replace `screenRecorder.ts`:

```typescript
import { existsSync, mkdirSync, writeFileSync } from 'fs';
import { dirname } from 'path';
import { spawn } from 'child_process';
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

  setOnFrameCountChanged(callback: (count: number) => void): void {
    this.onFrameCountChanged = callback;
  }

  async start(outputPath: string): Promise<void> {
    log.info('ScreenRecorder.start called');

    if (this.isRecording) {
      throw new Error('Already recording');
    }

    this.targetOutputPath = outputPath;
    const sessionPath = dirname(outputPath);
    this.framesDir = `${sessionPath}/frames`;

    if (!existsSync(this.framesDir)) {
      mkdirSync(this.framesDir, { recursive: true });
    }

    log.info('Starting frame capture to:', this.framesDir);

    this.frameCount = 0;
    this.frameTimestamps = [];
    this.recordingStartTime = Date.now();
    this.isRecording = true;
    this.captureLock = false;

    // Capture at ~10fps (100ms interval) — more reliable than 20fps
    // screencapture takes ~30-80ms per call, so 50ms interval causes overlap
    this.captureInterval = setInterval(async () => {
      if (!this.isRecording || !this.framesDir || this.captureLock) return;

      this.captureLock = true;
      try {
        this.frameCount++;
        const framePath = `${this.framesDir}/${String(this.frameCount).padStart(5, '0')}.png`;
        const timestamp = Date.now();

        await this.captureFrame(framePath);
        this.frameTimestamps.push({ frame: this.frameCount, timestamp });

        // Broadcast count
        this.onFrameCountChanged?.(this.frameCount);

        if (this.frameCount % 100 === 0) {
          log.info('Captured', this.frameCount, 'frames');
        }
      } catch (e) {
        log.warn('Frame capture error:', e);
        this.frameCount--; // Don't count failed frames
      } finally {
        this.captureLock = false;
      }
    }, 100);

    log.info('Recording started, capturing frames at ~10fps');
  }

  private captureFrame(outputPath: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const proc = spawn('screencapture', ['-x', '-t', 'png', outputPath]);

      const timeout = setTimeout(() => {
        proc.kill();
        reject(new Error('screencapture timeout'));
      }, 3000);

      proc.on('close', (code) => {
        clearTimeout(timeout);
        if (code === 0) resolve();
        else reject(new Error(`screencapture exited with code ${code}`));
      });

      proc.on('error', (err) => {
        clearTimeout(timeout);
        reject(err);
      });
    });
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

    // Save frame timestamps for interaction correlation
    const timestampPath = `${framesDir}/../frame-timestamps.json`;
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
```

- [ ] **Step 2: Commit**

```bash
git add src/main/screenRecorder.ts
git commit -m "feat: screen recorder with frame count broadcasting, timestamps, and capture lock"
```

---

## Task 4: Enhanced Native Messaging (Handle All New Data Types)

**Files:**
- Modify: `src/main/nativeMessaging.ts`

- [ ] **Step 1: Rewrite nativeMessaging.ts to handle frameworks, interactions, effects, end snapshots**

This is the bridge between extension and file system. Complete replacement:

```typescript
import { createServer, IncomingMessage, ServerResponse, Server } from 'http';
import { existsSync, mkdirSync, writeFileSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import log from 'electron-log';
import { FileManager } from './fileManager';
import { ScreenRecorder } from './screenRecorder';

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
  private onFrameExtracted: ((count: number) => void) | null = null;
  private onCaptionsGenerated: ((count: number) => void) | null = null;
  private onProcessingComplete: ((sessionPath: string) => void) | null = null;
  private currentSession: RecordingSession | null = null;

  constructor(fileManager: FileManager, screenRecorder: ScreenRecorder) {
    this.fileManager = fileManager;
    this.screenRecorder = screenRecorder;
  }

  setCallbacks(
    onFrameExtracted: (count: number) => void,
    onCaptionsGenerated: (count: number) => void,
    onProcessingComplete: (sessionPath: string) => void
  ) {
    this.onFrameExtracted = onFrameExtracted;
    this.onCaptionsGenerated = onCaptionsGenerated;
    this.onProcessingComplete = onProcessingComplete;
  }

  start(): void {
    this.server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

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
            log.info('HTTP API received:', data.type);

            let response: any;
            switch (data.type) {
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
                  frameCount: status.frameCount
                };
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
  }): Promise<any> {
    try {
      const url = data.url;
      const domain = this.extractDomain(url);

      const sessionPath = this.fileManager.createSession();
      const sitePath = join(sessionPath, domain);
      const videoPath = join(sitePath, 'video', 'session.mov');
      const codePath = join(sitePath, 'code');
      const effectsPath = join(sitePath, 'effects');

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

      // Session metadata
      const metadata = {
        url,
        title: data.title,
        domain,
        startTime: Date.now(),
        frameworkCount: data.frameworks?.length || 0,
        animationCount: data.cssAnimations?.animations?.length || 0,
        scrollEffectCount: data.scrollElements?.length || 0,
        hoverEffectCount: data.hoverEffects?.length || 0
      };
      writeFileSync(join(sitePath, 'metadata.json'), JSON.stringify(metadata, null, 2));

      // Store session reference
      this.currentSession = {
        sessionPath, sitePath, domain, url,
        startTime: Date.now(),
        frameworks: data.frameworks || [],
        cssAnimations: data.cssAnimations || {},
        scrollElements: data.scrollElements || [],
        hoverEffects: data.hoverEffects || []
      };

      // Start screen recording
      await this.screenRecorder.start(videoPath);

      log.info('Recording started for:', domain);

      return {
        type: 'recording_started',
        sessionPath: sitePath,
        domain
      };
    } catch (error) {
      log.error('Failed to start recording:', error);
      return { type: 'error', message: 'Failed to start recording: ' + (error as Error).message };
    }
  }

  private async handleStopRecording(data: {
    url: string;
    interactions?: any[];
    interactionSummary?: any;
    endSnapshot?: any;
    endScrollElements?: any[];
  }): Promise<any> {
    try {
      const framesDir = await this.screenRecorder.stop();
      log.info('Recording stopped, frames:', framesDir);

      const session = this.currentSession;
      if (!session) {
        return { type: 'error', message: 'No active session' };
      }

      const sitePath = session.sitePath;
      const codePath = join(sitePath, 'code');
      const interactionsPath = join(sitePath, 'interactions');
      const effectsPath = join(sitePath, 'effects');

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

      // Save end scroll elements (may have changed during browsing)
      if (data.endScrollElements?.length) {
        if (!existsSync(effectsPath)) mkdirSync(effectsPath, { recursive: true });
        writeFileSync(join(effectsPath, 'scroll-effects-end.json'), JSON.stringify(data.endScrollElements, null, 2));
      }

      // Get frame count
      const frameFiles = readdirSync(framesDir).filter(f => f.endsWith('.png'));
      const frameCount = frameFiles.length;

      this.onFrameExtracted?.(frameCount);

      // Update metadata with final stats
      const metadataPath = join(sitePath, 'metadata.json');
      if (existsSync(metadataPath)) {
        const metadata = JSON.parse(require('fs').readFileSync(metadataPath, 'utf-8'));
        metadata.endTime = Date.now();
        metadata.duration = Date.now() - session.startTime;
        metadata.frameCount = frameCount;
        metadata.interactionCount = data.interactions?.length || 0;
        metadata.interactionSummary = data.interactionSummary || {};
        writeFileSync(metadataPath, JSON.stringify(metadata, null, 2));
      }

      // Compile annotations in background
      this.compileAnnotations(sitePath, frameCount);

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

  private async compileAnnotations(sitePath: string, frameCount: number): Promise<void> {
    try {
      const { AnnotationCompiler } = await import('./annotationCompiler');
      const compiler = new AnnotationCompiler();
      await compiler.compile(sitePath);
      log.info('Annotations compiled for:', sitePath);
      this.onProcessingComplete?.(sitePath);
    } catch (error) {
      log.error('Annotation compilation error:', error);
    }
  }

  private async handleCapturePage(data: { url: string; pageData?: any }): Promise<any> {
    try {
      const domain = this.extractDomain(data.url);
      const status = this.screenRecorder.getStatus();

      let sitePath: string;
      if (status.isRecording && this.currentSession) {
        sitePath = this.currentSession.sitePath;
      } else {
        const sessionPath = this.fileManager.createSession();
        sitePath = join(sessionPath, domain);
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
      // Save inline scripts separately for analysis
      const inlineScripts = (pageData.scripts || []).filter((s: any) => s.inline);
      if (inlineScripts.length > 0) {
        writeFileSync(join(codePath, `inline-scripts-${suffix}.json`), JSON.stringify(inlineScripts, null, 2));
      }
    }

    // Stylesheets
    if (pageData.stylesheets) {
      metadata.stylesheets = pageData.stylesheets;
      // Save inline styles separately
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
```

- [ ] **Step 2: Commit**

```bash
git add src/main/nativeMessaging.ts
git commit -m "feat: native messaging handles frameworks, interactions, effects, end snapshots"
```

---

## Task 5: Annotation Compiler (Training-Ready Dataset)

**Files:**
- Create: `src/main/annotationCompiler.ts`

- [ ] **Step 1: Create annotationCompiler.ts**

This compiles all captured data into a structured training dataset with per-frame annotations that correlate visual frames with code, interactions, and detected effects.

```typescript
import { existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import log from 'electron-log';

interface FrameAnnotation {
  frame_index: number;
  frame_path: string;
  timestamp: number;
  elapsed_ms: number;
  caption: string;
  active_interactions: any[];
  scroll_position: { x: number; y: number; percent: number } | null;
  visible_effects: string[];
}

interface EffectCatalogEntry {
  id: string;
  category: string;
  subcategory: string;
  name: string;
  description: string;
  library: string | null;
  dependencies: string[];
  css_properties: Record<string, string>;
  code_snippet: string;
  selector: string;
  triggers: string[];
  related_frames: number[];
}

interface DatasetManifest {
  version: string;
  site: {
    url: string;
    domain: string;
    title: string;
    captured_at: string;
    duration_ms: number;
  };
  frameworks: any[];
  stats: {
    total_frames: number;
    total_interactions: number;
    total_effects: number;
    categories: Record<string, number>;
  };
  frames: FrameAnnotation[];
  effect_catalog: EffectCatalogEntry[];
  training_pairs: { image: string; annotation: string; metadata: any }[];
}

export class AnnotationCompiler {
  async compile(sitePath: string): Promise<void> {
    log.info('Compiling annotations for:', sitePath);

    const framesDir = join(sitePath, 'frames');
    const effectsDir = join(sitePath, 'effects');
    const interactionsDir = join(sitePath, 'interactions');
    const codePath = join(sitePath, 'code');

    // Load all data
    const metadata = this.loadJSON(join(sitePath, 'metadata.json')) || {};
    const frameTimestamps = this.loadJSON(join(sitePath, 'frame-timestamps.json')) || [];
    const frameworks = this.loadJSON(join(effectsDir, 'frameworks.json')) || [];
    const cssAnimations = this.loadJSON(join(effectsDir, 'css-animations.json')) || {};
    const scrollEffects = this.loadJSON(join(effectsDir, 'scroll-effects.json')) || [];
    const hoverEffects = this.loadJSON(join(effectsDir, 'hover-effects.json')) || [];
    const interactions = this.loadJSON(join(interactionsDir, 'events.json')) || [];
    const interactionSummary = this.loadJSON(join(interactionsDir, 'summary.json')) || {};
    const codeMetadataStart = this.loadJSON(join(codePath, 'metadata-start.json')) || {};

    // Get frame files
    const frameFiles = existsSync(framesDir)
      ? readdirSync(framesDir).filter(f => f.endsWith('.png')).sort()
      : [];

    // === BUILD EFFECT CATALOG ===
    const effectCatalog = this.buildEffectCatalog(
      cssAnimations, scrollEffects, hoverEffects, frameworks, interactions
    );

    // === BUILD PER-FRAME ANNOTATIONS ===
    const frameAnnotations: FrameAnnotation[] = frameFiles.map((file, index) => {
      const frameNum = index + 1;
      const ts = frameTimestamps.find((t: any) => t.frame === frameNum);
      const timestamp = ts?.timestamp || 0;
      const elapsed = timestamp - (metadata.startTime || 0);

      // Find interactions near this frame's timestamp (within 100ms window)
      const nearbyInteractions = interactions.filter((i: any) =>
        Math.abs(i.timestamp - timestamp) < 100
      );

      // Find scroll position at this frame
      const scrollEvents = interactions.filter((i: any) =>
        i.type === 'scroll' && i.timestamp <= timestamp
      );
      const lastScroll = scrollEvents[scrollEvents.length - 1];

      // Determine which effects might be visible
      const visibleEffects: string[] = [];
      if (lastScroll?.scrollPercent > 0) {
        scrollEffects.forEach((se: any) => {
          if (se.rect && lastScroll) {
            const viewportTop = lastScroll.scrollDelta?.y || 0;
            const viewportBottom = viewportTop + (lastScroll.viewport?.height || 900);
            if (se.rect.top < viewportBottom && se.rect.bottom > viewportTop) {
              visibleEffects.push(`${se.library}:${se.effect}`);
            }
          }
        });
      }

      // Generate caption
      const caption = this.generateFrameCaption(
        metadata, frameNum, elapsed, nearbyInteractions, lastScroll, visibleEffects
      );

      return {
        frame_index: frameNum,
        frame_path: `frames/${file}`,
        timestamp,
        elapsed_ms: elapsed,
        caption,
        active_interactions: nearbyInteractions.map((i: any) => ({
          type: i.type,
          target: i.target?.selector,
          position: i.position
        })),
        scroll_position: lastScroll ? {
          x: lastScroll.scrollDelta?.x || 0,
          y: lastScroll.scrollDelta?.y || 0,
          percent: lastScroll.scrollPercent || 0
        } : null,
        visible_effects: visibleEffects
      };
    });

    // === BUILD TRAINING PAIRS ===
    const trainingPairs = frameAnnotations.map(frame => ({
      image: frame.frame_path,
      annotation: frame.caption,
      metadata: {
        elapsed_ms: frame.elapsed_ms,
        scroll_percent: frame.scroll_position?.percent || 0,
        interaction_count: frame.active_interactions.length,
        visible_effects: frame.visible_effects,
        url: metadata.url,
        domain: metadata.domain
      }
    }));

    // === COMPILE MANIFEST ===
    const manifest: DatasetManifest = {
      version: '2.0',
      site: {
        url: metadata.url || '',
        domain: metadata.domain || '',
        title: metadata.title || '',
        captured_at: new Date(metadata.startTime || 0).toISOString(),
        duration_ms: metadata.duration || 0
      },
      frameworks,
      stats: {
        total_frames: frameFiles.length,
        total_interactions: interactions.length,
        total_effects: effectCatalog.length,
        categories: this.countCategories(effectCatalog)
      },
      frames: frameAnnotations,
      effect_catalog: effectCatalog,
      training_pairs: trainingPairs
    };

    // Save outputs
    writeFileSync(join(sitePath, 'dataset.json'), JSON.stringify(manifest, null, 2));
    writeFileSync(join(sitePath, 'training-pairs.jsonl'),
      trainingPairs.map(p => JSON.stringify(p)).join('\n')
    );

    // Save effect catalog separately for easy browsing
    if (!existsSync(effectsDir)) mkdirSync(effectsDir, { recursive: true });
    writeFileSync(join(effectsDir, 'catalog.json'), JSON.stringify(effectCatalog, null, 2));

    // Save human-readable summary
    this.writeSummary(sitePath, manifest);

    log.info(`Annotations compiled: ${frameFiles.length} frames, ${effectCatalog.length} effects, ${interactions.length} interactions`);
  }

  private buildEffectCatalog(
    cssAnimations: any,
    scrollEffects: any[],
    hoverEffects: any[],
    frameworks: any[],
    interactions: any[]
  ): EffectCatalogEntry[] {
    const catalog: EffectCatalogEntry[] = [];
    let id = 0;

    // CSS Animations
    for (const anim of (cssAnimations.animations || [])) {
      if (anim.type === 'css-animation') {
        catalog.push({
          id: `effect-${++id}`,
          category: 'animation',
          subcategory: 'css-keyframe',
          name: anim.animationName,
          description: `CSS @keyframes animation "${anim.animationName}" with ${anim.duration} duration, ${anim.timingFunction} easing`,
          library: null,
          dependencies: [],
          css_properties: {
            'animation-name': anim.animationName,
            'animation-duration': anim.duration,
            'animation-timing-function': anim.timingFunction,
            'animation-delay': anim.delay,
            'animation-iteration-count': anim.iterationCount,
            'animation-direction': anim.direction,
            'animation-fill-mode': anim.fillMode
          },
          code_snippet: anim.keyframes
            ? `@keyframes ${anim.animationName} {\n${anim.keyframes.steps?.map((s: any) => `  ${s.offset} { ${s.styles} }`).join('\n') || ''}\n}\n\n${anim.selector} {\n  animation: ${anim.animationName} ${anim.duration} ${anim.timingFunction};\n}`
            : `${anim.selector} { animation: ${anim.animationName} ${anim.duration} ${anim.timingFunction}; }`,
          selector: anim.selector,
          triggers: ['page-load', 'always'],
          related_frames: []
        });
      }

      if (anim.type === 'css-transition') {
        catalog.push({
          id: `effect-${++id}`,
          category: 'transition',
          subcategory: 'css-transition',
          name: `transition-${anim.transitionProperty}`,
          description: `CSS transition on "${anim.transitionProperty}" with ${anim.transitionDuration} duration`,
          library: null,
          dependencies: [],
          css_properties: {
            'transition': anim.transition,
            'transition-property': anim.transitionProperty,
            'transition-duration': anim.transitionDuration,
            'transition-timing-function': anim.transitionTimingFunction
          },
          code_snippet: `${anim.selector} {\n  transition: ${anim.transition};\n}`,
          selector: anim.selector,
          triggers: ['hover', 'click', 'state-change'],
          related_frames: []
        });
      }
    }

    // Scroll effects
    for (const se of scrollEffects) {
      catalog.push({
        id: `effect-${++id}`,
        category: 'scroll-animation',
        subcategory: se.library?.toLowerCase() || 'custom',
        name: se.effect || 'scroll-reveal',
        description: `${se.library || 'Custom'} scroll animation: ${se.effect || 'reveal'}${se.duration ? ` (${se.duration}ms)` : ''}`,
        library: se.library || null,
        dependencies: se.library ? [se.library.toLowerCase()] : [],
        css_properties: {},
        code_snippet: this.generateScrollEffectSnippet(se),
        selector: se.selector || '',
        triggers: ['scroll', 'viewport-enter'],
        related_frames: []
      });
    }

    // Hover effects
    for (const he of hoverEffects) {
      catalog.push({
        id: `effect-${++id}`,
        category: 'hover',
        subcategory: 'css-hover',
        name: `hover-${he.baseSelector}`,
        description: `Hover effect on "${he.baseSelector}" changing: ${Object.keys(he.properties).join(', ')}`,
        library: null,
        dependencies: [],
        css_properties: he.properties,
        code_snippet: `${he.selector} {\n${Object.entries(he.properties).map(([k, v]) => `  ${k}: ${v};`).join('\n')}\n}`,
        selector: he.selector,
        triggers: ['hover'],
        related_frames: []
      });
    }

    return catalog;
  }

  private generateScrollEffectSnippet(se: any): string {
    if (se.library === 'AOS') {
      return `<div data-aos="${se.effect}"${se.duration ? ` data-aos-duration="${se.duration}"` : ''}${se.delay ? ` data-aos-delay="${se.delay}"` : ''}${se.easing ? ` data-aos-easing="${se.easing}"` : ''}>\n  <!-- content -->\n</div>\n\n<!-- Initialize: AOS.init(); -->`;
    }
    if (se.library === 'GSAP') {
      return `gsap.from("${se.selector}", {\n  scrollTrigger: {\n    trigger: "${se.selector}",\n    start: "top 80%",\n    toggleActions: "play none none reverse"\n  },\n  opacity: 0,\n  y: 50,\n  duration: 1\n});`;
    }
    if (se.library === 'parallax') {
      return `<div data-parallax data-speed="${se.speed || '0.5'}">\n  <!-- parallax content -->\n</div>`;
    }
    return `/* Custom scroll animation on ${se.selector} */\n/* Effect: ${se.effect || 'reveal'} */`;
  }

  private generateFrameCaption(
    metadata: any,
    frameNum: number,
    elapsed: number,
    interactions: any[],
    lastScroll: any,
    visibleEffects: string[]
  ): string {
    const parts: string[] = [];

    parts.push(`Screenshot of ${metadata.domain || 'website'}`);

    if (elapsed > 0) {
      const seconds = (elapsed / 1000).toFixed(1);
      parts.push(`at ${seconds}s into recording`);
    }

    if (lastScroll?.scrollPercent > 0) {
      parts.push(`scrolled ${lastScroll.scrollPercent}% down the page`);
    }

    if (interactions.length > 0) {
      const types = interactions.map((i: any) => i.type);
      if (types.includes('click')) {
        const click = interactions.find((i: any) => i.type === 'click');
        parts.push(`user clicking on ${click.target?.selector || 'element'}`);
      }
      if (types.includes('mouseover')) {
        const hover = interactions.find((i: any) => i.type === 'mouseover');
        parts.push(`hovering over ${hover.target?.selector || 'element'}`);
      }
    }

    if (visibleEffects.length > 0) {
      parts.push(`showing effects: ${visibleEffects.slice(0, 3).join(', ')}`);
    }

    return parts.join(', ') + '.';
  }

  private countCategories(catalog: EffectCatalogEntry[]): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const entry of catalog) {
      counts[entry.category] = (counts[entry.category] || 0) + 1;
    }
    return counts;
  }

  private writeSummary(sitePath: string, manifest: DatasetManifest): void {
    const lines: string[] = [];
    lines.push(`# Capture Summary: ${manifest.site.domain}`);
    lines.push(`URL: ${manifest.site.url}`);
    lines.push(`Captured: ${manifest.site.captured_at}`);
    lines.push(`Duration: ${(manifest.site.duration_ms / 1000).toFixed(1)}s`);
    lines.push('');
    lines.push('## Stats');
    lines.push(`- Frames: ${manifest.stats.total_frames}`);
    lines.push(`- Interactions: ${manifest.stats.total_interactions}`);
    lines.push(`- Effects cataloged: ${manifest.stats.total_effects}`);
    lines.push('');

    if (manifest.frameworks.length > 0) {
      lines.push('## Detected Frameworks');
      for (const fw of manifest.frameworks) {
        lines.push(`- ${fw.name} (${fw.type})${fw.version ? ' v' + fw.version : ''}`);
      }
      lines.push('');
    }

    if (Object.keys(manifest.stats.categories).length > 0) {
      lines.push('## Effect Categories');
      for (const [cat, count] of Object.entries(manifest.stats.categories)) {
        lines.push(`- ${cat}: ${count}`);
      }
      lines.push('');
    }

    if (manifest.effect_catalog.length > 0) {
      lines.push('## Effect Catalog');
      for (const effect of manifest.effect_catalog) {
        lines.push(`### ${effect.id}: ${effect.name}`);
        lines.push(`Category: ${effect.category} > ${effect.subcategory}`);
        lines.push(`Trigger: ${effect.triggers.join(', ')}`);
        if (effect.library) lines.push(`Library: ${effect.library}`);
        lines.push(`Selector: \`${effect.selector}\``);
        lines.push('```css');
        lines.push(effect.code_snippet);
        lines.push('```');
        lines.push('');
      }
    }

    lines.push('## Output Structure');
    lines.push('```');
    lines.push(`${manifest.site.domain}/`);
    lines.push('  frames/          # Visual frames (~10fps)');
    lines.push('  code/            # HTML snapshots (start + end)');
    lines.push('  effects/         # Detected effects & catalog');
    lines.push('  interactions/    # User interaction log');
    lines.push('  metadata.json    # Session metadata');
    lines.push('  dataset.json     # Complete annotated dataset');
    lines.push('  training-pairs.jsonl  # One-line-per-frame for training');
    lines.push('  SUMMARY.md       # This file');
    lines.push('```');

    writeFileSync(join(sitePath, 'SUMMARY.md'), lines.join('\n'));
  }

  private loadJSON(path: string): any {
    try {
      if (existsSync(path)) {
        return JSON.parse(readFileSync(path, 'utf-8'));
      }
    } catch (e) {
      log.warn('Failed to load JSON:', path, e);
    }
    return null;
  }
}
```

- [ ] **Step 2: Commit**

```bash
git add src/main/annotationCompiler.ts
git commit -m "feat: annotation compiler produces structured training dataset with effect catalog"
```

---

## Task 6: Update FileManager for Domain-Named Folders and Richer Session Info

**Files:**
- Modify: `src/main/fileManager.ts`

- [ ] **Step 1: Update FileManager with new data categories in session info**

Key changes:
- Add `hasEffects`, `effectCount`, `hasInteractions`, `interactionCount` to `SessionInfo`
- `getSessionInfo` checks new directories

In the `SessionInfo` interface, add:

```typescript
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
```

In `getSessionInfo`, add checks for the new directories:

```typescript
// After the existing hasCode check:

// Check effects
let hasEffects = false;
let effectCount = 0;
if (existsSync(join(sitePath, 'effects'))) {
  const catalog = join(sitePath, 'effects', 'catalog.json');
  if (existsSync(catalog)) {
    hasEffects = true;
    try {
      const data = JSON.parse(readFileSync(catalog, 'utf-8'));
      effectCount = Array.isArray(data) ? data.length : 0;
    } catch (e) {}
  }
}

// Check interactions
let hasInteractions = false;
let interactionCount = 0;
if (existsSync(join(sitePath, 'interactions'))) {
  const events = join(sitePath, 'interactions', 'events.json');
  if (existsSync(events)) {
    hasInteractions = true;
    try {
      const data = JSON.parse(readFileSync(events, 'utf-8'));
      interactionCount = Array.isArray(data) ? data.length : 0;
    } catch (e) {}
  }
}

// Check summary and dataset
const hasSummary = existsSync(join(sitePath, 'SUMMARY.md'));
const hasDataset = existsSync(join(sitePath, 'dataset.json'));

// Duration from metadata
let duration = 0;
// (read from metadata.duration if available)
```

And return the new fields in the return object.

- [ ] **Step 2: Commit**

```bash
git add src/main/fileManager.ts
git commit -m "feat: file manager tracks effects, interactions, summary, and dataset status"
```

---

## Task 7: Update Electron Main Process and IPC

**Files:**
- Modify: `src/main/index.ts`
- Modify: `src/main/preload.ts`

- [ ] **Step 1: Wire frame count broadcasting in index.ts**

After `initializeManagers()`, add:

```typescript
screenRecorder.setOnFrameCountChanged((count) => {
  mainWindow?.webContents.send('frame-count-update', { count });
});
```

Add new IPC handler for real-time frame count:

```typescript
ipcMain.handle('get-frame-count', () => {
  return screenRecorder.getStatus().frameCount;
});
```

- [ ] **Step 2: Add new IPC channels to preload.ts**

Add to the `api` object:

```typescript
getFrameCount: () => ipcRenderer.invoke('get-frame-count'),
onFrameCountUpdate: (callback: (data: { count: number }) => void) => {
  ipcRenderer.on('frame-count-update', (_, data) => callback(data));
},
```

And update the `ElectronAPI` interface to match.

- [ ] **Step 3: Commit**

```bash
git add src/main/index.ts src/main/preload.ts
git commit -m "feat: real-time frame count broadcasting via IPC"
```

---

## Task 8: Update Renderer UI with Live Frame Counter and Rich Checklist

**Files:**
- Modify: `src/renderer/App.tsx`

- [ ] **Step 1: Add live frame counter during recording and richer session checklist**

Key UI additions:
1. **During recording**: Show a prominent live frame counter that updates in real-time
2. **Session cards**: Show effects, interactions, summary, dataset status in checklist
3. **Recording state**: Show a pulsing frame count so user knows it's working

Add `frameCountLive` state and subscribe to `frame-count-update` event:

```typescript
const [frameCountLive, setFrameCountLive] = useState(0);

// In useEffect:
window.electronAPI.onFrameCountUpdate?.((data) => {
  setFrameCountLive(data.count);
});
```

In the recording section of the JSX, add a prominent live counter:

```tsx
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
```

Update session card checklist to include new data:

```tsx
<div className="session-checklist">
  <div className="checklist-item">
    <CheckIcon checked={session.hasFrames} />
    <span>Frames</span>
    {session.hasFrames && <span className="checklist-detail">({session.frameCount})</span>}
  </div>
  <div className="checklist-item">
    <CheckIcon checked={session.hasCode} />
    <span>HTML/CSS/JS</span>
  </div>
  <div className="checklist-item">
    <CheckIcon checked={session.hasEffects} />
    <span>Effects</span>
    {session.hasEffects && <span className="checklist-detail">({session.effectCount})</span>}
  </div>
  <div className="checklist-item">
    <CheckIcon checked={session.hasInteractions} />
    <span>Interactions</span>
    {session.hasInteractions && <span className="checklist-detail">({session.interactionCount})</span>}
  </div>
  <div className="checklist-item">
    <CheckIcon checked={session.hasDataset} />
    <span>Dataset</span>
  </div>
  <div className="checklist-item">
    <CheckIcon checked={session.hasSummary} />
    <span>Summary</span>
  </div>
</div>
```

Add CSS for the live recording section (in the style tag):

```css
.recording-live {
  background: rgba(220, 38, 38, 0.08);
  border: 1px solid rgba(220, 38, 38, 0.2);
  border-radius: 12px;
  padding: 20px;
  margin-bottom: 24px;
  text-align: center;
}

.live-counter {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  margin-bottom: 16px;
}

.live-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: #DC2626;
  animation: pulse 1s infinite;
}

.live-label {
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 2px;
  color: #DC2626;
}

.live-stats-row {
  display: flex;
  justify-content: center;
  gap: 40px;
}

.live-stat {
  display: flex;
  flex-direction: column;
  align-items: center;
}

.live-stat-value {
  font-size: 32px;
  font-weight: 700;
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
}

.live-stat-label {
  font-size: 11px;
  color: var(--text-secondary);
  margin-top: 4px;
}
```

- [ ] **Step 2: Commit**

```bash
git add src/renderer/App.tsx
git commit -m "feat: live frame counter during recording, rich session checklist with effects/interactions"
```

---

## Task 9: Build and Test

- [ ] **Step 1: Build the project**

```bash
cd /Users/parandykt/Apps/website-scraper && npm run build
```

Fix any TypeScript errors that arise.

- [ ] **Step 2: Reload Chrome extension**

Navigate to `chrome://extensions`, enable Developer Mode, click "Load unpacked" and select the `extension/` folder (or reload if already loaded).

- [ ] **Step 3: Test the full workflow**

1. Launch the Electron app (`npm run dev`)
2. Open Chrome, navigate to a website with animations (e.g., a site using AOS or GSAP)
3. Click "Start Recording" in the extension popup
4. Verify the frame counter is incrementing in the popup
5. Scroll around, hover over elements, click things
6. Click "Stop Recording"
7. Verify the capture checklist appears with all items checked
8. Check the output folder — verify it's named by domain
9. Verify `SUMMARY.md`, `dataset.json`, `training-pairs.jsonl` exist
10. Verify `effects/catalog.json` has categorized effects

- [ ] **Step 4: Commit final state**

```bash
git add -A
git commit -m "feat: complete website capture pipeline with effects, interactions, and training annotations"
```
