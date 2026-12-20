const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const script = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));
function deferred() {
  let resolve, reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

function setup({ speech = true, vibration = false } = {}) {
  const ids = [...html.matchAll(/id="([^"]+)"/g)].map(match => match[1]);
  assert.equal(ids.length, new Set(ids).size, 'HTML IDs must be unique');
  const target = () => ({ textContent: '', dataset: {}, style: {}, events: {}, setAttribute(key, value) { this[key] = value; }, addEventListener(name, handler) { this.events[name] = handler; } });
  const elements = Object.fromEntries(ids.map(id => [id, target()]));
  elements.voice.checked = true;
  elements.vibration.checked = false;
  elements.sensitivity.value = 'balanced';
  elements.video.pause = () => {};
  elements.video.play = async () => {};
  Object.assign(elements.video, { videoWidth: 640, videoHeight: 480, readyState: 2 });
  elements.overlay.getContext = () => ({ clearRect() {}, strokeRect() {}, fillRect() {}, fillText() {}, measureText: text => ({ width: text.length * 8 }) });
  const view = target(), document = Object.assign(target(), { body: target(), getElementById: id => elements[id], querySelector: () => view });
  let stops = 0, cancellations = 0, now = 10000;
  const track = { stop() { stops++; }, addEventListener() {} };
  const camera = { getTracks: () => [track], getVideoTracks: () => [track] };
  const spoken = [], vibrations = [];
  const window = Object.assign(target(), { tf: { ready: async () => {} }, cocoSsd: { load: async () => ({ detect: async () => [] }) } });
  if (speech) {
    window.SpeechSynthesisUtterance = function(text) { this.text = text; };
    window.speechSynthesis = { cancel() { cancellations++; }, speak(utterance) { spoken.push(utterance.text); } };
  }
  const context = vm.createContext({ document, window, SpeechSynthesisUtterance: window.SpeechSynthesisUtterance, navigator: { mediaDevices: { getUserMedia: async () => camera } }, setTimeout: () => 1, clearTimeout() {}, Date: { now: () => now } });
  if (vibration) context.navigator.vibrate = pattern => { vibrations.push(pattern); return true; };
  vm.runInContext(script, context);
  const run = code => vm.runInContext(code, context);
  return { elements, document, window, context, camera, view, spoken, vibrations, run, stops: () => stops, cancellations: () => cancellations, tick: ms => { now += ms; } };
}

test('session waits for the model before becoming active, then stops cleanly', async () => {
  const app = setup(), model = deferred();
  app.window.cocoSsd.load = () => model.promise;
  const start = app.run('start()');
  assert.equal(app.document.body.dataset.detection, 'requesting');
  await flush();
  assert.equal(app.document.body.dataset.detection, 'loading');
  assert.equal(app.elements['toggle-label'].textContent, 'Cancel startup');
  model.resolve({ detect: async () => [] });
  await start;
  await flush();
  assert.equal(app.document.body.dataset.detection, 'active');
  assert.equal(app.elements.toggle['aria-pressed'], 'true');
  assert.equal(app.elements['toggle-label'].textContent, 'Stop detection');
  app.run('stop()');
  assert.equal(app.stops(), 1);
  assert.equal(app.elements.video.srcObject, null);
  assert.equal(app.document.body.dataset.detection, 'idle');
  assert.equal(app.elements.toggle['aria-pressed'], 'false');
});

test('camera permission granted after cancellation is released without reactivation', async () => {
  const app = setup(), camera = deferred();
  app.context.navigator.mediaDevices.getUserMedia = () => camera.promise;
  const start = app.run('start()');
  app.run('stop()');
  camera.resolve(app.camera);
  await start;
  assert.equal(app.stops(), 1);
  assert.equal(app.document.body.dataset.detection, 'idle');
  assert.equal(app.elements.video.srcObject, null);
});

test('a model resolving after cancellation cannot activate detection', async () => {
  const app = setup(), model = deferred();
  app.window.cocoSsd.load = () => model.promise;
  const start = app.run('start()');
  await flush();
  app.run('stop()');
  model.resolve({ detect: async () => [] });
  await start;
  assert.equal(app.document.body.dataset.detection, 'idle');
  assert.equal(app.stops(), 1);
});

test('permission denial exposes an actionable retry state', async () => {
  const app = setup();
  app.context.navigator.mediaDevices.getUserMedia = async () => { throw Object.assign(new Error(), { name: 'NotAllowedError' }); };
  await app.run('start()');
  assert.equal(app.document.body.dataset.detection, 'error');
  assert.match(app.elements.status.textContent, /site settings/);
  assert.equal(app.elements['toggle-label'].textContent, 'Retry detection');
  assert.equal(app.elements.feedback.dataset.kind, 'error');
});

test('model failures release the camera and permit a successful retry', async () => {
  const app = setup();
  app.window.cocoSsd.load = async () => { throw Error('offline'); };
  await app.run('start()');
  assert.equal(app.document.body.dataset.detection, 'error');
  assert.equal(app.stops(), 1);
  assert.match(app.elements.status.textContent, /internet connection/);
  app.window.cocoSsd.load = async () => ({ detect: async () => [] });
  await app.run('start()');
  assert.equal(app.document.body.dataset.detection, 'active');
});

test('muting cancels speech, keeps visual cautions, and respects the cooldown', () => {
  const app = setup();
  const items = "[{class:'chair',area:0.2,priority:1.2,zone:'centre'}]";
  app.run(`assess(${items})`);
  app.run(`assess(${items})`);
  assert.equal(app.spoken.length, 1);
  app.tick(5000);
  app.run(`assess(${items})`);
  assert.equal(app.spoken.length, 2);
  app.elements.voice.checked = false;
  app.elements.voice.events.change();
  assert.ok(app.cancellations() > 0);
  app.tick(5000);
  app.run(`assess(${items})`);
  assert.equal(app.spoken.length, 2);
  assert.match(app.elements.warning.textContent, /chair detected ahead/);
  assert.equal(app.elements.feedback.dataset.kind, 'caution');
});

test('unsupported speech is disabled without blocking detection', async () => {
  const app = setup({ speech: false });
  assert.equal(app.elements.voice.disabled, true);
  assert.equal(app.elements.voice.checked, false);
  await app.run('start()');
  assert.equal(app.document.body.dataset.detection, 'active');
});

test('centre priority and unknown path feedback are preserved', () => {
  const app = setup();
  app.run("assess(analyse([{class:'chair',score:.9,bbox:[35,0,30,30]},{class:'person',score:.9,bbox:[0,0,30,100]}],100,100))");
  assert.match(app.elements.warning.textContent, /chair detected ahead/);
  app.run('assess([])');
  assert.match(app.elements.warning.textContent, /Path safety unknown/);
  assert.equal(app.elements.feedback.dataset.kind, 'scanning');
});

test('camera resizing aligns the preview and hiding the page releases it', async () => {
  const app = setup();
  await app.run('start()');
  app.elements.video.videoWidth = 480;
  app.elements.video.videoHeight = 640;
  app.elements.video.events.resize();
  assert.equal(app.view.style.aspectRatio, '480 / 640');
  app.document.hidden = true;
  app.document.events.visibilitychange();
  assert.equal(app.stops(), 1);
  assert.equal(app.document.body.dataset.detection, 'idle');
});

test('an inference finishing after stop cannot replace the inactive feedback', async () => {
  const app = setup(), inference = deferred();
  app.window.cocoSsd.load = async () => ({ detect: () => inference.promise });
  await app.run('start()');
  app.run('stop()');
  inference.resolve([{ class: 'chair', score: .9, bbox: [100, 0, 300, 300] }]);
  await flush();
  assert.equal(app.elements.warning.textContent, 'No session in progress.');
  assert.equal(app.document.body.dataset.detection, 'idle');
});

test('diagnostics distinguish missing library scripts and suggest reload', async () => {
  const app = setup();
  delete app.window.tf;
  await app.run('start()');
  assert.equal(app.elements['model-state'].textContent, 'Failed');
  assert.match(app.elements['diagnostic-libraries'].textContent, /Missing: TensorFlow/);
  assert.match(app.elements['diagnostic-message'].textContent, /Checking libraries failed.*reload/);
  assert.equal(app.stops(), 1);
});

test('runtime and model asset failures report their separate stages', async () => {
  const app = setup();
  app.window.tf.ready = async () => { throw Error('backend unavailable'); };
  await app.run('start()');
  assert.match(app.elements['diagnostic-message'].textContent, /Initialising TensorFlow runtime failed: backend unavailable/);
  app.window.tf.ready = async () => {};
  app.window.cocoSsd.load = async () => { throw Error('asset fetch failed'); };
  await app.run('start()');
  assert.match(app.elements['diagnostic-message'].textContent, /Downloading and preparing COCO-SSD failed: asset fetch failed/);
  app.window.cocoSsd.load = async () => ({ detect: async () => [] });
  app.window.tf.getBackend = () => 'webgl';
  await app.run('start()');
  assert.equal(app.elements['model-state'].textContent, 'Ready');
  assert.equal(app.elements['diagnostic-backend'].textContent, 'webgl');
  assert.equal(app.elements['diagnostic-duration'].textContent, '0.0 s');
  assert.doesNotMatch(app.elements['diagnostic-message'].textContent, /failed/);
});

test('diagnostics record elapsed model load time and reuse the model', async () => {
  const app = setup(), model = deferred();
  let loads = 0;
  app.window.cocoSsd.load = () => { loads++; return model.promise; };
  const start = app.run('start()');
  await flush();
  app.tick(2300);
  model.resolve({ detect: async () => [] });
  await start;
  assert.equal(app.elements['diagnostic-duration'].textContent, '2.3 s');
  app.run('stop()');
  await app.run('start()');
  assert.equal(loads, 1);
});

test('sensitivity changes confidence and caution area without restarting', async () => {
  const app = setup();
  await app.run('start()');
  const predictions = "[{class:'chair',score:.6,bbox:[35,0,30,30]}]";
  app.run(`assess(analyse(${predictions},100,100))`);
  assert.equal(app.elements.feedback.dataset.kind, 'caution');
  app.elements.sensitivity.value = 'low';
  app.elements.sensitivity.events.change();
  app.run(`assess(analyse(${predictions},100,100))`);
  assert.equal(app.elements.feedback.dataset.kind, 'scanning');
  assert.equal(app.run('CONFIG.confidence'), .7);
  app.elements.sensitivity.value = 'high';
  app.elements.sensitivity.events.change();
  app.run("assess(analyse([{class:'chair',score:.5,bbox:[40,0,20,20]}],100,100))");
  assert.equal(app.elements.feedback.dataset.kind, 'caution');
  assert.equal(app.document.body.dataset.detection, 'active');
  assert.match(app.elements['sensitivity-description'].textContent, /false detections/);
});

test('new warning categories get a shorter gap without bypassing repeat cooldowns', () => {
  const app = setup();
  const chair = "[{class:'chair',area:.1,priority:1.1,zone:'centre'}]";
  const person = "[{class:'person',area:.1,priority:1.1,zone:'centre'}]";
  app.run(`assess(${chair})`);
  app.tick(1000);
  app.run(`assess(${person})`);
  assert.equal(app.spoken.length, 1, 'global minimum gap applies');
  app.tick(500);
  app.run(`assess(${person})`);
  assert.equal(app.spoken.length, 2, 'new category alerts before five seconds');
  app.tick(1500);
  app.run('assess([])');
  app.run(`assess(${chair})`);
  assert.equal(app.spoken.length, 2, 'returning category still has its repeat cooldown');
  app.tick(2000);
  app.run(`assess(${chair})`);
  assert.equal(app.spoken.length, 3);
});

test('a changed zone and growing image footprint can alert sooner', () => {
  const app = setup();
  app.run("assess([{class:'chair',area:.1,priority:.1,zone:'left'}])");
  app.tick(1500);
  app.run("assess([{class:'chair',area:.1,priority:1.1,zone:'centre'}])");
  assert.equal(app.spoken.length, 2);
  app.tick(1500);
  app.run("assess([{class:'chair',area:.2,priority:1.2,zone:'centre'}])");
  assert.equal(app.spoken.length, 3);
  app.tick(1500);
  app.run("assess([{class:'chair',area:.2,priority:1.2,zone:'centre'}])");
  assert.equal(app.spoken.length, 3, 'continued large footprint does not spam alerts');
});

test('vibration is opt-in, works independently of voice, and cancels on stop', () => {
  const app = setup({ vibration: true });
  app.elements.voice.checked = false;
  app.run("assess([{class:'chair',area:.1,priority:1.1,zone:'centre'}])");
  assert.equal(app.vibrations.length, 0);
  app.elements.vibration.checked = true;
  app.elements.vibration.events.change();
  app.tick(5000);
  app.run("assess([{class:'chair',area:.1,priority:1.1,zone:'centre'}])");
  assert.deepEqual(Array.from(app.vibrations[0]), [100]);
  assert.equal(app.spoken.length, 0);
  app.tick(1500);
  app.run("assess([{class:'chair',area:.2,priority:1.2,zone:'centre'}])");
  assert.deepEqual(Array.from(app.vibrations[1]), [160, 80, 160]);
  app.elements.vibration.checked = false;
  app.elements.vibration.events.change();
  assert.equal(app.vibrations.at(-1), 0);
  app.run('stop()');
  assert.equal(app.vibrations.at(-1), 0);
});

test('unsupported or rejected vibration leaves other feedback working', () => {
  const unsupported = setup();
  assert.equal(unsupported.elements.vibration.disabled, true);
  const app = setup({ vibration: true });
  app.context.navigator.vibrate = () => false;
  app.elements.vibration.checked = true;
  app.run("assess([{class:'chair',area:.1,priority:1.1,zone:'centre'}])");
  assert.equal(app.elements.vibration.checked, false);
  assert.match(app.elements['vibration-description'].textContent, /declined/);
  assert.equal(app.elements.feedback.dataset.kind, 'caution');
  assert.equal(app.spoken.length, 1);
});
