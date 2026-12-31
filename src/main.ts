import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import { fitBody, withTrueDepth, type Point, type Side } from './fit';
import { fromCrop, Hold, readGesture, SideVote, wantsView, wristCrop, type Crop, type Gesture, type View } from './gestures';
import { fitHand, SEGMENTS } from './hand';
import type { HandReply } from './hands.worker';
import { drawIcons, setIcon } from './icons';
import { leader, placeLabel, plate, type Box, type Segment } from './labels';
import { LESSONS, SOURCES } from './lessons';
import { LAYERS, PARTS, type Layer } from './parts';
import { AnatomyScene, type Label } from './scene';
import { PoseSmoother } from './smooth';
import { poseFor, stand, type Pose } from './stand';
import { sentences, Voice } from './voice';

drawIcons();
const $ = <T extends Element>(q: string) => document.querySelector<T>(q)!;
const frame = $<HTMLElement>('#frame'), stage = $<HTMLElement>('#stage'), picture = $<HTMLElement>('#view'), video = $<HTMLVideoElement>('#video');
const photo = $<HTMLImageElement>('#photo'), overlay = $<HTMLCanvasElement>('#overlay'), svg = $<SVGSVGElement>('#leaders');
const labelBox = $<HTMLElement>('#labels'), statusLine = $<HTMLElement>('#status'), notice = $<HTMLElement>('#notice'), intro = $<HTMLElement>('#intro');
const flip = $<HTMLButtonElement>('#flip'), file = $<HTMLInputElement>('#file'), pointsBox = $<HTMLInputElement>('#points'), cameraButton = $<HTMLButtonElement>('#camera'), startButton = $<HTMLButtonElement>('#start');

const smoother = new PoseSmoother(), handSmoother = new PoseSmoother();
let anatomy: AnatomyScene | undefined, tracker: PoseLandmarker;
let source: HTMLVideoElement | HTMLImageElement | null = null;
let size = { w: 1, h: 1 }, mirrored = false, facing: 'user' | 'environment' = 'user';
let showPoints = false, lastTime = -1, lastSeen = 0, objectUrl = '', request = 0;
let points: Point[] | null = null;

/** Messages sit by the start buttons until there is a picture to put them on. */
const say = (text: string) => {
  const [here, other] = intro.hidden ? [statusLine, notice] : [notice, statusLine];
  if (here.textContent !== text) here.textContent = text;
  if (other.textContent) other.textContent = '';
};

// The larger model is not put online, so ?model=full only works in development.
const model = import.meta.env.DEV && new URLSearchParams(location.search).get('model') === 'full' ? 'full' : 'lite';

const ready = (async () => {
  const scene = new AnatomyScene(overlay), loaded = scene.load().then(() => { anatomy = scene; layout(); show(); });
  const vision = await FilesetResolver.forVisionTasks('/wasm');
  const make = (delegate: 'GPU' | 'CPU') => PoseLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetPath: `/models/pose_landmarker_${model}.task`, delegate }, runningMode: 'VIDEO', numPoses: 1,
  });
  [tracker] = await Promise.all([make('GPU').catch(() => make('CPU')), loaded]);
})();
ready.catch((e) => { console.error(e); say('Could not load everything the camera needs. Reload the page to try again.'); });

/** 'idle' shows the model on its own, 'file' is a photo or video. */
type Mode = 'idle' | 'camera' | 'file';
const setMode = (mode: Mode) => {
  document.body.dataset.mode = mode;
  setIcon(cameraButton.querySelector('[data-icon]')!, mode === 'camera' ? 'cameraOff' : 'camera');
  cameraButton.querySelector('.txt')!.textContent = mode === 'camera' ? 'Turn off camera' : 'Use camera';
};

