// Lightweight GTM / GA4 event tracking helper.
// Pushes structured events to window.dataLayer for GTM-K5QRPQBD triggers.

const SESSION_START = performance.now();
let firstInteractionSent = false;
let totalActions = 0;

export function getDeviceType() {
  return window.innerWidth <= 680 ? 'mobile' : 'desktop';
}

export function track(eventName, params = {}) {
  try {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({
      event: eventName,
      ...params,
    });
  } catch {
    // Ignore if blocked by privacy extensions
  }
}

export function trackFirstInteraction(kind) {
  totalActions += 1;
  if (firstInteractionSent) return;
  firstInteractionSent = true;
  track('first_interaction', {
    interaction_type: kind,
    ms_since_load: Math.round(performance.now() - SESSION_START),
    device_type: getDeviceType(),
  });
}

export function bindGlobalSessionTracking(getSnapshot) {
  let summarySent = false;
  const sendSummary = () => {
    if (summarySent) return;
    summarySent = true;
    const snap = getSnapshot();
    track('session_summary', {
      duration_sec: Math.round((performance.now() - SESSION_START) / 1000),
      actions_count: totalActions,
      final_blocks: snap.blocks,
      final_lighthouses: snap.lighthouses,
      final_gardens: snap.gardens,
      final_tod: snap.tod,
      device_type: getDeviceType(),
    });
  };

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') sendSummary();
  });
  window.addEventListener('pagehide', sendSummary);

  window.addEventListener('error', (e) => {
    track('runtime_error', {
      message: String(e.message || 'unknown').slice(0, 120),
      source: String(e.filename || '').slice(0, 120),
    });
  });

  window.addEventListener('unhandledrejection', (e) => {
    track('runtime_error', {
      message: String(e.reason?.message || e.reason || 'unhandled_rejection').slice(0, 120),
      source: 'promise',
    });
  });
}
