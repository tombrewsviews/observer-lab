// Popup script for Web Curator Chrome Extension

let isRecording = false;
let currentUrl = '';
let durationInterval = null;
let interactionCountInterval = null;
let recordingStartTime = null;
let micPermission = 'unknown'; // 'unknown' | 'granted' | 'denied'
let API_PORT = 8765;
let API_URL = `http://127.0.0.1:${API_PORT}/api/command`;

async function discoverPort() {
  for (const port of [8765, 8766]) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/command`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'get_status' })
      });
      if (r.ok) {
        API_PORT = port;
        API_URL = `http://127.0.0.1:${port}/api/command`;
        return port;
      }
    } catch (e) { continue; }
  }
  return null;
}

// DOM elements
const statusEl = document.getElementById('status');
const statusTextEl = document.getElementById('status-text');
const urlEl = document.getElementById('current-url');
const actionBtn = document.getElementById('action-btn');
const btnText = document.getElementById('btn-text');
const btnIcon = document.getElementById('btn-icon');
const logEl = document.getElementById('log');
const liveStatsEl = document.getElementById('live-stats');
const durationCountEl = document.getElementById('duration-count');
const interactionCountEl = document.getElementById('interaction-count');
const checklistEl = document.getElementById('capture-checklist');
const checklistItemsEl = document.getElementById('checklist-items');
const micRowEl = document.getElementById('mic-row');
const micStatusEl = document.getElementById('mic-status');
const micDotEl = document.getElementById('mic-dot');
const interactionStatesEl = document.getElementById('interaction-states');

function log(message) {
  const time = new Date().toLocaleTimeString();
  logEl.innerHTML = `[${time}] ${message}<br>` + logEl.innerHTML;
}

// === MIC PERMISSION ===
function updateMicUI(status, label) {
  micPermission = status;
  micDotEl.className = 'mic-dot ' + status;
  micStatusEl.className = 'mic-status ' + status;
  micStatusEl.innerHTML = `<span class="mic-dot ${status}"></span>${label}`;
}

async function checkMicPermission() {
  // Check stored permission state
  const stored = await new Promise(r => chrome.storage.local.get('micPermission', r));
  if (stored.micPermission === 'granted') {
    updateMicUI('granted', 'Enabled');
    return;
  }
  if (stored.micPermission === 'denied') {
    updateMicUI('denied', 'Denied — click to retry');
    return;
  }
  // Check via permissions API if available
  try {
    const result = await navigator.permissions.query({ name: 'microphone' });
    if (result.state === 'granted') {
      chrome.storage.local.set({ micPermission: 'granted' });
      updateMicUI('granted', 'Enabled');
    } else if (result.state === 'denied') {
      updateMicUI('denied', 'Denied — click to retry');
    } else {
      updateMicUI('unknown', 'Click to enable');
    }
  } catch {
    updateMicUI('unknown', 'Click to enable');
  }
}

async function requestMicPermission() {
  // Open a dedicated tab for mic permission — popups can't reliably trigger the prompt
  const permUrl = chrome.runtime.getURL('mic-permission.html');
  chrome.tabs.create({ url: permUrl });
}

// Listen for interaction-states updates from content script
chrome.runtime.onMessage.addListener((message) => {
  if (message && message.type === 'interaction-states' && message.states) {
    updateInteractionChecklist(message.states);
  }
});

// Listen for storage changes (mic-permission.html sets micPermission when granted)
chrome.storage.onChanged.addListener((changes) => {
  if (changes.micPermission) {
    const newVal = changes.micPermission.newValue;
    if (newVal === 'granted') {
      updateMicUI('granted', 'Enabled');
      log('Mic permission granted');
    } else if (newVal === 'denied') {
      updateMicUI('denied', 'Denied — click to retry');
    }
  }
});

function updateUI() {
  if (isRecording) {
    statusEl.className = 'status recording';
    statusTextEl.textContent = 'Recording...';
    actionBtn.className = 'btn btn-stop';
    btnIcon.textContent = '■';
    btnText.textContent = 'Stop Recording';
    liveStatsEl.style.display = 'grid';
    checklistEl.style.display = 'none';
    interactionStatesEl.style.display = 'block';
  } else {
    statusEl.className = 'status idle';
    statusTextEl.textContent = 'Ready';
    actionBtn.className = 'btn btn-start';
    btnIcon.textContent = '●';
    btnText.textContent = 'Start Recording';
    liveStatsEl.style.display = 'none';
    interactionStatesEl.style.display = 'none';
  }
}

