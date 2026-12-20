'use strict';

const $ = id => document.getElementById(id);
const video = $('video');
const canvas = $('overlay');
const ctx = canvas.getContext('2d');
const toggle = $('toggle');
const status = $('status');
const warning = $('warning');
const voice = $('voice');
const vibration = $('vibration');
const view = document.querySelector('.view');
const CONFIG = { confidence: 0.55, minArea: 0.06, largeArea: 0.18, cooldown: 5000, newTargetCooldown: 1500, interval: 250 };
const SENSITIVITY = {
  low: { confidence: 0.70, minArea: 0.10, description: 'Requires higher confidence and a larger image area. Fewer warnings; more objects may be missed.' },
  balanced: { confidence: 0.55, minArea: 0.06, description: 'Balanced confidence and image size thresholds. Changes apply during detection.' },
  high: { confidence: 0.45, minArea: 0.035, description: 'Includes lower-confidence and smaller image areas. More warnings, including possible false detections.' }
};

let modelPromise;
let stream;
let active = false;
let generation = 0;
let timer;
let lastAlertAt = null;
const alertHistory = new Map();
let busy = false;
const speechSupported = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
const vibrationSupported = typeof navigator.vibrate === 'function';
const modelDiagnostics = { stage: 'Not started', startedAt: null, duration: null, error: '' };

const SESSION = {
  idle: { title: 'Ready when you are.', description: 'Start with a chair or a person in view. Your browser will ask for camera access.', camera: 'Camera off', button: 'Start detection' },
  requesting: { title: 'Allow camera access.', description: 'Choose Allow in your browser’s camera prompt. You can cancel at any time.', camera: 'Awaiting permission', button: 'Cancel startup' },
  loading: { title: 'Preparing detection.', description: 'Your camera is on. The model is loading; detection is not ready yet.', camera: 'Camera on · Loading', button: 'Cancel startup' },
  active: { title: 'Detection is running.', description: 'Stay stationary. Show an object in one of the three camera zones.', camera: 'Camera on · Detecting', button: 'Stop detection' },
  error: { title: 'Let’s try that again.', description: 'The camera is off. Follow the message below, then retry when you’re ready.', camera: 'Camera off', button: 'Retry detection' }
};

function setSessionState(state) {
  const session = SESSION[state];
  document.body.dataset.detection = state;
  toggle.setAttribute('aria-pressed', String(state === 'requesting' || state === 'loading' || state === 'active'));
  $('toggle-label').textContent = session.button;
  $('controls-title').textContent = session.title;
  $('session-description').textContent = session.description;
  $('camera-state').textContent = session.camera;
  $('preview-title').textContent = state === 'requesting' ? 'Waiting for camera access' : state === 'error' ? 'Your camera is off' : 'A space for a new perspective';
  $('preview-description').textContent = state === 'requesting' ? 'Check your browser’s permission prompt.' : state === 'error' ? 'Check the session message, then try again.' : 'Your camera preview will appear here.';
}

function setFeedback(message, kind = 'inactive') {
  warning.textContent = message;
  $('feedback').dataset.kind = kind;
}

function updateModelDiagnostics(state) {
  const missing = [!window.tf && 'TensorFlow.js', !window.cocoSsd && 'COCO-SSD'].filter(Boolean);
  $('diagnostic-libraries').textContent = missing.length ? `Missing: ${missing.join(', ')}` : 'TensorFlow.js and COCO-SSD available';
  $('diagnostic-stage').textContent = modelDiagnostics.stage;
  $('diagnostic-backend').textContent = window.tf?.getBackend?.() || 'Not initialised';
  $('diagnostic-duration').textContent = modelDiagnostics.duration === null ? (modelDiagnostics.startedAt === null ? 'Not started' : 'In progress') : `${(modelDiagnostics.duration / 1000).toFixed(1)} s`;
  $('model-state').textContent = state;
  $('diagnostic-message').textContent = modelDiagnostics.error || (state === 'Ready'
    ? 'Model ready. It will be reused until this page is reloaded.'
    : 'Libraries, runtime initialisation, and model download are checked separately.');
}

function cancelVibration() {
  if (vibrationSupported) {
    try { navigator.vibrate(0); } catch { /* Some browsers expose the API but block its use. */ }
  }
}

function vibrateWarning(large) {
  if (!vibrationSupported || !vibration.checked) return;
  try {
    if (navigator.vibrate(large ? [160, 80, 160] : [100]) !== false) return;
  } catch { /* Keep visual and spoken feedback available if the device rejects vibration. */ }
  vibration.checked = false;
  $('vibration-description').textContent = 'Device declined vibration. Visual feedback stays on.';
}