function layout() {
  const box = frame.getBoundingClientRect(), sharp = Math.min(devicePixelRatio, 2);
  if (!box.width || !box.height) return;
  if (!source) {
    size = { w: Math.round(box.width * sharp), h: Math.round(box.height * sharp) };
    anatomy?.resize(size.w, size.h);
    changed = true;
  }
  const k = Math.min(box.width / size.w, box.height / size.h);
  stage.style.width = `${size.w * k}px`;
  stage.style.height = `${size.h * k}px`;
}
new ResizeObserver(layout).observe(frame);

function stopSource() {
  (video.srcObject as MediaStream | null)?.getTracks().forEach((t) => t.stop());
  video.srcObject = null;
  video.removeAttribute('src');
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = '';
  source = points = handPoints = null;
  mirrored = false;
  picture.classList.remove('mirror');
  photo.hidden = flip.hidden = ring.hidden = true;
  $('#fps').textContent = 'camera off';
  setMode('idle');
  layout();
  select(null);
}

function begin(el: HTMLVideoElement | HTMLImageElement, w: number, h: number, mirror: boolean) {
  size = { w, h };
  mirrored = mirror;
  picture.classList.toggle('mirror', mirror);
  photo.hidden = el !== photo;
  intro.hidden = true;
  setMode(el === video && !objectUrl ? 'camera' : 'file');
  smoother.reset();
  forgetHand();
  handLook = null;
  lastTime = -1;
  lastSeen = handSeen = performance.now();
  anatomy!.resize(w, h);
  const shrink = Math.min(1, 512 / Math.max(w, h));
  small.width = Math.round(w * shrink);
  small.height = Math.round(h * shrink);
  source = el;
  layout();
  show();
  say('');
}

function goIdle(message = '') {
  request++;
  stopSource();
  startButton.disabled = false;
  intro.hidden = false;
  if (viewChoice === 'auto') setView('body');
  say(message);
}

async function startCamera() {
  const mine = ++request;
  startButton.disabled = true;
  say('Starting the camera…');
  try {
    await ready;
    if (mine !== request) return;
    stopSource();
    const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } } });
    if (mine !== request) return stream.getTracks().forEach((t) => t.stop());
    video.srcObject = stream;
    await video.play();
    // Laptops ignore the "rear" request, so mirror by what the camera reports.
    const track = stream.getVideoTracks()[0];
    begin(video, video.videoWidth, video.videoHeight, track.getSettings().facingMode !== 'environment');
    // Fires when the camera is unplugged or its permission is taken back, not when we stop it.
    track.addEventListener('ended', () => { if (mine === request) goIdle('The camera stopped. Check it is connected, then press Start camera.'); });
    const cameras = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
    if (mine === request) flip.hidden = cameras.length < 2;
  } catch (e) {
    if (mine !== request) return;
    console.error(e);
    intro.hidden = false;
    const name = (e as DOMException).name;
    say(name === 'NotAllowedError' ? 'Camera access is blocked. Allow it in the address bar, then press Start camera.'
      : name === 'NotFoundError' ? 'No camera found. You can use a photo or video instead.'
      : name === 'NotReadableError' ? 'Another app is using the camera. Close it, then press Start camera.'
      : 'The camera could not start. You can use a photo or video instead.');
  } finally {
    if (mine === request) startButton.disabled = false;
  }
}

async function openFile(f: File) {
  const mine = ++request;
  startButton.disabled = false;
  say('Opening…');
  try {
    await ready;
    if (mine !== request) return;
    stopSource();
    const url = (objectUrl = URL.createObjectURL(f));
    if (f.type.startsWith('image/')) {
      photo.src = url;
      await photo.decode();
      if (mine === request) begin(photo, photo.naturalWidth, photo.naturalHeight, false);
    } else {
      video.src = url;
      await video.play();
      if (mine === request) begin(video, video.videoWidth, video.videoHeight, false);
    }
  } catch (e) {
    if (mine !== request) return;
    console.error(e);
    intro.hidden = false;
    say('That file could not be opened. Try a JPG, PNG or MP4.');
  }
}