function updateInteractionChecklist(states) {
  const stateMap = {
    pageLoaded: 'state-pageLoaded',
    idleObserved: 'state-idleObserved',
    firstScroll: 'state-firstScroll',
    deepScroll: 'state-deepScroll',
    buttonHover: 'state-buttonHover',
    cardLinkHover: 'state-cardLinkHover',
    clickCaptured: 'state-clickCaptured',
    pageTransition: 'state-pageTransition',
    bottomReached: 'state-bottomReached',
    returnToTop: 'state-returnToTop',
    idleWait: 'state-idleWait',
  };
  for (const [key, id] of Object.entries(stateMap)) {
    const el = document.getElementById(id);
    if (el) el.checked = !!states[key];
  }
}

function showChecklist(data) {
  checklistEl.style.display = 'block';
  const items = [
    { label: 'HTML Snapshot (Start)', captured: !!data.startSnapshot },
    { label: 'HTML Snapshot (End)', captured: !!data.endSnapshot },
    { label: `Recording Duration: ${data.durationS ? data.durationS + 's' : 'n/a'}`, captured: (data.durationS || 0) > 0 },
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

// Send message to content script via background relay
async function sendToContentScript(action, chunk, page, apiPort) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ target: 'content-script', data: { action, chunk, page, apiPort } }, (response) => {
      if (chrome.runtime.lastError) {
        console.log('Content script message error:', chrome.runtime.lastError.message);
        resolve({});
      } else {
        resolve(response || {});
      }
    });
  });
}

// Fetch all pages of cursor targets from content script
async function fetchAllCursorTargets() {
  const allTargets = [];
  let page = 0;
  let hasMore = true;
  while (hasMore) {
    const result = await sendToContentScript('getStopData', 'cursorTargets', page);
    const data = result.data || [];
    allTargets.push(...data);
    hasMore = result.hasMore || false;
    page++;
  }
  return allTargets;
}

// === DIRECT INJECTION: Capture page snapshot directly (bypasses message size limits) ===
async function capturePageSnapshot(tabId) {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const html = document.documentElement.outerHTML;
        const title = document.title;
        const url = window.location.href;
        const scripts = Array.from(document.querySelectorAll('script')).map(s => ({
          src: s.src || null, type: s.type || 'text/javascript', async: s.async, defer: s.defer,
          inline: !s.src ? (s.textContent || '').slice(0, 500) : null
        }));
        const stylesheets = Array.from(document.querySelectorAll('link[rel="stylesheet"], style')).map(s => {
          if (s.tagName === 'LINK') return { type: 'external', href: s.href, media: s.media };
          else return { type: 'inline', content: (s.textContent || '').slice(0, 5000) };
        });
        const meta = {};
        document.querySelectorAll('meta').forEach(m => {
          const name = m.getAttribute('name') || m.getAttribute('property');
          if (name) meta[name] = m.getAttribute('content');
        });
        const fonts = [];
        document.querySelectorAll('link[rel="preload"][as="font"], link[href*="fonts"], link[href*="typekit"]').forEach(l => fonts.push(l.href));
        return { html, title, url, scripts, stylesheets, meta, fonts };
      }
    });
    return results?.[0]?.result || null;
  } catch (e) {
    log('Snapshot capture failed: ' + e.message);
    return null;
  }
}

