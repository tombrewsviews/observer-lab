// extension/main-world.js
// Injected into MAIN world to intercept page-level APIs

(function () {
  'use strict'

  const events = []

  function getTimestamp() {
    return (Date.now() - (window.__webcurator_recording_start || Date.now())) / 1000
  }

  function postEvent(event) {
    window.postMessage({ type: 'webcurator-main-world-event', event }, '*')
  }

  // ─── IntersectionObserver Interception ───

  const OriginalIntersectionObserver = window.IntersectionObserver
  let observerCounter = 0

  window.IntersectionObserver = function (callback, options) {
    const observerId = `obs_${++observerCounter}`
    const wrappedCallback = (entries, observer) => {
      const entering = entries.filter((e) => e.isIntersecting)
      if (entering.length > 0) {
        // Capture selectors for all entering targets, not just the first
        const selectors = entering.map((e) => {
          const el = e.target
          if (el?.className && typeof el.className === 'string') {
            return `.${el.className.split(' ')[0]}`
          }
          return el?.tagName?.toLowerCase() || 'unknown'
        })
        postEvent({
          t: getTimestamp(),
          type: 'intersection_fire',
          observer_id: observerId,
          targets_entering: entering.length,
          target_selector: selectors[0],
          target_selectors: selectors,
          root_margin: options?.rootMargin || '0px',
          threshold: Array.isArray(options?.threshold)
            ? options.threshold[0]
            : options?.threshold || 0,
        })
      }
      callback(entries, observer)
    }
    return new OriginalIntersectionObserver(wrappedCallback, options)
  }
  window.IntersectionObserver.prototype = OriginalIntersectionObserver.prototype

  // ─── Console Capture ───

  const originalWarn = console.warn
  const originalError = console.error

  console.warn = function (...args) {
    try {
      postEvent({
        t: getTimestamp(),
        type: 'console_event',
        level: 'warn',
        message: args.map(String).join(' ').slice(0, 500),
      })
    } catch (e) { /* ignore postEvent failures */ }
    originalWarn.apply(console, args)
  }

  console.error = function (...args) {
    try {
      postEvent({
        t: getTimestamp(),
        type: 'console_event',
        level: 'error',
        message: args.map(String).join(' ').slice(0, 500),
      })
    } catch (e) { /* ignore postEvent failures */ }
    originalError.apply(console, args)
  }

  // ─── Custom Event Listener ───

  window.addEventListener('customevent', (e) => {
    postEvent({
      t: getTimestamp(),
      type: 'console_event',
      level: 'custom',
      message: e.detail ? JSON.stringify(e.detail).slice(0, 500) : '',
    })
  })
})()