function speak(message) {
  if (!speechSupported || !voice.checked) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(message);
    utterance.lang = 'en-US';
    utterance.rate = 1;
    utterance.onerror = event => {
      if (event.error === 'canceled' || event.error === 'interrupted') return;
      voice.checked = false;
      $('voice-description').textContent = 'Voice unavailable. Visual feedback is still on.';
    };
    window.speechSynthesis.speak(utterance);
  } catch {
    voice.checked = false;
    $('voice-description').textContent = 'Voice unavailable. Visual feedback is still on.';
  }
}

function stop(message = 'Detection stopped. Camera off.', announce = false, failed = false) {
  active = false;
  generation++;
  clearTimeout(timer);
  cancelVibration();
  lastAlertAt = null;
  alertHistory.clear();
  stream?.getTracks().forEach(track => track.stop());
  stream = null;
  video.pause();
  video.srcObject = null;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  view.style.aspectRatio = '4 / 3';
  setSessionState(failed ? 'error' : 'idle');
  status.textContent = message;
  setFeedback(failed ? 'Detection unavailable.' : 'No session in progress.', failed ? 'error' : 'inactive');
  if (speechSupported) window.speechSynthesis.cancel();
  if (announce) speak(message);
}

function loadModel() {
  if (!modelPromise) {
    modelDiagnostics.startedAt = Date.now();
    modelDiagnostics.duration = null;
    modelDiagnostics.error = '';
    modelDiagnostics.stage = 'Checking libraries';
    updateModelDiagnostics('Loading');
    modelPromise = (async () => {
      if (!window.tf || !window.cocoSsd) throw Error('Required scripts did not load. Check your connection or content blocker, then reload the page.');
      modelDiagnostics.stage = 'Initialising TensorFlow runtime';
      updateModelDiagnostics('Loading');
      await window.tf.ready();
      modelDiagnostics.stage = 'Downloading and preparing COCO-SSD';
      updateModelDiagnostics('Loading');
      const model = await window.cocoSsd.load({ base: 'lite_mobilenet_v2' });
      modelDiagnostics.duration = Date.now() - modelDiagnostics.startedAt;
      modelDiagnostics.stage = 'Model ready';
      updateModelDiagnostics('Ready');
      return model;
    })().catch(error => {
      modelDiagnostics.duration = Date.now() - modelDiagnostics.startedAt;
      modelDiagnostics.error = `${modelDiagnostics.stage} failed: ${String(error.message || error).slice(0, 300)}`;
      updateModelDiagnostics('Failed');
      modelPromise = null;
      throw error;
    });
  }
  return modelPromise;
}

function syncPreviewSize() {
  if (active && video.videoWidth && video.videoHeight) {
    view.style.aspectRatio = `${video.videoWidth} / ${video.videoHeight}`;
  }
}

async function start() {
  if (active) return;
  active = true;
  const token = ++generation;
  setSessionState('requesting');
  status.textContent = 'Requesting camera permission…';
  setFeedback('Waiting for camera access.');
  lastAlertAt = null;
  alertHistory.clear();
  speak('Starting experimental detection. Do not rely on it for navigation.');
  let phase = 'camera';
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw Error('Camera requires HTTPS or localhost.');
    const camera = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 640 }, height: { ideal: 480 } }
    });
    if (token !== generation) {
      camera.getTracks().forEach(track => track.stop());
      return;
    }
    stream = camera;
    camera.getVideoTracks().forEach(track => track.addEventListener('ended', () => {
      if (token === generation) stop('Camera disconnected. Reconnect it and retry.', true, true);
    }));
    video.srcObject = camera;
    await video.play();
    if (token !== generation) return;
    syncPreviewSize();
    phase = 'model';
    setSessionState('loading');
    status.textContent = 'Loading the detection model. This may take a moment…';
    setFeedback('Model loading. Detection is not ready.');
    const model = await loadModel();
    if (token !== generation) return;
    setSessionState('active');
    status.textContent = 'Detection active. Stay stationary while testing.';
    setFeedback('Checking the camera view…', 'scanning');
    loop(model, token);
  } catch (error) {
    if (token !== generation) return;
    const message = phase === 'model'
      ? 'Model could not load. Check your internet connection and open Model loading diagnostics for details. Retry, or reload if required scripts are missing.'
      : error.name === 'NotAllowedError'
        ? 'Camera access was denied. Allow camera access in your browser’s site settings, then retry.'
        : error.name === 'NotFoundError'
          ? 'No camera found. Connect a camera and retry.'
          : error.name === 'NotReadableError'
            ? 'Camera is unavailable. Close other apps using it, then retry.'
            : `Camera unavailable: ${error.message}`;
    stop(message, true, true);
  }
}

