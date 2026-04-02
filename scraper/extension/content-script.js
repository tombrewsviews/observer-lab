// extension/content-script.js
// Rich interaction + DOM mutation + style change tracking for training data
// Runs in ISOLATED world — can access DOM but NOT page JS globals
// Links every user action → DOM change → visual frame for model training

(function() {
  'use strict';

  let apiPort = 8765;

  const state = {
    isRecording: false,
    interactions: [],      // clicks, hovers, scrolls with full context
    domMutations: [],      // element additions, removals, attribute changes
    styleChanges: [],      // computed style transitions captured over time
    visibilityEvents: [],  // elements entering/leaving viewport
    recordingStartTime: 0,
    recordingStartEpochMs: null,
    eventListeners: [],
    observers: [],
    styleSnapshots: new Map(), // selector -> last known styles
    scrollY: 0,
    frameCounter: 0,
    chainCounter: 0,
    activeChains: new Map(), // selector -> {chainId, events: [...]}
    // Audio narration
    micStatus: 'inactive',
    mediaRecorder: null,
    audioStream: null,
    audioChunkIndex: 0,
    droppedAudioChunks: [],
    audioStartTime: 0,
    // Cursor target tracking
    cursorX: 0,
    cursorY: 0,
    cursorTargets: [],
    cursorTrackingObstructed: false,
    lastCursorSelector: null,
    lastCursorLogTime: 0,
    cursorInterval: null,
  };

  const CURSOR_TARGET_CAP = 5000;
  const CURSOR_SAMPLE_INTERVAL_MS = 200;
  const SCROLL_DEBOUNCE_MS = 150;
  const STYLE_MUTATION_THROTTLE_MS = 500;
  const EVENT_BATCH_INTERVAL_MS = 500;

  const TRACKED_STYLE_PROPS = [
    'opacity', 'transform', 'backgroundColor', 'color', 'width', 'height',
    'top', 'left', 'right', 'bottom', 'margin', 'padding',
    'borderRadius', 'boxShadow', 'filter', 'clipPath',
    'scale', 'rotate', 'translate', 'visibility', 'display',
    'backgroundImage', 'backgroundPosition', 'backgroundSize',
    'fontSize', 'fontWeight', 'letterSpacing', 'lineHeight', 'textTransform',
    'borderColor', 'borderWidth', 'outline', 'textDecoration',
    'maxHeight', 'maxWidth', 'overflow', 'zIndex', 'position',
    'gridTemplateColumns', 'flexDirection', 'gap', 'alignItems', 'justifyContent'
  ];

  function elapsed() { return Date.now() - state.recordingStartTime; }
  function estimatedFrame() { return Math.floor(elapsed() / 100); }

  function getTimestamp() {
    return state.recordingStartEpochMs
      ? (Date.now() - state.recordingStartEpochMs) / 1000
      : (Date.now() - state.recordingStartTime) / 1000
  }

  // === RICH INTERACTION TRACKING ===
  function startTracking() {
    // --- CLICK ---
    const clickHandler = (e) => {
      if (!state.isRecording) return;
      const target = e.target;
      const interaction = buildInteraction('click', target, e);

      // Capture the element's computed styles BEFORE the click triggers changes
      interaction.stylesBefore = captureComputedStyles(target);

      // Capture parent context (what section is this in?)
      interaction.context = getElementContext(target);

      // Capture any onclick/event handler hints
      interaction.eventHandlers = getEventHandlerHints(target);

      // Schedule a "styles after" capture 100ms later to detect click-triggered transitions
      const sel = interaction.target.selector;
      setTimeout(() => {
        if (!state.isRecording) return;
        const stylesAfter = captureComputedStyles(target);
        const changes = diffStyles(interaction.stylesBefore, stylesAfter);
        if (changes.length > 0) {
          state.styleChanges.push({
            type: 'click-transition',
            timestamp: Date.now(), elapsed_ms: elapsed(), estimated_frame: estimatedFrame(),
            selector: sel, trigger: 'click',
            changes, stylesBefore: interaction.stylesBefore, stylesAfter
          });
        }
      }, 150);

      state.interactions.push(interaction);
    };
    document.addEventListener('click', clickHandler, true);
    state.eventListeners.push({ event: 'click', handler: clickHandler, el: document, capture: true });

    // --- HOVER (mouseenter/mouseleave for proper tracking) ---
    let lastHoverTarget = null;
    let lastHoverStyles = null;
    let lastHoverTime = 0;

    const hoverEnterHandler = (e) => {
      if (!state.isRecording) return;
      if (Date.now() - lastHoverTime < 300) return;
      lastHoverTime = Date.now();

      const target = e.target;
      if (!target || !target.tagName) return;

      // Only track meaningful elements
      const tag = target.tagName.toLowerCase();
      if (['html', 'body', 'script', 'style', 'link', 'meta', 'head'].includes(tag)) return;

      lastHoverTarget = target;
      lastHoverStyles = captureComputedStyles(target);

      const interaction = buildInteraction('hover-enter', target, e);
      interaction.stylesBefore = lastHoverStyles;
      interaction.context = getElementContext(target);
      interaction.eventHandlers = getEventHandlerHints(target);
      state.interactions.push(interaction);

      // Capture hover styles after CSS transition has time to apply
      setTimeout(() => {
        if (!state.isRecording || !lastHoverTarget) return;
        const stylesAfter = captureComputedStyles(target);
        const changes = diffStyles(lastHoverStyles, stylesAfter);
        if (changes.length > 0) {
          state.styleChanges.push({
            type: 'hover-transition',
            timestamp: Date.now(), elapsed_ms: elapsed(), estimated_frame: estimatedFrame(),
            selector: getCSSSelector(target), trigger: 'hover',
            changes, stylesBefore: lastHoverStyles, stylesAfter,
            transitionCSS: stylesAfter.transition || 'none'
          });
        }
      }, 200);
    };
    document.addEventListener('mouseover', hoverEnterHandler, true);
    state.eventListeners.push({ event: 'mouseover', handler: hoverEnterHandler, el: document, capture: true });

    const hoverLeaveHandler = (e) => {
      if (!state.isRecording || !lastHoverTarget) return;
      const target = e.target;
      if (target !== lastHoverTarget) return;

      const stylesAfter = captureComputedStyles(target);
      const changes = diffStyles(lastHoverStyles || {}, stylesAfter);

      if (changes.length > 0) {
        state.styleChanges.push({
          type: 'hover-leave-transition',
          timestamp: Date.now(), elapsed_ms: elapsed(), estimated_frame: estimatedFrame(),
          selector: getCSSSelector(target), trigger: 'hover-leave',
          changes
        });
      }

      state.interactions.push(buildInteraction('hover-leave', target, e));
      lastHoverTarget = null;
      lastHoverStyles = null;
    };
    document.addEventListener('mouseout', hoverLeaveHandler, true);
    state.eventListeners.push({ event: 'mouseout', handler: hoverLeaveHandler, el: document, capture: true });

    // --- SCROLL ---
    let lastScrollTime = 0;
    let lastScrollTimestamp = 0;
    const scrollHandler = () => {
      if (!state.isRecording) return;
      const now = Date.now();
      if (now - lastScrollTime < SCROLL_DEBOUNCE_MS) return;

      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const scrollPercent = Math.min(100, Math.round((window.scrollY / maxScroll) * 100));
      const scrollDelta = window.scrollY - state.scrollY;
      const timeDelta = lastScrollTimestamp > 0 ? (now - lastScrollTimestamp) / 1000 : 0.15;
      const velocity = timeDelta > 0 ? Math.round(Math.abs(scrollDelta) / timeDelta) : 0;
      const direction = scrollDelta > 0 ? 'down' : scrollDelta < 0 ? 'up' : 'idle';
      state.scrollY = window.scrollY;
      lastScrollTime = now;
      lastScrollTimestamp = now;

      state.interactions.push({
        type: 'scroll',
        timestamp: now, elapsed_ms: elapsed(), estimated_frame: estimatedFrame(),
        scroll: { x: window.scrollX, y: window.scrollY, percent: scrollPercent, delta: scrollDelta },
        viewport: { width: window.innerWidth, height: window.innerHeight },
        pageHeight: document.documentElement.scrollHeight
      });

      // Also push as BrowserEvent in the flat format the pipeline expects
      pushEvent({
        type: 'scroll',
        t: getTimestamp(),
        scroll_y: window.scrollY,
        scroll_velocity_px_s: velocity,
        direction,
        scroll_max_y: maxScroll,
        viewport_progress: scrollPercent
      });

      // Every 3rd scroll event, capture styles of visible animated elements
      if (state.interactions.filter(i => i.type === 'scroll').length % 3 === 0) {
        const snapshot = captureVisibleAnimatedStyles();
        if (snapshot.length > 0) {
          state.interactions[state.interactions.length - 1].visibleElementStyles = snapshot;
        }
      }
    };
    window.addEventListener('scroll', scrollHandler, { passive: true });
    state.eventListeners.push({ event: 'scroll', handler: scrollHandler, el: window, capture: false });

    // --- DOM MUTATION OBSERVER (with deduplication) ---
    const lastMutationBySelector = new Map(); // selector+attr -> timestamp (throttle per element)

    const mutationObserver = new MutationObserver((mutations) => {
      if (!state.isRecording) return;

      for (const mutation of mutations) {
        if (mutation.type === 'attributes') {
          const target = mutation.target;
          if (!target.tagName) continue;

          if (['class', 'style', 'data-aos', 'data-state', 'aria-hidden', 'aria-expanded'].includes(mutation.attributeName)) {
            const sel = getCSSSelector(target);
            const key = `${sel}:${mutation.attributeName}`;
            const now = Date.now();

            // Throttle: for 'style' mutations on the same element, only record every 500ms
            // (prevents 1000s of translate3d updates from parallax/smooth-scroll)
            if (mutation.attributeName === 'style') {
              const lastTime = lastMutationBySelector.get(key) || 0;
              if (now - lastTime < STYLE_MUTATION_THROTTLE_MS) continue;
            }
            lastMutationBySelector.set(key, now);

            // For class changes, only record if classes actually changed meaningfully
            if (mutation.attributeName === 'class') {
              const oldClasses = new Set((mutation.oldValue || '').split(/\s+/).filter(Boolean));
              const newClasses = new Set((target.getAttribute('class') || '').split(/\s+/).filter(Boolean));
              const added = [...newClasses].filter(c => !oldClasses.has(c));
              const removed = [...oldClasses].filter(c => !newClasses.has(c));
              if (added.length === 0 && removed.length === 0) continue;

              state.domMutations.push({
                type: 'class-change',
                timestamp: now, elapsed_ms: elapsed(), estimated_frame: estimatedFrame(),
                selector: sel, tag: target.tagName.toLowerCase(),
                added, removed
              });
              appendToChain(sel, state.domMutations[state.domMutations.length - 1]);
              continue;
            }

            state.domMutations.push({
              type: 'attribute-change',
              timestamp: now, elapsed_ms: elapsed(), estimated_frame: estimatedFrame(),
              selector: sel,
              attribute: mutation.attributeName,
              oldValue: (mutation.oldValue || '').slice(0, 200),
              newValue: (target.getAttribute(mutation.attributeName) || '').slice(0, 200),
              tag: target.tagName.toLowerCase()
            });
            appendToChain(sel, state.domMutations[state.domMutations.length - 1]);
          }
        }

        if (mutation.type === 'childList') {
          // Track significant DOM additions (new sections, modals, dropdowns)
          for (const node of mutation.addedNodes) {
            if (node.nodeType !== 1) continue; // element nodes only
            const tag = node.tagName?.toLowerCase();
            if (['script', 'style', 'link', 'meta', 'br', 'wbr'].includes(tag)) continue;

            state.domMutations.push({
              type: 'element-added',
              timestamp: Date.now(), elapsed_ms: elapsed(), estimated_frame: estimatedFrame(),
              selector: getCSSSelector(node),
              tag, classes: Array.from(node.classList || []).slice(0, 5),
              parentSelector: getCSSSelector(node.parentElement),
              innerHTML: (node.innerHTML || '').slice(0, 200)
            });
          }

          for (const node of mutation.removedNodes) {
            if (node.nodeType !== 1) continue;
            state.domMutations.push({
              type: 'element-removed',
              timestamp: Date.now(), elapsed_ms: elapsed(), estimated_frame: estimatedFrame(),
              tag: node.tagName?.toLowerCase(),
              classes: Array.from(node.classList || []).slice(0, 5)
            });
          }
        }
      }
    });

    mutationObserver.observe(document.body, {
      attributes: true,
      attributeOldValue: true,
      childList: true,
      subtree: true,
      attributeFilter: ['class', 'style', 'data-aos', 'data-state', 'aria-hidden', 'aria-expanded', 'data-active', 'data-visible', 'data-open']
    });
    state.observers.push(mutationObserver);

    // --- INTERSECTION OBSERVER (track elements entering viewport) ---
    const animatedElements = document.querySelectorAll(
      '[data-aos], .wow, [class*="animate"], [class*="fade"], [class*="slide"], [class*="reveal"], [class*="parallax"], [style*="opacity"], section, [class*="section"], [class*="hero"]'
    );

    if (animatedElements.length > 0) {
      const intersectionObserver = new IntersectionObserver((entries) => {
        if (!state.isRecording) return;
        for (const entry of entries) {
          state.visibilityEvents.push({
            type: entry.isIntersecting ? 'viewport-enter' : 'viewport-exit',
            timestamp: Date.now(), elapsed_ms: elapsed(), estimated_frame: estimatedFrame(),
            selector: getCSSSelector(entry.target),
            tag: entry.target.tagName.toLowerCase(),
            classes: Array.from(entry.target.classList || []).slice(0, 5),
            intersectionRatio: Math.round(entry.intersectionRatio * 100),
            bbox: normalizeRect(entry.boundingClientRect),
            computedStyles: entry.isIntersecting ? captureComputedStyles(entry.target) : null
          });
          if (entry.isIntersecting) {
            const sel = getCSSSelector(entry.target);
            startChain(sel, { type: 'viewport-enter', selector: sel, timestamp: Date.now(), estimated_frame: estimatedFrame() });
          }
        }
      }, { threshold: [0, 0.25, 0.5, 0.75, 1.0] });

      for (const el of animatedElements) {
        intersectionObserver.observe(el);
      }
      state.observers.push(intersectionObserver);
    }

    // --- PERIODIC STYLE SNAPSHOT (catch CSS animations in progress) ---
    const styleInterval = setInterval(() => {
      if (!state.isRecording) return;
      state.frameCounter++;

      // Every 500ms, snapshot styles of animated elements
      if (state.frameCounter % 5 !== 0) return; // every ~500ms

      const animatedEls = document.querySelectorAll(
        '[data-aos], [class*="animate"], [style*="transform"], [style*="opacity"], .wow'
      );

      for (const el of animatedEls) {
        const sel = getCSSSelector(el);
        const currentStyles = captureComputedStyles(el);
        const prevStyles = state.styleSnapshots.get(sel);

        if (prevStyles) {
          const changes = diffStyles(prevStyles, currentStyles);
          if (changes.length > 0) {
            state.styleChanges.push({
              type: 'animation-progress',
              timestamp: Date.now(), elapsed_ms: elapsed(), estimated_frame: estimatedFrame(),
              selector: sel, trigger: 'animation/transition',
              changes
            });
            appendToChain(sel, state.styleChanges[state.styleChanges.length - 1]);
          }
        }
        state.styleSnapshots.set(sel, currentStyles);
      }
    }, 100);
    state.eventListeners.push({ event: '_interval', handler: styleInterval, el: null, capture: false });
  }

  function stopTracking() {
    for (const item of state.eventListeners) {
      if (item.event === '_interval') {
        clearInterval(item.handler);
      } else {
        try { item.el.removeEventListener(item.event, item.handler, item.capture); } catch(e) {}
      }
    }
    state.eventListeners = [];
    for (const obs of state.observers) {
      try { obs.disconnect(); } catch(e) {}
    }
    state.observers = [];
    state.styleSnapshots.clear();
  }

  // === CURSOR TARGET TRACKING ===
  function startCursorTracking() {
    // Track mouse position
    const mouseMoveHandler = (e) => {
      state.cursorX = e.clientX;
      state.cursorY = e.clientY;
    };
    document.addEventListener('mousemove', mouseMoveHandler, { passive: true });
    state.eventListeners.push({ event: 'mousemove', handler: mouseMoveHandler, el: document, capture: false });

    // Sample element under cursor every 200ms
    state.cursorInterval = setInterval(() => {
      if (!state.isRecording) return;
      if (state.cursorTargets.length >= CURSOR_TARGET_CAP) {
        // Cap reached — only keep element-change entries, thin same-element entries
        if (state.lastCursorSelector && getCSSSelector(document.elementFromPoint(state.cursorX, state.cursorY)) === state.lastCursorSelector) {
          return; // Skip same-element when at cap
        }
      }

      const el = document.elementFromPoint(state.cursorX, state.cursorY);
      if (!el || !el.tagName) return;

      const selector = getCSSSelector(el);
      const now = Date.now();

      if (selector === state.lastCursorSelector) {
        // Same element — only log every 500ms for dwell tracking
        if (now - state.lastCursorLogTime < 500) return;

        state.cursorTargets.push({
          timestamp: now,
          elapsed_ms: elapsed(),
          estimated_frame: estimatedFrame(),
          cursor: { x: state.cursorX, y: state.cursorY },
          same: true,
          selector
        });
        state.lastCursorLogTime = now;
        return;
      }

      // Element changed — full capture
      state.lastCursorSelector = selector;
      state.lastCursorLogTime = now;

      let rect = { x: 0, y: 0, width: 0, height: 0 };
      try { rect = el.getBoundingClientRect(); } catch(e) {}

      let computedTransition = null;
      try {
        const cs = window.getComputedStyle(el);
        if (cs.transition !== 'all 0s ease 0s' && cs.transition !== 'none') {
          computedTransition = cs.transition;
        }
      } catch(e) {}

      const cursorEntry = {
        timestamp: now,
        elapsed_ms: elapsed(),
        estimated_frame: estimatedFrame(),
        cursor: { x: state.cursorX, y: state.cursorY },
        element: {
          selector,
          tag: el.tagName.toLowerCase(),
          classes: Array.from(el.classList || []).slice(0, 5),
          text: (el.textContent || '').slice(0, 60).trim() || null,
          bbox: normalizeRect(rect),
          has_transitions: !!computedTransition,
          computed_transition: computedTransition
        }
      };
      state.cursorTargets.push(cursorEntry);

      // Also push as BrowserEvent so pipeline TimelineAssembler can read it
      pushEvent({
        type: 'cursor',
        t: getTimestamp(),
        x: state.cursorX,
        y: state.cursorY,
        element_selector: selector,
        element_tag: el.tagName.toLowerCase(),
        element_dimensions: normalizeRect(rect)
      });
    }, CURSOR_SAMPLE_INTERVAL_MS);
    state.eventListeners.push({ event: '_interval', handler: state.cursorInterval, el: null, capture: false });
  }

  function stopCursorTracking() {
    if (state.cursorInterval) {
      clearInterval(state.cursorInterval);
      state.cursorInterval = null;
    }

    // Check for obstruction — same element for >80% of entries
    if (state.cursorTargets.length > 10) {
      const selectorCounts = {};
      for (const entry of state.cursorTargets) {
        const sel = entry.selector || entry.element?.selector;
        if (sel) selectorCounts[sel] = (selectorCounts[sel] || 0) + 1;
      }
      const maxCount = Math.max(...Object.values(selectorCounts));
      if (maxCount / state.cursorTargets.length > 0.8) {
        state.cursorTrackingObstructed = true;
        console.warn('[Web Curator] Cursor tracking likely obstructed by overlay element');
      }
    }
  }

  // === HELPERS ===

  // Normalize a bounding rect to percentage of viewport (0-100)
  // This lets a model know WHERE in the frame an element is
  function normalizeRect(rect) {
    const vw = window.innerWidth || 1;
    const vh = window.innerHeight || 1;
    return {
      x_pct: Math.round((rect.x / vw) * 100),
      y_pct: Math.round((rect.y / vh) * 100),
      w_pct: Math.round((rect.width / vw) * 100),
      h_pct: Math.round((rect.height / vh) * 100),
      // Also keep absolute values for reference
      x: Math.round(rect.x), y: Math.round(rect.y),
      width: Math.round(rect.width), height: Math.round(rect.height)
    };
  }

  function buildInteraction(type, target, event) {
    let rect = { x: 0, y: 0, width: 0, height: 0 };
    try { rect = target.getBoundingClientRect(); } catch(e) {}

    return {
      type,
      timestamp: Date.now(), elapsed_ms: elapsed(), estimated_frame: estimatedFrame(),
      target: {
        tag: target.tagName?.toLowerCase() || 'unknown',
        id: target.id || null,
        classes: Array.from(target.classList || []).slice(0, 10),
        text: (target.textContent || '').slice(0, 100).trim() || null,
        selector: getCSSSelector(target),
        bbox: normalizeRect(rect),
        href: target.href || target.closest('a')?.href || null
      },
      position: event.clientX !== undefined ? { x: event.clientX, y: event.clientY, pageX: event.pageX, pageY: event.pageY } : null,
      viewport: { scrollX: window.scrollX, scrollY: window.scrollY, width: window.innerWidth, height: window.innerHeight },
      pageHeight: document.documentElement.scrollHeight
    };
  }

  function captureComputedStyles(el) {
    const styles = {};
    try {
      const cs = window.getComputedStyle(el);
      for (const prop of TRACKED_STYLE_PROPS) {
        const val = cs[prop];
        if (val && val !== '' && val !== 'none' && val !== 'normal' && val !== 'auto' && val !== '0px' && val !== 'rgba(0, 0, 0, 0)') {
          styles[prop] = val;
        }
      }
      // Also get transition and animation properties
      styles.transition = cs.transition;
      styles.animation = cs.animationName !== 'none' ? `${cs.animationName} ${cs.animationDuration} ${cs.animationTimingFunction}` : null;
    } catch(e) {}
    return styles;
  }

  function diffStyles(before, after) {
    const changes = [];
    const allKeys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
    for (const key of allKeys) {
      if (key === 'transition' || key === 'animation') continue;
      const bVal = (before || {})[key];
      const aVal = (after || {})[key];
      if (bVal !== aVal) {
        changes.push({ property: key, from: bVal || 'unset', to: aVal || 'unset' });
      }
    }
    return changes;
  }

  function getElementContext(el) {
    // What section/area is this element in?
    const section = el.closest('section, [class*="section"], header, footer, nav, main, [class*="hero"], [class*="banner"]');
    const context = {
      sectionSelector: section ? getCSSSelector(section) : null,
      sectionClasses: section ? Array.from(section.classList || []).slice(0, 5) : [],
      sectionTag: section?.tagName?.toLowerCase() || null,
      isInViewport: isElementInViewport(el),
      distanceFromTop: Math.round(el.getBoundingClientRect().top + window.scrollY)
    };
    return context;
  }

  function getEventHandlerHints(el) {
    // Detect inline event handlers and data attributes that suggest interactivity
    const hints = [];
    const attrs = el.attributes;
    for (let i = 0; i < attrs.length; i++) {
      const name = attrs[i].name;
      if (name.startsWith('on') || name.startsWith('data-action') || name.startsWith('data-toggle') ||
          name.startsWith('data-target') || name.startsWith('data-bs-') || name === 'role' ||
          name === 'tabindex' || name === 'aria-controls' || name === 'aria-expanded') {
        hints.push({ attr: name, value: attrs[i].value.slice(0, 100) });
      }
    }
    // Check for cursor style
    try {
      const cs = window.getComputedStyle(el);
      if (cs.cursor === 'pointer') hints.push({ attr: '_cursor', value: 'pointer' });
      if (cs.transition !== 'all 0s ease 0s' && cs.transition !== 'none') {
        hints.push({ attr: '_transition', value: cs.transition });
      }
    } catch(e) {}
    return hints;
  }

  function isElementInViewport(el) {
    try {
      const rect = el.getBoundingClientRect();
      return rect.top < window.innerHeight && rect.bottom > 0;
    } catch(e) { return false; }
  }

  function startChain(selector, triggerEvent) {
    state.chainCounter++;
    const chainId = `chain-${state.chainCounter}`;
    state.activeChains.set(selector, { chainId, trigger: triggerEvent, events: [triggerEvent], startFrame: estimatedFrame(), startTime: Date.now() });
    return chainId;
  }

  function appendToChain(selector, event) {
    const chain = state.activeChains.get(selector);
    if (chain && (Date.now() - chain.startTime < 2000)) { // 2s window for chain
      event.chainId = chain.chainId;
      chain.events.push(event);
      return chain.chainId;
    }
    // Check parent selectors too
    for (const [sel, ch] of state.activeChains) {
      if (selector.includes(sel) || sel.includes(selector)) {
        if (Date.now() - ch.startTime < 2000) {
          event.chainId = ch.chainId;
          ch.events.push(event);
          return ch.chainId;
        }
      }
    }
    return null;
  }

  function getCompletedChains() {
    const chains = [];
    for (const [sel, chain] of state.activeChains) {
      if (chain.events.length < 2) continue;

      // Compress: deduplicate consecutive same-type events, keep first and last
      const compressed = [];
      let lastType = null;
      let runStart = null;
      let runCount = 0;

      for (const e of chain.events) {
        const type = e.type || e._type || 'unknown';
        if (type === lastType && type === 'attribute-change') {
          runCount++;
          // Keep updating the "last" in the run
          compressed[compressed.length - 1] = {
            type, timestamp: e.timestamp, frame: e.estimated_frame || estimatedFrame(),
            detail: e.attribute ? `${e.attribute} changed (${runCount}x)` : e.added ? `classes: +[${e.added?.join(',')}] -[${e.removed?.join(',')}]` : e.changes ? e.changes.map(c => `${c.property}: ${c.from} → ${c.to}`).join(', ') : null,
            count: runCount
          };
        } else {
          lastType = type;
          runCount = 1;
          compressed.push({
            type, timestamp: e.timestamp, frame: e.estimated_frame || estimatedFrame(),
            detail: e.attribute ? `${e.attribute}: ${(e.oldValue||'').slice(0,80)} → ${(e.newValue||'').slice(0,80)}` : e.added ? `classes: +[${e.added?.join(',')}] -[${e.removed?.join(',')}]` : e.changes ? e.changes.map(c => `${c.property}: ${c.from} → ${c.to}`).join(', ') : null
          });
        }
      }

      chains.push({
        chainId: chain.chainId,
        selector: sel,
        trigger: chain.trigger.type,
        startFrame: chain.startFrame,
        endFrame: estimatedFrame(),
        duration_ms: Date.now() - chain.startTime,
        step_count: chain.events.length,
        steps: compressed.slice(0, 20) // Cap at 20 steps for readability
      });
    }
    return chains;
  }

  function buildSectionTree() {
    const tree = [];
    const topLevel = document.querySelectorAll('body > header, body > nav, body > main, body > section, body > footer, body > div[class]');

    for (const el of topLevel) {
      const node = {
        tag: el.tagName.toLowerCase(),
        selector: getCSSSelector(el),
        classes: Array.from(el.classList || []).slice(0, 5),
        role: el.getAttribute('role') || null,
        rect: (() => { try { const r = el.getBoundingClientRect(); return { top: Math.round(r.top + window.scrollY), height: Math.round(r.height) }; } catch(e) { return null; } })(),
        children: []
      };

      // One level of children (sections within main, etc.)
      const subs = el.querySelectorAll(':scope > section, :scope > div[class], :scope > article, :scope > aside');
      for (const sub of subs) {
        node.children.push({
          tag: sub.tagName.toLowerCase(),
          selector: getCSSSelector(sub),
          classes: Array.from(sub.classList || []).slice(0, 5),
          rect: (() => { try { const r = sub.getBoundingClientRect(); return { top: Math.round(r.top + window.scrollY), height: Math.round(r.height) }; } catch(e) { return null; } })()
        });
      }
      tree.push(node);
    }
    return tree;
  }

  function captureVisibleAnimatedStyles() {
    const snapshot = [];

    const animated = document.querySelectorAll('[data-aos], [class*="animate"], [style*="transition"], [style*="transform"], .wow, [class*="fade"], [class*="slide"], [class*="reveal"]');
    for (const el of animated) {
      try {
        const rect = el.getBoundingClientRect();
        if (rect.bottom < 0 || rect.top > window.innerHeight) continue;
        const cs = window.getComputedStyle(el);
        snapshot.push({
          selector: getCSSSelector(el),
          bbox: normalizeRect(rect),
          styles: {
            opacity: cs.opacity, transform: cs.transform,
            visibility: cs.visibility, display: cs.display,
            backgroundColor: cs.backgroundColor, color: cs.color
          }
        });
      } catch(e) {}
    }
    return snapshot;
  }

  function getCSSSelector(el) {
    if (!el || !el.tagName) return 'unknown';
    if (el === document.documentElement) return 'html';
    if (el === document.body) return 'body';
    if (el.id) return '#' + el.id;

    const parts = [];
    let current = el;
    let depth = 0;

    while (current && current !== document.body && current.tagName && depth < 5) {
      let selector = current.tagName.toLowerCase();
      if (current.id) { parts.unshift('#' + current.id); break; }
      if (current.className && typeof current.className === 'string') {
        const meaningful = current.className.split(/\s+/)
          .filter(c => c && c.length < 40 && !/^[a-z]{1,3}-[a-f0-9]+$/i.test(c))
          .slice(0, 3);
        if (meaningful.length) selector += '.' + meaningful.join('.');
      }
      // Add nth-child for uniqueness
      const parent = current.parentElement;
      if (parent) {
        const siblings = Array.from(parent.children).filter(c => c.tagName === current.tagName);
        if (siblings.length > 1) {
          const index = siblings.indexOf(current) + 1;
          selector += `:nth-child(${index})`;
        }
      }
      parts.unshift(selector);
      current = current.parentElement;
      depth++;
    }

    return parts.join(' > ') || 'body';
  }

  // === MESSAGE HANDLING ===
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    try {
      if (msg.action === 'startCapture') {
        if (msg.apiPort) apiPort = msg.apiPort;
        state.isRecording = true;
        state.interactions = [];
        state.domMutations = [];
        state.styleChanges = [];
        state.visibilityEvents = [];
        state.recordingStartTime = Date.now();
        state.recordingStartEpochMs = msg.recording_start_epoch_ms || null;
        state.scrollY = window.scrollY;
        state.frameCounter = 0;
        state.styleSnapshots.clear();
        state.activeChains = new Map();
        state.chainCounter = 0;
        state.micStatus = 'inactive';
        state.cursorTargets = [];
        state.cursorTrackingObstructed = false;
        state.lastCursorSelector = null;
        state.lastCursorLogTime = 0;
        state.audioChunkIndex = 0;
        state.droppedAudioChunks = [];

        startTracking();
        startCursorTracking();
        startAnimationListeners();
        startPerformanceMonitoring();
        startFontAndResourceTracking();
        startInteractionStateTracking();
        // Audio capture is handled by the offscreen document (via popup/background), not here
        console.log('[Web Curator] Recording started — tracking interactions, DOM mutations, style changes, viewport events');
        sendResponse({ status: 'capturing' });
        return true;
      }

      if (msg.action === 'stopCapture') {
        state.isRecording = false;
        stopTracking();
        stopCursorTracking();
        stopPerformanceMonitoring();
        stopFontAndResourceTracking();
        stopInteractionStateTracking();

        // Build summary BEFORE clearing
        const summary = {
          totalClicks: state.interactions.filter(i => i.type === 'click').length,
          totalHovers: state.interactions.filter(i => i.type === 'hover-enter').length,
          totalScrollEvents: state.interactions.filter(i => i.type === 'scroll').length,
          totalHoverLeaves: state.interactions.filter(i => i.type === 'hover-leave').length,
          totalDOMMutations: state.domMutations.length,
          totalStyleChanges: state.styleChanges.length,
          totalVisibilityEvents: state.visibilityEvents.length,
          totalCausalChains: getCompletedChains().length,
          maxScrollPercent: Math.max(0, ...state.interactions.filter(i => i.type === 'scroll').map(i => i.scroll?.percent || 0)),
          durationMs: Date.now() - state.recordingStartTime
        };

        console.log('[Web Curator] Recording stopped —',
          state.interactions.length, 'interactions,',
          state.domMutations.length, 'DOM mutations,',
          state.styleChanges.length, 'style changes,',
          state.visibilityEvents.length, 'visibility events'
        );

        // Push interaction data directly to the app via HTTP.
        // This bypasses the fragile popup→background→content relay
        // which silently drops large payloads.
        const interactionPayload = {
          command: 'pushInteractionData',
          interactions: state.interactions,
          domMutations: state.domMutations,
          styleChanges: state.styleChanges,
          visibilityEvents: state.visibilityEvents,
          causalChains: getCompletedChains(),
          sectionTree: buildSectionTree(),
          cursorTargets: state.cursorTargets
        };

        // Fire-and-forget — the data is sent directly to the app
        fetch(`http://localhost:${apiPort}/api/command`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(interactionPayload),
        }).then(r => r.json()).then(result => {
          console.log('[Web Curator] Interaction data pushed directly:', result);
        }).catch(e => {
          console.warn('[Web Curator] Failed to push interaction data:', e);
        });

        // Also keep data for relay retrieval as fallback
        state._pendingStopData = {
          interactions: state.interactions,
          domMutations: state.domMutations,
          styleChanges: state.styleChanges,
          visibilityEvents: state.visibilityEvents,
          causalChains: interactionPayload.causalChains,
          sectionTree: interactionPayload.sectionTree,
          cursorTargets: state.cursorTargets
        };

        // Clear recording state
        state.interactions = [];
        state.domMutations = [];
        state.styleChanges = [];
        state.visibilityEvents = [];
        state.activeChains.clear();
        state.chainCounter = 0;

        sendResponse({ status: 'stopped', interactionSummary: summary });
        return true;
      }

      // Retrieve chunks of stop data (called by popup after stopCapture — fallback)
      if (msg.action === 'getStopData') {
        const chunk = msg.chunk;
        const page = msg.page || 0;
        if (chunk === 'cursorTargets') {
          const allTargets = state._pendingStopData?.cursorTargets || [];
          const pageSize = 1000;
          const start = page * pageSize;
          const data = allTargets.slice(start, start + pageSize);
          sendResponse({ data, hasMore: start + pageSize < allTargets.length, total: allTargets.length });
          return true;
        }
        const data = state._pendingStopData?.[chunk] || [];
        sendResponse({ data });
        return true;
      }

      if (msg.action === 'clearStopData') {
        state._pendingStopData = null;
        sendResponse({ status: 'cleared' });
        return true;
      }

      if (msg.action === 'getInteractionCount') {
        sendResponse({
          count: state.interactions.length + state.domMutations.length + state.styleChanges.length + state.visibilityEvents.length,
          interactions: state.interactions.length,
          mutations: state.domMutations.length,
          styleChanges: state.styleChanges.length,
          visibilityEvents: state.visibilityEvents.length,
          isRecording: state.isRecording,
          micStatus: state.micStatus,
          cursorTargetCount: state.cursorTargets.length,
          cursorTrackingObstructed: state.cursorTrackingObstructed
        });
        return true;
      }
    } catch (error) {
      console.error('[Web Curator] Error:', error);
      sendResponse({ error: error.message });
      return true;
    }
  });

  // Auto-start tracking if a recording is already in progress
  // This handles the case where the page is reloaded mid-recording
  (async function autoStart() {
    // Try to recover apiPort from storage
    try {
      const stored = await new Promise(r => chrome.storage.local.get('apiPort', r));
      if (stored.apiPort) apiPort = stored.apiPort;
    } catch (e) {}

    // Try both ports to discover which one the app is running on
    let data = null;
    for (const port of [apiPort, 8765, 8766]) {
      try {
        const response = await fetch(`http://127.0.0.1:${port}/api/command`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'get_status' })
        });
        data = await response.json();
        apiPort = port;
        break;
      } catch (e) { continue; }
    }
    try {
      if (data && data.isRecording && !state.isRecording) {
        console.log('[Web Curator] Recording already in progress — auto-starting tracking');
        state.isRecording = true;
        state.interactions = [];
        state.domMutations = [];
        state.styleChanges = [];
        state.visibilityEvents = [];
        state.recordingStartTime = Date.now();
        state.scrollY = window.scrollY;
        state.frameCounter = 0;
        state.styleSnapshots.clear();
        state.activeChains = new Map();
        state.chainCounter = 0;
        state.cursorTargets = [];
        state.cursorTrackingObstructed = false;
        state.lastCursorSelector = null;
        state.lastCursorLogTime = 0;
        startTracking();
        startCursorTracking();
        startAnimationListeners();
        startPerformanceMonitoring();
        startFontAndResourceTracking();
        startInteractionStateTracking();
      }
    } catch (e) {
      // App not running — that's fine
    }
  })();

  // === EVENT BATCHING VIA pushEvent() ===
  const eventBatch = [];
  let batchTimer = null;

  function pushEvent(event) {
    eventBatch.push(event);
    if (!batchTimer) {
      batchTimer = setTimeout(async () => {
        const batch = eventBatch.splice(0);
        batchTimer = null;
        if (batch.length > 0) {
          try {
            await fetch(`http://localhost:${apiPort}/api/command`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ command: 'pushEvents', events: batch }),
            });
          } catch (e) { /* events lost — acceptable */ }
        }
      }, EVENT_BATCH_INTERVAL_MS);
    }
  }

  // === ANIMATION EVENT LISTENERS ===

  /**
   * Extract animation metadata from an element's computed styles.
   * Returns trigger, duration, easing, properties, and stagger info.
   */
  function extractAnimationMetadata(el) {
    const meta = {};
    try {
      const cs = window.getComputedStyle(el);

      // Duration and easing from animation or transition
      const animDuration = cs.animationDuration;
      const animEasing = cs.animationTimingFunction;
      const transDuration = cs.transitionDuration;
      const transEasing = cs.transitionTimingFunction;

      if (animDuration && animDuration !== '0s') {
        meta.duration_ms = parseFloat(animDuration) * 1000;
        meta.easing = animEasing || 'ease';
        meta.fill_mode = cs.animationFillMode || 'none';
      } else if (transDuration && transDuration !== '0s') {
        meta.duration_ms = parseFloat(transDuration) * 1000;
        meta.easing = transEasing || 'ease';
      }

      // Animated properties from transition-property
      const transProps = cs.transitionProperty;
      if (transProps && transProps !== 'all' && transProps !== 'none') {
        meta.properties = transProps.split(',').map(p => p.trim());
      }

      // Detect animation delay (potential stagger indicator)
      const animDelay = cs.animationDelay;
      if (animDelay && animDelay !== '0s') {
        meta.stagger_ms = parseFloat(animDelay) * 1000;
      }
    } catch (e) { /* computed style access failed */ }
    return meta;
  }

  /**
   * Infer what triggered an animation based on recent interaction state.
   */
  function inferAnimationTrigger() {
    const now = Date.now();
    const recentInteractions = state.interactions.slice(-5);
    for (let i = recentInteractions.length - 1; i >= 0; i--) {
      const inter = recentInteractions[i];
      if (now - inter.timestamp < 500) {
        if (inter.type === 'click') return 'click';
        if (inter.type === 'hover-enter') return 'hover';
        if (inter.type === 'scroll') return 'scroll';
      }
    }
    return 'auto'; // page load or intersection-triggered
  }

  function startAnimationListeners() {
    const animationStartHandler = (e) => {
      if (!state.isRecording) return;
      const meta = extractAnimationMetadata(e.target);
      pushEvent({
        type: 'animation_start',
        t: getTimestamp(),
        animationName: e.animationName,
        selector: getCSSSelector(e.target),
        tag: e.target.tagName?.toLowerCase(),
        elapsedTime: e.elapsedTime,
        trigger: inferAnimationTrigger(),
        elements: 1,
        properties: meta.properties || [e.animationName],
        duration_ms: meta.duration_ms,
        easing: meta.easing,
        stagger_ms: meta.stagger_ms,
        fill_mode: meta.fill_mode,
      });
    };
    document.addEventListener('animationstart', animationStartHandler, { capture: true });
    state.eventListeners.push({ event: 'animationstart', handler: animationStartHandler, el: document, capture: true });

    const animationEndHandler = (e) => {
      if (!state.isRecording) return;
      const meta = extractAnimationMetadata(e.target);
      pushEvent({
        type: 'animation_end',
        t: getTimestamp(),
        animationName: e.animationName,
        selector: getCSSSelector(e.target),
        tag: e.target.tagName?.toLowerCase(),
        elapsedTime: e.elapsedTime,
        total_sequence_ms: meta.duration_ms,
      });
    };
    document.addEventListener('animationend', animationEndHandler, { capture: true });
    state.eventListeners.push({ event: 'animationend', handler: animationEndHandler, el: document, capture: true });

    const transitionStartHandler = (e) => {
      if (!state.isRecording) return;
      const meta = extractAnimationMetadata(e.target);
      pushEvent({
        type: 'animation_start',
        t: getTimestamp(),
        trigger: inferAnimationTrigger(),
        elements: 1,
        properties: [e.propertyName],
        duration_ms: meta.duration_ms,
        easing: meta.easing,
        selector: getCSSSelector(e.target),
        tag: e.target.tagName?.toLowerCase(),
        elapsedTime: e.elapsedTime,
      });
    };
    document.addEventListener('transitionstart', transitionStartHandler, { capture: true });
    state.eventListeners.push({ event: 'transitionstart', handler: transitionStartHandler, el: document, capture: true });

    const transitionEndHandler = (e) => {
      if (!state.isRecording) return;
      const meta = extractAnimationMetadata(e.target);
      pushEvent({
        type: 'animation_end',
        t: getTimestamp(),
        properties: [e.propertyName],
        total_sequence_ms: meta.duration_ms,
        selector: getCSSSelector(e.target),
        tag: e.target.tagName?.toLowerCase(),
        elapsedTime: e.elapsedTime,
      });
    };
    document.addEventListener('transitionend', transitionEndHandler, { capture: true });
    state.eventListeners.push({ event: 'transitionend', handler: transitionEndHandler, el: document, capture: true });
  }

  // === PERFORMANCE MONITORING ===
  let fpsRafId = null;
  let longTaskObserver = null;

  function startPerformanceMonitoring() {
    // FPS tracking via requestAnimationFrame loop
    let frameCount = 0;
    let lastFpsTime = performance.now();
    let lastLongTaskMs = 0; // track latest long task for merged reporting
    let expectedFrames = 0;

    function fpsLoop(now) {
      if (!state.isRecording) { fpsRafId = null; return; }
      frameCount++;
      if (now - lastFpsTime >= 1000) {
        const elapsedS = (now - lastFpsTime) / 1000;
        const fps = Math.round(frameCount / elapsedS);
        // Estimate dropped frames: at 60fps target, we expect ~60 frames/s
        expectedFrames = Math.round(60 * elapsedS);
        const droppedFrames = Math.max(0, expectedFrames - frameCount);
        pushEvent({
          t: getTimestamp(),
          type: 'performance_marker',
          fps,
          dropped_frames: droppedFrames,
          long_task_ms: lastLongTaskMs
        });
        frameCount = 0;
        lastFpsTime = now;
        lastLongTaskMs = 0; // reset after reporting
      }
      fpsRafId = requestAnimationFrame(fpsLoop);
    }
    fpsRafId = requestAnimationFrame(fpsLoop);

    // Long task observer — accumulate into lastLongTaskMs for merged reporting
    try {
      longTaskObserver = new PerformanceObserver((list) => {
        if (!state.isRecording) return;
        for (const entry of list.getEntries()) {
          // Keep the longest task in this reporting window
          lastLongTaskMs = Math.max(lastLongTaskMs, Math.round(entry.duration));
        }
      });
      longTaskObserver.observe({ entryTypes: ['longtask'] });
    } catch (e) {
      // PerformanceObserver for longtask not supported in all browsers
    }
  }

  function stopPerformanceMonitoring() {
    if (fpsRafId) {
      cancelAnimationFrame(fpsRafId);
      fpsRafId = null;
    }
    if (longTaskObserver) {
      longTaskObserver.disconnect();
      longTaskObserver = null;
    }
  }

  // === FONT LOADING, RESOURCE LOADING, DEVTOOLS DETECTION ===
  let resourceObserver = null;
  let devToolsInterval = null;

  function startFontAndResourceTracking() {
    // Font loading
    document.fonts.ready.then(() => {
      if (!state.isRecording) return;
      pushEvent({
        type: 'fonts_loaded',
        t: getTimestamp(),
        fontCount: document.fonts.size
      });
    });

    // Resource loading via PerformanceObserver
    try {
      resourceObserver = new PerformanceObserver((list) => {
        if (!state.isRecording) return;
        for (const entry of list.getEntries()) {
          pushEvent({
            t: getTimestamp(),
            type: 'resource_load',
            resource_type: entry.initiatorType,
            trigger: 'browser',
            size_kb: Math.round(entry.transferSize / 1024),
            format: entry.name.split('.').pop()?.split('?')[0] || 'unknown',
            load_time_ms: Math.round(entry.duration)
          });
        }
      });
      resourceObserver.observe({ entryTypes: ['resource'] });
    } catch (e) {
      // PerformanceObserver for resource not supported
    }

    // DevTools detection via outerWidth - innerWidth heuristic
    let devToolsOpen = false;
    devToolsInterval = setInterval(() => {
      if (!state.isRecording) return;
      const threshold = 160;
      const widthDiff = window.outerWidth - window.innerWidth;
      const heightDiff = window.outerHeight - window.innerHeight;
      const isOpen = widthDiff > threshold || heightDiff > threshold;
      if (isOpen !== devToolsOpen) {
        devToolsOpen = isOpen;
        pushEvent({
          t: getTimestamp(),
          type: devToolsOpen ? 'devtools_opened' : 'devtools_closed'
        });
      }
    }, 1000);
    state.eventListeners.push({ event: '_interval', handler: devToolsInterval, el: null, capture: false });
  }

  function stopFontAndResourceTracking() {
    if (resourceObserver) {
      resourceObserver.disconnect();
      resourceObserver = null;
    }
    if (devToolsInterval) {
      clearInterval(devToolsInterval);
      devToolsInterval = null;
    }
  }

  // === MAIN-WORLD EVENT RELAY ===
  window.addEventListener('message', (event) => {
    if (event.data?.type === 'webcurator-main-world-event' && state.isRecording) {
      pushEvent(event.data.event);
    }
  });

  // === INTERACTION STATE TRACKING ===
  const interactionStates = {
    pageLoaded: false,
    idleObserved: false,
    firstScroll: false,
    deepScroll: false,
    buttonHover: false,
    cardLinkHover: false,
    clickCaptured: false,
    pageTransition: false,
    bottomReached: false,
    returnToTop: false,
    idleWait: false,
  };

  let lastActivityTime = Date.now();
  let lastUrl = window.location.href;
  let urlPollInterval = null;
  let interactionStateInterval = null;
  let lastScrollYForReturn = 0; // tracks scroll position for returnToTop detection

  function resetIdleTimer() {
    lastActivityTime = Date.now();
  }

  function sendInteractionStates() {
    try {
      chrome.runtime.sendMessage({
        target: 'popup',
        type: 'interaction-states',
        states: { ...interactionStates }
      });
    } catch (e) { /* popup may not be open */ }
  }

  function updateInteractionState(key, value) {
    if (interactionStates[key] !== value) {
      interactionStates[key] = value;
      sendInteractionStates();
    }
  }

  function startInteractionStateTracking() {
    // pageLoaded — set immediately on page load
    updateInteractionState('pageLoaded', true);
    pushEvent({ type: 'page_load', t: getTimestamp(), url: window.location.href });

    // Listen for activity to reset idle timer
    const activityHandler = () => { resetIdleTimer(); };
    document.addEventListener('mousemove', activityHandler, { passive: true });
    document.addEventListener('keydown', activityHandler, { passive: true });
    document.addEventListener('click', activityHandler, { passive: true });
    document.addEventListener('scroll', activityHandler, { passive: true });
    state.eventListeners.push({ event: 'mousemove', handler: activityHandler, el: document, capture: false });
    state.eventListeners.push({ event: 'keydown', handler: activityHandler, el: document, capture: false });

    // clickCaptured — any click
    const clickStateHandler = () => {
      if (!state.isRecording) return;
      updateInteractionState('clickCaptured', true);
    };
    document.addEventListener('click', clickStateHandler, { capture: true, passive: true });
    state.eventListeners.push({ event: 'click', handler: clickStateHandler, el: document, capture: true });

    // buttonHover — hover on button element
    // cardLinkHover — hover on a/article element
    const hoverStateHandler = (e) => {
      if (!state.isRecording) return;
      const tag = e.target?.tagName?.toLowerCase();
      if (!tag) return;
      if (tag === 'button' || e.target.closest('button')) {
        updateInteractionState('buttonHover', true);
      }
      if (tag === 'a' || tag === 'article' || e.target.closest('a') || e.target.closest('article')) {
        updateInteractionState('cardLinkHover', true);
      }
    };
    document.addEventListener('mouseover', hoverStateHandler, { capture: true, passive: true });
    state.eventListeners.push({ event: 'mouseover', handler: hoverStateHandler, el: document, capture: true });

    // Scroll-based states: firstScroll, deepScroll, bottomReached, returnToTop
    lastScrollYForReturn = window.scrollY;
    const scrollStateHandler = () => {
      if (!state.isRecording) return;
      const scrollY = window.scrollY;
      const pageHeight = document.documentElement.scrollHeight;
      const viewportHeight = window.innerHeight;
      const maxScroll = Math.max(1, pageHeight - viewportHeight);
      const scrollPct = scrollY / maxScroll;

      // firstScroll — any scroll event
      updateInteractionState('firstScroll', true);

      // deepScroll — past 50% of page height
      if (scrollPct >= 0.5) {
        updateInteractionState('deepScroll', true);
      }

      // bottomReached — scroll position > 90% of page
      if (scrollPct >= 0.9) {
        updateInteractionState('bottomReached', true);
      }

      // returnToTop — scroll position decreases by >50% of page height
      if (lastScrollYForReturn - scrollY > maxScroll * 0.5) {
        updateInteractionState('returnToTop', true);
      }
      lastScrollYForReturn = scrollY;
    };
    window.addEventListener('scroll', scrollStateHandler, { passive: true });
    state.eventListeners.push({ event: 'scroll', handler: scrollStateHandler, el: window, capture: false });

    // pageTransition — URL change or popstate
    lastUrl = window.location.href;
    urlPollInterval = setInterval(() => {
      if (!state.isRecording) return;
      const currentUrl = window.location.href;
      if (currentUrl !== lastUrl) {
        lastUrl = currentUrl;
        updateInteractionState('pageTransition', true);
        pushEvent({ type: 'page_transition', t: getTimestamp(), url: currentUrl });
      }
    }, 1000);
    state.eventListeners.push({ event: '_interval', handler: urlPollInterval, el: null, capture: false });

    const popstateHandler = () => {
      if (!state.isRecording) return;
      updateInteractionState('pageTransition', true);
      pushEvent({ type: 'page_transition', t: getTimestamp(), url: window.location.href });
      lastUrl = window.location.href;
    };
    window.addEventListener('popstate', popstateHandler);
    state.eventListeners.push({ event: 'popstate', handler: popstateHandler, el: window, capture: false });

    // Idle detection:
    //   idleObserved — 5+ seconds idle above the fold (scrollY < 100)
    //   idleWait     — 5+ seconds idle mid-page (scrollY > 100)
    interactionStateInterval = setInterval(() => {
      if (!state.isRecording) return;
      if (Date.now() - lastActivityTime >= 5000) {
        if (window.scrollY < 100) {
          updateInteractionState('idleObserved', true);
        } else {
          updateInteractionState('idleWait', true);
        }
      }
    }, 1000);
    state.eventListeners.push({ event: '_interval', handler: interactionStateInterval, el: null, capture: false });
  }

  function stopInteractionStateTracking() {
    if (urlPollInterval) {
      clearInterval(urlPollInterval);
      urlPollInterval = null;
    }
    if (interactionStateInterval) {
      clearInterval(interactionStateInterval);
      interactionStateInterval = null;
    }
    // Reset states
    for (const key in interactionStates) {
      interactionStates[key] = false;
    }
  }

  console.log('[Web Curator] Content script loaded on', window.location.href);
})();