// === DIRECT INJECTION: Detect frameworks from MAIN world ===
async function detectFrameworksMainWorld(tabId) {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: () => {
        const fw = [];
        if (window.gsap) fw.push({ name: 'GSAP', type: 'animation', version: window.gsap.version || 'unknown' });
        if (window.ScrollTrigger) fw.push({ name: 'GSAP ScrollTrigger', type: 'scroll-animation' });
        if (window.AOS) fw.push({ name: 'AOS', type: 'scroll-animation', version: window.AOS.version || 'unknown' });
        if (window.Lenis) fw.push({ name: 'Lenis', type: 'smooth-scroll' });
        if (window.LocomotiveScroll) fw.push({ name: 'Locomotive Scroll', type: 'smooth-scroll' });
        if (window.Swiper) fw.push({ name: 'Swiper', type: 'slider' });
        if (window.anime) fw.push({ name: 'Anime.js', type: 'animation' });
        if (window.THREE) fw.push({ name: 'Three.js', type: '3d', version: window.THREE.REVISION || 'unknown' });
        if (window.PIXI) fw.push({ name: 'PixiJS', type: '2d-canvas' });
        if (window.Rellax) fw.push({ name: 'Rellax', type: 'scroll-effect' });
        if (window.Splitting) fw.push({ name: 'Splitting.js', type: 'text-animation' });
        if (window.Typed) fw.push({ name: 'Typed.js', type: 'text-animation' });
        if (window.WOW) fw.push({ name: 'WOW.js', type: 'scroll-animation' });
        if (window.Flickity) fw.push({ name: 'Flickity', type: 'carousel' });
        if (window.Isotope || window.Masonry) fw.push({ name: 'Masonry/Isotope', type: 'layout' });
        if (window.Barba) fw.push({ name: 'Barba.js', type: 'page-transition' });
        if (window.lottie) fw.push({ name: 'Lottie', type: 'vector-animation' });
        if (window.__NEXT_DATA__) fw.push({ name: 'Next.js', type: 'framework' });
        if (window.__NUXT__) fw.push({ name: 'Nuxt.js', type: 'framework' });
        if (window.__svelte) fw.push({ name: 'Svelte', type: 'framework' });
        if (window.React || window.__REACT_DEVTOOLS_GLOBAL_HOOK__) fw.push({ name: 'React', type: 'framework' });
        if (window.Vue) fw.push({ name: 'Vue.js', type: 'framework', version: window.Vue.version || 'unknown' });
        if (window.angular || window.ng) fw.push({ name: 'Angular', type: 'framework' });
        if (window.ScrollMagic) fw.push({ name: 'ScrollMagic', type: 'scroll-animation' });
        if (window.motion) fw.push({ name: 'Framer Motion', type: 'animation' });
        return fw;
      }
    });
    return results?.[0]?.result || [];
  } catch (e) {
    return [];
  }
}

// === DIRECT INJECTION: Extract design system (colors, typography, spacing) ===
async function extractDesignSystem(tabId) {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const colors = new Map();
        const fonts = new Map();
        const fontSizes = new Map();
        const spacings = new Map();
        const lineHeights = new Map();
        const borderRadii = new Map();

        const els = document.querySelectorAll('h1,h2,h3,h4,h5,h6,p,a,button,span,div,section,header,footer,nav,li,input,label,img,td,th');
        for (const el of els) {
          try {
            const cs = window.getComputedStyle(el);
            // Colors
            for (const prop of ['color', 'backgroundColor', 'borderColor']) {
              const v = cs[prop];
              if (v && v !== 'rgba(0, 0, 0, 0)' && v !== 'transparent') {
                colors.set(v, (colors.get(v) || 0) + 1);
              }
            }
            // Fonts
            const ff = cs.fontFamily?.split(',')[0]?.trim().replace(/['"]/g, '');
            if (ff) fonts.set(ff, (fonts.get(ff) || 0) + 1);
            // Font sizes
            const fs = cs.fontSize;
            if (fs && fs !== '0px') fontSizes.set(fs, (fontSizes.get(fs) || 0) + 1);
            // Line heights
            const lh = cs.lineHeight;
            if (lh && lh !== 'normal') lineHeights.set(lh, (lineHeights.get(lh) || 0) + 1);
            // Border radius
            const br = cs.borderRadius;
            if (br && br !== '0px') borderRadii.set(br, (borderRadii.get(br) || 0) + 1);
            // Spacing (margin + padding on containers)
            const tag = el.tagName.toLowerCase();
            if (['section','div','header','footer','nav','main'].includes(tag)) {
              for (const sp of ['marginTop','marginBottom','paddingTop','paddingBottom','paddingLeft','paddingRight','gap']) {
                const v = cs[sp];
                if (v && v !== '0px' && v !== 'auto' && v !== 'normal') {
                  spacings.set(v, (spacings.get(v) || 0) + 1);
                }
              }
            }
          } catch(e) {}
        }

        const sortMap = (m) => [...m.entries()].sort((a,b) => b[1]-a[1]).slice(0, 20).map(([v,c]) => ({value:v, count:c}));

        return {
          colors: sortMap(colors),
          fonts: sortMap(fonts),
          fontSizes: sortMap(fontSizes),
          lineHeights: sortMap(lineHeights),
          spacings: sortMap(spacings),
          borderRadii: sortMap(borderRadii)
        };
      }
    });
    return results?.[0]?.result || {};
  } catch(e) { return {}; }
}