const LIMBS = [[11, 12], [11, 13], [13, 15], [15, 19], [12, 14], [14, 16], [16, 20], [11, 23], [12, 24], [0, 11], [0, 12], [7, 8], [23, 25], [25, 27], [24, 26], [26, 28],
  // Corner to corner, so labels keep off the middle of the trunk too.
  [11, 24], [12, 23]];
const labelEls = new Map<string, { span: HTMLSpanElement; line: SVGLineElement; choice?: number }>();
function drawLabels(labels: Label[]) {
  const shape = view === 'hand' ? handPoints : points, box = { w: stage.clientWidth, h: stage.clientHeight }, k = box.w / size.w, seen = new Set<string>(), taken: Box[] = [], lines: Segment[] = [];
  const sx = (x: number) => (mirrored ? size.w - x : x) * k;
  const spot = (i: number): [number, number] => [sx(shape![i].x * size.w), shape![i].y * size.h * k];
  const body = shape ? (view === 'hand' ? SEGMENTS : LIMBS).map(([a, b]) => [...spot(a), ...spot(b)] as Segment) : [];
  // Half the width of an arm or a finger, from the shoulder line or the first thumb bone.
  const limb = body.length ? Math.hypot(body[0][0] - body[0][2], body[0][1] - body[0][3]) * (view === 'hand' ? 0.3 : 0.18) : 0;
  labelBox.classList.toggle('one', focus !== null);
  const els = labels.map((l) => {
    seen.add(l.key);
    let el = labelEls.get(l.key);
    if (!el) {
      el = { span: document.createElement('span'), line: document.createElementNS('http://www.w3.org/2000/svg', 'line') };
      labelBox.append(el.span);
      svg.append(el.line);
      labelEls.set(l.key, el);
    }
    if (el.span.textContent !== l.text) el.span.textContent = l.text;
    return el;
  });
  const still = source ? null : plate(labels.map((l, i) => ({ x: sx(l.x), y: l.y * k, w: els[i].span.offsetWidth, h: els[i].span.offsetHeight })), box);
  for (const [i, l] of labels.entries()) {
    const el = els[i], x = sx(l.x), y = l.y * k;
    const { box: b, choice } = still ? { box: still[i], choice: undefined } : placeLabel(x, y, el.span.offsetWidth, el.span.offsetHeight, taken, body, limb, box, el.choice, lines);
    el.choice = choice;
    taken.push(b);
    el.span.style.transform = `translate(${b.x}px, ${b.y}px)`;
    const set = (a: string, v: number) => el.line.setAttribute(a, String(v));
    const line = leader(b, x, y);
    lines.push(line);
    (['x1', 'y1', 'x2', 'y2'] as const).forEach((a, i) => set(a, line[i]));
    el.span.style.opacity = el.line.style.opacity = String(l.opacity);
  }
  for (const [key, el] of labelEls) if (!seen.has(key)) { el.span.remove(); el.line.remove(); labelEls.delete(key); }
}

const dots = document.createElementNS('http://www.w3.org/2000/svg', 'g');
dots.setAttribute('fill', '#7ff0d2');
svg.append(dots);
function drawPoints() {
  const k = stage.clientWidth / size.w, shape = view === 'hand' ? handPoints : points;
  dots.innerHTML = showPoints && shape ? shape.map((p) =>
    `<circle r="4" opacity="${(0.2 + 0.8 * p.visibility).toFixed(2)}" cx="${((mirrored ? 1 - p.x : p.x) * size.w * k).toFixed(1)}" cy="${(p.y * size.h * k).toFixed(1)}"/>`).join('') : '';
}

// The tracker works on a small image anyway; handing it a small copy saves time every frame.
const small = document.createElement('canvas'), smallCtx = small.getContext('2d')!;

