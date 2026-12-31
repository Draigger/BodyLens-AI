import { FilesetResolver, GestureRecognizer, type GestureRecognizerResult } from '@mediapipe/tasks-vision';

/** Hand tracking runs here so that it never holds up the picture. */
export type HandReply = { ready: true } | { failed: string } | { result: Pick<GestureRecognizerResult, 'landmarks' | 'worldLandmarks' | 'gestures' | 'handedness'> };

const reply = (r: HandReply) => postMessage(r);
const made = (async () => {
  // A full address, because the dev server will not import a script from the public folder by path.
  const vision = await FilesetResolver.forVisionTasks(new URL('/wasm', location.origin).href, true);
  // On the processor: laptops share one graphics chip, and the body tracker already fills it.
  return GestureRecognizer.createFromOptions(vision, {
    baseOptions: { modelAssetPath: '/models/gesture_recognizer.task', delegate: 'CPU' }, runningMode: 'VIDEO', numHands: 2,
  });
})();
made.then(() => reply({ ready: true }), (e) => reply({ failed: String(e) }));

addEventListener('message', async (e: MessageEvent<{ image: ImageBitmap; now: number }>) => {
  const { landmarks, worldLandmarks, gestures, handedness } = (await made).recognizeForVideo(e.data.image, e.data.now);
  e.data.image.close();
  reply({ result: { landmarks, worldLandmarks, gestures, handedness } });
});