// === DIRECT INJECTION: Extract CSS variables (design tokens) ===
async function extractCSSVariables(tabId) {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const vars = {};
        // From computed style on :root
        const rootStyle = window.getComputedStyle(document.documentElement);
        for (let i = 0; i < rootStyle.length; i++) {
          const prop = rootStyle[i];
          if (prop.startsWith('--')) {
            vars[prop] = rootStyle.getPropertyValue(prop).trim();
          }
        }
        // From stylesheets
        for (const sheet of document.styleSheets) {
          try {
            for (const rule of sheet.cssRules) {
              if (rule.selectorText === ':root' || rule.selectorText === 'html') {
                for (let i = 0; i < rule.style.length; i++) {
                  const prop = rule.style[i];
                  if (prop.startsWith('--')) {
                    vars[prop] = rule.style.getPropertyValue(prop).trim();
                  }
                }
              }
            }
          } catch(e) {}
        }
        return vars;
      }
    });
    return results?.[0]?.result || {};
  } catch(e) { return {}; }
}

// === DIRECT INJECTION: Detect reusable component patterns ===
async function detectComponents(tabId) {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const components = [];
        const sections = document.querySelectorAll('section, [class*="section"], main > div, [class*="container"]');

        for (const section of sections) {
          const children = Array.from(section.children).filter(c => c.tagName !== 'SCRIPT' && c.tagName !== 'STYLE');
          if (children.length < 2) continue;

          // Group children by structural signature
          const groups = new Map();
          for (const child of children) {
            const sig = getSignature(child);
            if (!groups.has(sig)) groups.set(sig, []);
            groups.get(sig).push(child);
          }

          for (const [sig, els] of groups) {
            if (els.length >= 2) {
              const rep = els[0];
              const cs = window.getComputedStyle(rep);
              components.push({
                name: guessComponentName(rep),
                count: els.length,
                signature: sig,
                parent_selector: getSelector(section),
                template_tag: rep.tagName.toLowerCase(),
                template_classes: Array.from(rep.classList || []).slice(0, 5),
                template_html: rep.outerHTML.slice(0, 500),
                template_styles: {
                  display: cs.display, width: cs.width, padding: cs.padding,
                  margin: cs.margin, borderRadius: cs.borderRadius,
                  backgroundColor: cs.backgroundColor, boxShadow: cs.boxShadow
                },
                instances: els.map(e => getSelector(e))
              });
            }
          }
        }

        function getSignature(el) {
          const tag = el.tagName.toLowerCase();
          const childTags = Array.from(el.children).map(c => c.tagName.toLowerCase()).sort().join(',');
          const classPattern = Array.from(el.classList || []).filter(c => !/[0-9]/.test(c)).sort().join(' ');
          return `${tag}|${childTags}|${classPattern}`;
        }

        function guessComponentName(el) {
          const cls = Array.from(el.classList || []);
          const meaningful = cls.find(c => /card|item|feature|product|post|article|testimonial|team|service|pricing|step|slide/i.test(c));
          return meaningful || el.tagName.toLowerCase() + '-component';
        }

        function getSelector(el) {
          if (!el || !el.tagName) return 'unknown';
          if (el.id) return '#' + el.id;
          let s = el.tagName.toLowerCase();
          if (el.className && typeof el.className === 'string') {
            const cls = el.className.split(/\s+/).filter(c => c && c.length < 30).slice(0, 2);
            if (cls.length) s += '.' + cls.join('.');
          }
          return s;
        }

        return components;
      }
    });
    return results?.[0]?.result || [];
  } catch(e) { return []; }
}