// currentTime moves even when no new picture has arrived, so ask the browser about real frames.
const tellsFrames = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
let fresh = false;
if (tellsFrames) {
  const arrived = () => { fresh = true; video.requestVideoFrameCallback(arrived); };
  video.requestVideoFrameCallback(arrived);
}

let tick = 0, bodySeen = false;
function trackBody(now: number) {
  const result = tracker.detectForVideo(small, now), found = result.landmarks[0];
  bodySeen = !!found && Math.min(found[11].visibility, found[12].visibility) > 0.6;
  if (found) { lastSeen = now; points = smoother.next(withTrueDepth(found as Point[], result.worldLandmarks[0], size.w, size.h), now); }
  else if (now - lastSeen > 400) { points = null; smoother.reset(); }
}

interface Signal { gesture: Gesture; x: number; y: number }
const sideVote = new SideVote(), viewHold = new Hold(), gestureHold = new Hold();
let handsUp = false, handPoints: Point[] | null = null, handSide: Side = 'R', handSeen = 0, wrist: { x: number; y: number } | null = null, signal: Signal | null = null;
function forgetHand() { handPoints = wrist = signal = null; handSmoother.reset(); sideVote.reset(); }

// Someone standing back has hands too small for the hand tracker, so it gets a close crop around each wrist.
const CELL = 256, crops = document.createElement('canvas'), cropCtx = crops.getContext('2d')!;
crops.width = CELL * 2;
crops.height = CELL;
let cells: (Crop | null)[] = [null, null], lookWide = false;
function cropWrists() {
  cells = cells.map((old, i) => points && wristCrop(points, i ? 'L' : 'R', size.w, size.h, old));
  cropCtx.fillStyle = '#000';
  cropCtx.fillRect(0, 0, crops.width, CELL);
  cells.forEach((c, i) => {
    if (!c) return;
    cropCtx.save();
    cropCtx.beginPath();
    cropCtx.rect(i * CELL, 0, CELL, CELL);
    cropCtx.clip();
    cropCtx.drawImage(source!, c.x, c.y, c.size, c.size, i * CELL, 0, CELL, CELL);
    cropCtx.restore();
  });
  return cells.some(Boolean);
}

const handWorker = new Worker(new URL('./hands.worker.ts', import.meta.url), { type: 'module' });
/** The picture the worker is busy with. A reply is dropped if the source has changed since. */
let handLook: { cells: typeof cells | null; now: number } | null = null, handBusy = true, handsFresh = false;
handWorker.onmessage = ({ data }: MessageEvent<HandReply>) => {
  handBusy = false;
  // Without hand tracking the rest still works, by button and tap.
  if ('failed' in data) { handBusy = true; console.error('Hand tracking could not start:', data.failed); }
  else if ('result' in data && handLook) trackHands(data.result, handLook.cells, handLook.now);
};
async function lookAtHands(now: number) {
  if (handBusy) return;
  handBusy = true;
  const close = view === 'body' && bodySeen && !lookWide && cropWrists();
  handLook = { cells: close ? cells : null, now };
  const image = await createImageBitmap(close ? crops : small);
  handWorker.postMessage({ image, now }, [image]);
}