function analyse(predictions, width, height) {
  return predictions.filter(prediction => prediction.score >= CONFIG.confidence).map(prediction => {
    const [x, y, boxWidth, boxHeight] = prediction.bbox;
    const left = Math.max(0, x), right = Math.min(width, x + boxWidth);
    const top = Math.max(0, y), bottom = Math.min(height, y + boxHeight);
    const area = Math.max(0, right - left) * Math.max(0, bottom - top) / (width * height);
    const centre = right > width / 3 && left < 2 * width / 3;
    const zone = centre ? 'centre' : (x + boxWidth / 2 < width / 3 ? 'left' : 'right');
    return { ...prediction, area, zone, priority: area + (centre ? 1 : 0) };
  });
}

function render(items, width, height) {
  canvas.width = width;
  canvas.height = height;
  ctx.lineWidth = 3;
  ctx.font = 'bold 16px sans-serif';
  for (const item of items) {
    const [x, y, boxWidth, boxHeight] = item.bbox;
    ctx.strokeStyle = item.area >= CONFIG.minArea ? '#ffcb75' : '#ccf58a';
    ctx.strokeRect(x, y, boxWidth, boxHeight);
    const label = `${item.class} ${Math.round(item.score * 100)}%`;
    const textY = Math.max(20, y);
    ctx.fillStyle = '#101714';
    ctx.fillRect(x, textY - 20, ctx.measureText(label).width + 8, 22);
    ctx.fillStyle = '#fff';
    ctx.fillText(label, x + 4, textY - 4);
  }
}

function assess(items) {
  const target = items.filter(item => item.area >= CONFIG.minArea).sort((a, b) => b.priority - a.priority)[0];
  if (!target) {
    setFeedback('No qualifying object detected. Path safety unknown.', 'scanning');
    return;
  }
  const where = target.zone === 'centre' ? 'ahead' : `on your ${target.zone}`;
  const message = `Caution. ${target.class} detected ${where}.`;
  setFeedback(message + (target.area >= CONFIG.largeArea ? ' Large image footprint.' : ''), 'caution');
  const now = Date.now();
  // Class + zone is a warning category, not a tracked physical object identity.
  const key = `${target.class}:${target.zone}`;
  const previous = alertHistory.get(key);
  const large = target.area >= CONFIG.largeArea;
  const targetDue = !previous || now - previous.at >= CONFIG.cooldown || (large && !previous.large);
  const gapPassed = lastAlertAt === null || now - lastAlertAt >= CONFIG.newTargetCooldown;
  if (targetDue && gapPassed) {
    lastAlertAt = now;
    alertHistory.set(key, { at: now, large });
    speak(message);
    vibrateWarning(large);
  }
}

async function loop(model, token) {
  if (token !== generation || !active) return;
  if (busy || video.readyState < 2 || !video.videoWidth) {
    timer = setTimeout(() => loop(model, token), CONFIG.interval);
    return;
  }
  busy = true;
  try {
    const width = video.videoWidth, height = video.videoHeight;
    const predictions = await model.detect(video, 20, CONFIG.confidence);
    if (token !== generation) return;
    const items = analyse(predictions, width, height);
    render(items, width, height);
    assess(items);
  } catch {
    if (token === generation) stop('Detection failed. Retry to start a new session.', true, true);
  } finally {
    busy = false;
    if (token === generation && active) timer = setTimeout(() => loop(model, token), CONFIG.interval);
  }
}

if (!speechSupported) {
  voice.checked = false;
  voice.disabled = true;
  $('voice-description').textContent = 'Not supported in this browser. Use visual feedback.';
}
voice.addEventListener('change', () => {
  if (speechSupported) window.speechSynthesis.cancel();
  $('voice-description').textContent = voice.checked ? 'Object cautions, read aloud.' : 'Muted. Visual feedback stays on.';
});
if (!vibrationSupported) {
  vibration.checked = false;
  vibration.disabled = true;
  $('vibration-description').textContent = 'Not supported in this browser. Use visual or spoken alerts.';
}
vibration.addEventListener('change', () => {
  if (!vibration.checked) cancelVibration();
  $('vibration-description').textContent = vibration.checked ? 'Short pulses accompany object cautions. Device support varies.' : 'Off. Visual feedback stays on.';
});
$('sensitivity').addEventListener('change', () => {
  const preset = SENSITIVITY[$('sensitivity').value] || SENSITIVITY.balanced;
  CONFIG.confidence = preset.confidence;
  CONFIG.minArea = preset.minArea;
  $('sensitivity-description').textContent = preset.description;
});
updateModelDiagnostics('Not loaded');
toggle.addEventListener('click', () => active ? stop('Detection stopped. Camera off.', true) : start());
video.addEventListener('resize', syncPreviewSize);
document.addEventListener('keydown', () => { document.body.dataset.input = 'keyboard'; });
document.addEventListener('pointerdown', () => { document.body.dataset.input = 'pointer'; });
document.addEventListener('visibilitychange', () => {
  if (document.hidden && active) stop('Detection stopped because the page was hidden. Camera off.');
});
window.addEventListener('pagehide', () => stop());