// === DIRECT INJECTION: Detect CSS animations and effects ===
async function detectEffectsDirectly(tabId) {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const animations = [];
        const keyframeRules = {};
        const scrollElements = [];
        const hoverEffects = [];

        // Extract @keyframes and animations from same-origin stylesheets
        for (const sheet of document.styleSheets) {
          try {
            const rules = sheet.cssRules;
            if (!rules) continue;
            for (const rule of rules) {
              if (rule instanceof CSSKeyframesRule) {
                const steps = [];
                for (const kf of rule.cssRules) steps.push({ offset: kf.keyText, styles: kf.cssText });
                keyframeRules[rule.name] = { name: rule.name, steps, source: sheet.href || 'inline' };
              }
              // Hover effects
              if (rule.selectorText && rule.selectorText.includes(':hover')) {
                const props = {};
                for (let i = 0; i < rule.style.length; i++) {
                  const p = rule.style[i];
                  props[p] = rule.style.getPropertyValue(p);
                }
                if (Object.keys(props).length > 0) {
                  hoverEffects.push({
                    selector: rule.selectorText,
                    baseSelector: rule.selectorText.replace(/:hover/g, '').trim(),
                    properties: props,
                    source: sheet.href || 'inline'
                  });
                }
              }
            }
          } catch(e) {} // cross-origin
        }

        // Scan interactive elements for computed animations/transitions
        const selectors = 'a, button, [class*="btn"], [class*="card"], [class*="hero"], [class*="nav"], [class*="animate"], [class*="fade"], [class*="slide"], [data-aos], .wow, img, h1, h2, h3, section, header, footer, [class*="hover"], [class*="transition"]';
        for (const el of document.querySelectorAll(selectors)) {
          try {
            const cs = window.getComputedStyle(el);
            const getCSSSelector = (el) => {
              if (el.id) return '#' + el.id;
              let s = el.tagName.toLowerCase();
              if (el.className && typeof el.className === 'string') {
                const cls = el.className.split(/\s+/).filter(c => c && c.length < 30).slice(0, 2);
                if (cls.length) s += '.' + cls.join('.');
              }
              return s;
            };

            if (cs.animationName && cs.animationName !== 'none') {
              animations.push({
                type: 'css-animation', selector: getCSSSelector(el), animationName: cs.animationName,
                duration: cs.animationDuration, timingFunction: cs.animationTimingFunction,
                delay: cs.animationDelay, iterationCount: cs.animationIterationCount,
                keyframes: keyframeRules[cs.animationName] || null
              });
            }
            if (cs.transition && cs.transition !== 'all 0s ease 0s' && cs.transition !== 'none' && !cs.transition.startsWith('all 0s')) {
              animations.push({
                type: 'css-transition', selector: getCSSSelector(el), transition: cs.transition,
                transitionProperty: cs.transitionProperty, transitionDuration: cs.transitionDuration
              });
            }
          } catch(e) {}
        }

        // Scroll animation elements
        for (const el of document.querySelectorAll('[data-aos], .wow, [data-parallax], [data-rellax-speed], [data-speed], .pin-spacer, [data-scroll], [class*="animate-"], [class*="reveal"], [class*="fade-in"], [class*="slide-"]')) {
          const d = el.dataset || {};
          const cls = Array.from(el.classList || []);
          let effect = null;
          if (d.aos) effect = { library: 'AOS', effect: d.aos, duration: d.aosDuration, delay: d.aosDelay, easing: d.aosEasing };
          else if (cls.some(c => c.includes('pin-spacer'))) effect = { library: 'GSAP', effect: 'scrollTrigger' };
          else if (cls.includes('wow')) effect = { library: 'WOW.js', effect: d.wowAnimation || 'fadeIn', duration: d.wowDuration };
          else if (d.parallax || d.speed || d.rellaxSpeed) effect = { library: 'parallax', effect: 'parallax', speed: d.speed || d.rellaxSpeed };
          else { const rc = cls.find(c => /fade|slide|reveal|animate/.test(c)); if (rc) effect = { library: 'custom', effect: rc }; }
          if (effect) {
            let rect = { x:0, y:0, width:0, height:0, top:0, bottom:0 };
            try { rect = el.getBoundingClientRect(); } catch(e) {}
            scrollElements.push({ selector: el.id ? '#'+el.id : el.tagName.toLowerCase(), tag: el.tagName.toLowerCase(), ...effect, rect });
          }
        }

        // Also detect inline opacity:0 elements (scroll reveal targets)
        for (const el of document.querySelectorAll('[style*="opacity: 0"], [style*="opacity:0"]')) {
          let rect = { x:0, y:0, width:0, height:0, top:0, bottom:0 };
          try { rect = el.getBoundingClientRect(); } catch(e) {}
          if (rect.top > window.innerHeight) {
            scrollElements.push({
              selector: el.id ? '#'+el.id : el.tagName.toLowerCase(),
              tag: el.tagName.toLowerCase(), library: 'custom/inline', effect: 'reveal-on-scroll', rect
            });
          }
        }

        return {
          cssAnimations: { animations, keyframes: keyframeRules },
          scrollElements,
          hoverEffects
        };
      }
    });
    return results?.[0]?.result || { cssAnimations: { animations: [], keyframes: {} }, scrollElements: [], hoverEffects: [] };
  } catch (e) {
    return { cssAnimations: { animations: [], keyframes: {} }, scrollElements: [], hoverEffects: [] };
  }
}