function trackHands(r: Extract<HandReply, { result: unknown }>['result'], from: typeof cells | null, now: number) {
  handsFresh = true;
  handsUp = r.landmarks.length > 0;
  // If the wrists show nothing, look at the whole picture next time: a hand near the camera hides its own wrist.
  lookWide = !!from && !handsUp;
  const hands = r.landmarks.map((seen, i) => {
    const image = from ? seen.map((p) => fromCrop(p, from, size.w, size.h)) : seen;
    const world = r.worldLandmarks[i], g = r.gestures[i]?.[0], side = r.handedness[i][0];
    return { image, world, gesture: readGesture(g?.categoryName, g?.score ?? 0, image, world), side: (side.categoryName === 'Left' ? 'L' : 'R') as Side, sure: side.score,
      size: Math.hypot((image[9].x - image[0].x) * size.w, (image[9].y - image[0].y) * size.h) / size.h };
  }).sort((a, b) => b.size - a.size);

  const wanted = viewChoice === 'auto' ? wantsView(view, hands[0]?.size ?? 0, bodySeen) : viewChoice;
  if (viewHold.update(wanted === view ? null : wanted, now, 400).fired) setView(wanted);

  // In the close-up, one hand is studied and the other gives the signals.
  let studied: (typeof hands)[number] | undefined;
  if (view === 'hand') {
    const away = (h: (typeof hands)[number]) => Math.hypot((h.image[0].x - wrist!.x) * size.w, (h.image[0].y - wrist!.y) * size.h) / size.w;
    studied = wrist ? hands.filter((h) => away(h) < 0.2).sort((a, b) => away(a) - away(b))[0] : hands.find((h) => h.gesture !== 'point') ?? hands[0];
    if (studied) {
      handSeen = now;
      wrist = studied.image[0];
      const side = sideVote.next(studied.side, studied.sure);
      if (side !== handSide) { handSide = side; handSmoother.reset(); }
      const seen = studied.image.map((p) => ({ ...p, visibility: 1 }));
      handPoints = handSmoother.next(withTrueDepth(seen, studied.world, size.w, size.h, () => true), now);
    } else if (now - handSeen > 500) forgetHand();
  }
  const other = hands.find((h) => h !== studied && h.gesture);
  // A pointing hand speaks from its fingertip, the others from the middle of the hand.
  const spot = other?.image[other.gesture === 'point' ? 8 : 9];
  signal = other && spot ? { gesture: other.gesture!, x: spot.x * size.w, y: spot.y * size.h } : null;
}

const ring = $<HTMLElement>('#ring'), REACH = 0.015;
const guide = [...document.querySelectorAll<HTMLElement>('#guide [data-gesture]')], flash = $<HTMLElement>('#flash');
function confirm(text: string) {
  flash.textContent = text;
  flash.getAnimations().forEach((a) => a.cancel());
  const still = calm.matches;
  flash.animate([{ opacity: 0, transform: still ? 'none' : 'translateY(.5em)' }, { opacity: 1, transform: 'none', offset: 0.12 }, { opacity: 1, transform: 'none', offset: 0.8 }, { opacity: 0, transform: 'none' }], { duration: 1600, easing: 'cubic-bezier(.16, 1, .3, 1)' });
}
const MEANING = { palm: 'Next layer', fist: 'Stop', thumb: 'Tell me more' };
function listen(s: Signal | null, now: number) {
  const target = s?.gesture === 'point' ? anatomy!.pick(s.x, s.y, size.w * REACH) : null;
  // Pointing at the part already chosen, or a signal with nothing to do, is not a request.
  const key = !s ? null : s.gesture === 'point' ? (target && target !== focus ? target : null)
    : s.gesture === 'palm' || (s.gesture === 'fist' ? speaking : focus && telling === 'say') ? s.gesture : null;
  const { progress, fired } = gestureHold.update(key, now, s?.gesture === 'point' ? 1000 : 800);
  ring.hidden = !s || !key || progress === 0;
  for (const g of guide) g.classList.toggle('on', !ring.hidden && g.dataset.gesture === s?.gesture);
  if (s && key && !ring.hidden) {
    const k = stage.clientWidth / size.w;
    const x = (mirrored ? size.w - s.x : s.x) * k;
    ring.style.transform = `translate(${x}px, ${s.y * k}px)`;
    ring.classList.toggle('flip', x > stage.clientWidth * 0.6);
    ring.style.setProperty('--done', String(progress));
    ring.dataset.text = s.gesture === 'point' ? PARTS.find((p) => p.id === target)!.name : MEANING[s.gesture];
  }
  if (!fired || !s || !key) return;
  if (s.gesture === 'point') select(target);
  else if (s.gesture === 'palm') { nextLayer(); confirm(LAYERS[view].find((l) => l.id === layer)!.name); }
  else if (s.gesture === 'fist') { voice.stop(); confirm('Voice stopped'); }
  else { more(); confirm('More'); }
}