// Probe hover effects by dispatching mouseenter/mouseleave and comparing styles
async function probeHoverEffects(tabId) {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const hoverEffects = [];
        const HOVER_PROPS = ['color','backgroundColor','borderColor','boxShadow','transform','opacity','textDecoration','outline','scale','filter','backgroundImage','borderRadius'];

        // Target interactive elements likely to have hover effects
        const targets = document.querySelectorAll('a, button, [class*="btn"], [class*="card"], [class*="link"], [role="button"], input[type="submit"], [class*="cta"], [class*="nav"] a, [class*="menu"] a, [class*="hover"]');

        const getSelector = (el) => {
          if (el.id) return '#' + el.id;
          let s = el.tagName.toLowerCase();
          if (el.className && typeof el.className === 'string') {
            const cls = el.className.split(/\s+/).filter(c => c && c.length < 30).slice(0, 2);
            if (cls.length) s += '.' + cls.join('.');
          }
          return s;
        };

        for (const el of targets) {
          try {
            // Capture styles in normal state
            const csBefore = window.getComputedStyle(el);
            const before = {};
            for (const p of HOVER_PROPS) before[p] = csBefore[p];
            const transitionValue = csBefore.transition;

            // Dispatch mouseenter to trigger :hover
            el.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
            el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));

            // Read styles in hover state (synchronous — CSS :hover is applied by the dispatched event)
            const csAfter = window.getComputedStyle(el);
            const after = {};
            const changes = {};
            let hasChange = false;
            for (const p of HOVER_PROPS) {
              after[p] = csAfter[p];
              if (before[p] !== after[p]) {
                changes[p] = { from: before[p], to: after[p] };
                hasChange = true;
              }
            }

            // Dispatch mouseleave to reset
            el.dispatchEvent(new MouseEvent('mouseleave', { bubbles: true }));
            el.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));

            if (hasChange) {
              hoverEffects.push({
                selector: getSelector(el),
                tag: el.tagName.toLowerCase(),
                text: (el.textContent || '').slice(0, 60).trim(),
                transition: transitionValue !== 'all 0s ease 0s' ? transitionValue : null,
                changes,
                before, after
              });
            }
          } catch(e) {}
        }

        return hoverEffects;
      }
    });
    return results?.[0]?.result || [];
  } catch(e) { return []; }
}

// Merge framework lists, deduplicating by name
function mergeFrameworks(list1, list2) {
  const seen = new Set();
  const merged = [];
  for (const fw of [...list1, ...list2]) {
    if (!seen.has(fw.name)) {
      seen.add(fw.name);
      merged.push(fw);
    }
  }
  return merged;
}