const calm = matchMedia('(prefers-reduced-motion: reduce)');
/** The model on its own is still, so it is drawn only when something changed. */
let changed = true, settled = false, pose: Pose | null = null, posed: View = 'body', drawnAt = 0;
function drawModel(now: number) {
  if (!anatomy) return;
  const part = PARTS.find((p) => p.id === focus), goal = poseFor(view, layer, part?.faces === 'back');
  const from = pose, moving = !!from && (Math.abs(from.yaw - goal.yaw) > 0.002 || Math.abs(from.low - goal.low) > 0.0005 || Math.abs(from.high - goal.high) > 0.0005);
  if (!changed && !moving && settled) return;
  // A hand and a body share no scale, so that change is a cut. The rest eases, whatever the frame rate.
  const t = !from || posed !== view || calm.matches ? 1 : 1 - Math.exp(-Math.min(50, now - drawnAt) / 110);
  pose = !from || t === 1 || !moving ? goal : { low: from.low + (goal.low - from.low) * t, high: from.high + (goal.high - from.high) * t, yaw: from.yaw + (goal.yaw - from.yaw) * t };
  posed = view;
  drawnAt = now;
  changed = false;
  if (moving) settled = false;
  if (pose === goal) settled = true;
  const { fit, points: shape } = stand(view, pose, size.w, size.h);
  if (view === 'hand') handPoints = shape; else points = shape;
  const labels = anatomy.draw(fit, size.w, size.h);
  // Labels wait for the model to stop turning, then take their places.
  drawLabels(pose === goal ? labels : []);
  drawPoints();
}

let frames = 0, since = performance.now();
function loop() {
  requestAnimationFrame(loop);
  if (!source) return drawModel(performance.now());
  if (!anatomy) return;
  const now = performance.now(), isVideo = source === video;
  if (isVideo && (video.readyState < 2 || (tellsFrames ? !fresh : video.currentTime === lastTime))) return;
  fresh = false;
  lastTime = video.currentTime;
  // Phones swap width and height when they turn.
  if (isVideo && (video.videoWidth !== size.w || video.videoHeight !== size.h)) begin(video, video.videoWidth, video.videoHeight, mirrored);

  smallCtx.drawImage(source, 0, 0, small.width, small.height);
  tick++;
  // Hands are tracked in a worker. The body view asks for them less often while none is up.
  if (view === 'body' || tick % 8 === 0) trackBody(now);
  if (view === 'hand' || tick % (handsUp ? 2 : 4) === 0) void lookAtHands(now);
  const fit = view === 'hand' ? handPoints && fitHand(handPoints, handSide, size.w, size.h) : points && fitBody(points, size.w, size.h);
  const labels = anatomy.draw(fit, size.w, size.h);
  if (handsFresh) {
    handsFresh = false;
    // Gestures work on the live camera only: a photo would hold one forever.
    listen(source === video && !objectUrl ? signal : null, now);
  }
  drawLabels(labels);
  drawPoints();
  say(view === 'hand' ? (handPoints ? (labels.length ? '' : 'Turn your hand over to see this side.') : now - handSeen > 1500 ? 'Hold one hand up to the camera.' : '')
    : points ? (labels.length ? '' : focus ? 'That part is out of view. Turn around or step back.' : 'Step back so more of your body is in view.')
    : now - lastSeen > 1500 ? 'Nobody in view. Step back so your upper body shows, or hold a hand up close.' : '');

  frames++;
  if (now - since > 1000) {
    $('#fps').textContent = `${Math.round((frames * 1000) / (now - since))} fps`;
    frames = 0;
    since = now;
  }
}
requestAnimationFrame(loop);

startButton.addEventListener('click', startCamera);
cameraButton.addEventListener('click', () => { if (document.body.dataset.mode === 'camera') { goIdle(); startButton.focus(); } else void startCamera(); });
flip.addEventListener('click', () => { facing = facing === 'user' ? 'environment' : 'user'; void startCamera(); });
document.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => file.click()));
file.addEventListener('change', () => { if (file.files?.[0]) void openFile(file.files[0]); file.value = ''; });
pointsBox.addEventListener('change', () => { showPoints = pointsBox.checked; changed = true; });
const help = $<HTMLDialogElement>('#help');
document.querySelectorAll('[data-help]').forEach((b) => b.addEventListener('click', () => help.showModal()));
$('#help-close').addEventListener('click', () => help.close());
help.addEventListener('click', (e) => { if (e.target === help) help.close(); });

stage.addEventListener('click', (e) => {
  if (!anatomy) return;
  const box = stage.getBoundingClientRect(), x = ((e.clientX - box.left) / box.width) * size.w;
  const hit = anatomy.pick(mirrored ? size.w - x : x, ((e.clientY - box.top) / box.height) * size.h, size.w * REACH);
  if (hit !== focus) select(hit);
});

const lesson = $<HTMLElement>('#lesson'), lessonText = $<HTMLElement>('#lesson-text'), lessonSource = $<HTMLAnchorElement>('#lesson-source');
const moreButton = $<HTMLButtonElement>('#more'), voiceButton = $<HTMLButtonElement>('#voice');
const againButton = $<HTMLButtonElement>('#again');
let speaking = false;
/** One button stops the voice while it speaks and repeats it once it is quiet. */
function showVoice() {
  againButton.hidden = !voice.on || !voice.available;
  setIcon($('#again-icon'), speaking ? 'stop' : 'again');
  $('#again-text').textContent = speaking ? 'Stop' : 'Say it again';
  setIcon($('#voice-icon'), voice.on ? 'voiceOn' : 'voiceOff');
  $('#voice-text').textContent = voice.on ? 'Voice on' : 'Voice off';
}
const voice = new Voice((i) => {
  if (speaking !== i >= 0) { speaking = i >= 0; showVoice(); }
  lessonText.classList.toggle('speaking', speaking);
  [...lessonText.children].forEach((s, j) => s.classList.toggle('now', j === i));
  // Keep the sentence being spoken in sight when the text scrolls.
  if (i > 0) (lessonText.children[i] as HTMLElement).scrollIntoView({ block: 'nearest' });
  else if (i === 0) lessonText.scrollTop = 0;
});
let telling: 'say' | 'more' = 'say';
function tell(which: 'say' | 'more') {
  if (!focus) return;
  telling = which;
  const l = LESSONS[focus], lines = sentences(l[which]), source = SOURCES[l.source];
  lessonText.replaceChildren(...lines.map((t) => { const s = document.createElement('span'); s.textContent = `${t} `; return s; }));
  lessonSource.textContent = source.name;
  lessonSource.href = source.url;
  moreButton.textContent = which === 'say' ? 'Tell me more' : 'Back to the start';
  voice.say(lines);
}
const more = () => { if (focus && telling === 'say') tell('more'); };