function formatDuration(ms) {
  const totalSec = Math.floor(ms / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${String(sec).padStart(2, '0')}`;
}

function startPolling() {
  // Fetch the actual recording start time from the app so reopening the popup doesn't reset it
  apiCall({ type: 'get_status' }).then((status) => {
    if (status.recordingStartTime) {
      recordingStartTime = status.recordingStartTime;
    } else {
      recordingStartTime = Date.now();
    }
  });
  durationInterval = setInterval(() => {
    if (recordingStartTime) {
      durationCountEl.textContent = formatDuration(Date.now() - recordingStartTime);
    }
  }, 1000);
  interactionCountInterval = setInterval(async () => {
    const response = await sendToContentScript('getInteractionCount');
    if (response.count !== undefined) {
      interactionCountEl.textContent = response.count;
    }
  }, 500);
}

function stopPolling() {
  if (durationInterval) { clearInterval(durationInterval); durationInterval = null; }
  if (interactionCountInterval) { clearInterval(interactionCountInterval); interactionCountInterval = null; }
  recordingStartTime = null;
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

    // Run all detection in parallel using direct injection (more reliable than message relay)
    const [pageSnapshot, mainWorldFw, effectsData, designSystem, cssVariables, components, probedHovers] = await Promise.all([
      capturePageSnapshot(tab.id),
      detectFrameworksMainWorld(tab.id),
      detectEffectsDirectly(tab.id),
      extractDesignSystem(tab.id),
      extractCSSVariables(tab.id),
      detectComponents(tab.id),
      probeHoverEffects(tab.id)
    ]);

    // Also start interaction tracking in content script (pass discovered port)
    const contentScriptResult = await sendToContentScript('startCapture', null, null, API_PORT);
    const domFrameworks = contentScriptResult.frameworks || [];

    // Merge all frameworks
    const allFrameworks = mergeFrameworks(mainWorldFw, domFrameworks);

    // Merge CSS-rule hover effects + runtime-probed hover effects
    const allHoverEffects = [...(effectsData.hoverEffects || []), ...probedHovers];

    log(`Detected ${allFrameworks.length} frameworks`);
    log(`Found ${effectsData.cssAnimations?.animations?.length || 0} CSS animations`);
    log(`Found ${effectsData.scrollElements?.length || 0} scroll effects`);
    log(`Found ${allHoverEffects.length} hover effects (${effectsData.hoverEffects?.length || 0} CSS + ${probedHovers.length} probed)`);
    log(`Design system: ${designSystem.colors?.length || 0} colors, ${designSystem.fonts?.length || 0} fonts`);
    log(`CSS variables: ${Object.keys(cssVariables).length} tokens`);
    log(`Components: ${components.length} patterns detected`);

    const response = await apiCall({
      type: 'start_recording',
      url: currentUrl,
      title: tab.title || 'Unknown',
      pageData: pageSnapshot,
      frameworks: allFrameworks,
      cssAnimations: effectsData.cssAnimations,
      scrollElements: effectsData.scrollElements,
      hoverEffects: allHoverEffects,
      designSystem: designSystem,
      cssVariables: cssVariables,
      components: components
    });

    if (response.type === 'recording_started') {
      isRecording = true;
      updateUI();
      startPolling();
      log('Recording started: ' + response.domain);

      // Send recording epoch and port to content script for clock sync
      if (response.recording_start_epoch_ms) {
        chrome.storage.local.set({ recording_start_epoch_ms: response.recording_start_epoch_ms, apiPort: API_PORT });
      }

      // Verify content script is tracking; retry up to 3 times if not
      const verifyTracking = async () => {
        await new Promise(r => setTimeout(r, 200));
        for (let attempt = 0; attempt < 3; attempt++) {
          const check = await sendToContentScript('getInteractionCount');
          if (check && check.isRecording) return;
          log('Content script not tracking — retry ' + (attempt + 1));
          await sendToContentScript('startCapture', null, null, API_PORT);
          await new Promise(r => setTimeout(r, 500));
        }
      };
      verifyTracking();

      // Audio is handled by the Electron app (sox/rec), not the extension.
      // The app automatically starts mic recording on start_recording.
      // Just check status and update UI.
      setTimeout(async () => {
        const audioStatus = await apiCall({ type: 'get_status' });
        if (audioStatus.audioStatus?.isAudioActive) {
          updateMicUI('active', 'Recording...');
          log('Narration recording active (via app)');
        } else {
          updateMicUI('granted', 'App handles audio');
          log('Audio recording managed by app');
        }
      }, 1000); // Wait for sox to start
    } else {
      log('Error: ' + (response.message || 'Failed to start'));
    }
  } else {
    // === STOP RECORDING ===
    log('Stopping capture...');

    // Audio stop is handled by the Electron app automatically on stop_recording

    // 1. Get end snapshot directly (reliable, bypasses message relay)
    const endSnapshot = await capturePageSnapshot(tab.id);

    // 2. Stop tracking — only gets small summary back (avoids message size limits)
    const stopResult = await sendToContentScript('stopCapture');
    const interactionSummary = stopResult.interactionSummary || {};

    log(`Summary: ${interactionSummary.totalClicks || 0} clicks, ${interactionSummary.totalHovers || 0} hovers, ${interactionSummary.totalScrollEvents || 0} scrolls`);
    log(`  ${interactionSummary.totalDOMMutations || 0} mutations, ${interactionSummary.totalStyleChanges || 0} style changes, ${interactionSummary.totalVisibilityEvents || 0} viewport events`);

    // 3. Retrieve data in separate chunks (each chunk is a separate message, avoids size limits)
    log('Retrieving captured data...');
    const getChunk = async (chunk) => {
      const result = await sendToContentScript('getStopData', chunk);
      return result.data || [];
    };

    // Fetch chunks in parallel where possible
    const [interactions, causalChains, sectionTree] = await Promise.all([
      getChunk('interactions'),
      getChunk('causalChains'),
      getChunk('sectionTree')
    ]);

    const [domMutations, styleChanges, visibilityEvents] = await Promise.all([
      getChunk('domMutations'),
      getChunk('styleChanges'),
      getChunk('visibilityEvents')
    ]);

    // Fetch cursor targets (paginated — may be large)
    const cursorTargets = await fetchAllCursorTargets();
    if (cursorTargets.length > 0) {
      log(`Retrieved ${cursorTargets.length} cursor targets`);
    }

    // Clear pending data from content script
    await sendToContentScript('clearStopData');

    const totalEvents = interactions.length + domMutations.length + styleChanges.length + visibilityEvents.length;
    log(`Retrieved ${totalEvents} events, ${causalChains.length} chains, ${sectionTree.length} sections`);

    // 4. Detect effects at end state
    const endEffects = await detectEffectsDirectly(tab.id);

    // 5. Send everything to Electron
    const response = await apiCall({
      type: 'stop_recording',
      url: currentUrl,
      interactions: interactions,
      domMutations: domMutations,
      styleChanges: styleChanges,
      visibilityEvents: visibilityEvents,
      causalChains: causalChains,
      sectionTree: sectionTree,
      interactionSummary: interactionSummary,
      endSnapshot: endSnapshot,
      endScrollElements: endEffects.scrollElements,
      cursorTargets: cursorTargets
    });

    stopPolling();

    if (response.type === 'recording_stopped') {
      isRecording = false;
      updateUI();
      const durationS = interactionSummary.durationMs ? Math.round(interactionSummary.durationMs / 1000) : 0;
      log(`Recording saved (${durationS}s)`);
      showChecklist({
        startSnapshot: true,
        endSnapshot: !!endSnapshot,
        durationS: durationS,
        interactionCount: totalEvents,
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

async function checkStatus() {
  try {
    const response = await apiCall({ type: 'get_status' });
    if (response.type !== 'error') {
      if (response.isRecording !== isRecording) {
        isRecording = response.isRecording;
        updateUI();
        if (isRecording) {
          startPolling();
          // Ensure content script is tracking — it may have loaded after startCapture was sent
          ensureContentScriptTracking();
        } else {
          stopPolling();
        }
      }
    }
  } catch (e) {}
}

async function ensureContentScriptTracking() {
  const result = await sendToContentScript('getInteractionCount');
  if (result && !result.isRecording) {
    // Content script is loaded but not tracking — send startCapture
    log('Content script not tracking — re-sending startCapture');
    await sendToContentScript('startCapture', null, null, API_PORT);
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  log('Popup loaded');
  const tab = await getCurrentTab();
  if (tab?.url) {
    currentUrl = tab.url;
    urlEl.textContent = currentUrl;
  }
  actionBtn.addEventListener('click', handleAction);
  micRowEl.addEventListener('click', requestMicPermission);
  checkMicPermission();

  // Discover which port the Electron app is running on
  await discoverPort();

  // Check status and ensure content script is tracking if recording is active
  const status = await apiCall({ type: 'get_status' });
  if (status.type !== 'error' && status.isRecording) {
    isRecording = true;
    updateUI();
    startPolling();
    await ensureContentScriptTracking();
  }

  setInterval(checkStatus, 2000);
});