const closeButton = $<HTMLButtonElement>('#close');
function backToList() {
  const from = focus, inside = lesson.contains(document.activeElement);
  select(null);
  if (inside && from) partRow.querySelector<HTMLElement>(`[data-part="${from}"]`)?.focus();
}
const viewRow = $('#views'), layerRow = $('#layers'), partRow = $('#parts');
let view: View = 'body', viewChoice: View | 'auto' = 'auto', layer: Layer = 'organs', focus: string | null = null;
function select(id: string | null) {
  focus = id;
  lesson.hidden = !id;
  $('#panel').scrollTop = 0;
  if (id) {
    const part = PARTS.find((p) => p.id === id)!;
    $('#lesson-name').textContent = part.name;
    $<HTMLElement>('#lesson-dot').style.setProperty('--part', css(part.color));
    $('#close-text').textContent = `All ${LAYERS[view].find((l) => l.id === layer)!.name.toLowerCase()}`;
    tell('say');
  } else voice.stop();
  show();
}
const css = (color: number) => `#${color.toString(16).padStart(6, '0')}`;
function setLayer(id: Layer) { layer = id; select(null); }
function nextLayer(step = 1) {
  const all = LAYERS[view];
  setLayer(all[(all.findIndex((l) => l.id === layer) + step + all.length) % all.length].id);
}
function nextPart(step: number) {
  const all = PARTS.filter((p) => p.view === view && p.layer === layer), at = all.findIndex((p) => p.id === focus);
  select(all[at < 0 ? (step > 0 ? 0 : all.length - 1) : (at + step + all.length) % all.length].id);
}
function setView(v: View) {
  if (v === view) return;
  view = v;
  points = null;
  pose = null;
  smoother.reset();
  forgetHand();
  lastSeen = handSeen = performance.now();
  setLayer(LAYERS[v].some((l) => l.id === layer) ? layer : LAYERS[v][0].id);
}
function show() {
  if (anatomy) Object.assign(anatomy, { view, layer, focus, ghosts: !source });
  changed = true;
  viewRow.replaceChildren(...([['auto', 'Auto'], ['body', 'Body'], ['hand', 'Hand']] as const).map(([id, name]) =>
    button(name, id === viewChoice, () => { viewChoice = id; if (id !== 'auto') setView(id); else if (!source) setView('body'); }, viewRow)));
  layerRow.replaceChildren(...LAYERS[view].map((l) => button(l.name, l.id === layer, () => setLayer(l.id), layerRow)));
  partRow.replaceChildren(...PARTS.filter((p) => p.view === view && p.layer === layer).map((p) => {
    const b = document.createElement('button'), dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.setProperty('--part', css(p.color));
    b.append(dot, p.name);
    b.dataset.part = p.id;
    // The lesson takes the list's place, so keyboard focus goes with it.
    b.addEventListener('click', () => { select(p.id); closeButton.focus({ preventScroll: true }); });
    return b;
  }));
}
function button(text: string, pressed: boolean, act: () => void, row: Element) {
  const b = document.createElement('button');
  b.textContent = text;
  b.setAttribute('aria-pressed', String(pressed));
  b.addEventListener('click', () => {
    const scroll = row.scrollLeft, at = [...row.children].indexOf(b);
    act();
    show();
    // The row was rebuilt, so put keyboard focus and scroll position back.
    row.scrollLeft = scroll;
    (row.children[at] as HTMLElement).focus({ preventScroll: true });
  });
  return b;
}
show();
showVoice();

againButton.addEventListener('click', () => { if (speaking) voice.stop(); else tell(telling); });
closeButton.addEventListener('click', backToList);
$('#previous').addEventListener('click', () => nextPart(-1));
$('#next').addEventListener('click', () => nextPart(1));
moreButton.addEventListener('click', () => tell(telling === 'say' ? 'more' : 'say'));
voiceButton.addEventListener('click', () => {
  voice.on = !voice.on;
  if (voice.on) tell(telling); else voice.stop();
  showVoice();
});
if (!voice.available) voiceButton.hidden = true;
addEventListener('pagehide', () => voice.stop());
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.altKey || e.metaKey || help.open) return;
  const act: Record<string, () => void> = {
    n: () => nextLayer(), m: more, s: () => voice.stop(), Escape: backToList,
    ArrowRight: () => nextPart(1), ArrowLeft: () => nextPart(-1),
  };
  const run = act[e.key.length === 1 ? e.key.toLowerCase() : e.key];
  if (run) { e.preventDefault(); run(); }
});
