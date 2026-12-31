# BodyLens AI

A live camera anatomy tutor that runs in the browser. It draws organs, muscles, nerves and tendons over a person on camera, names them, and explains each one out loud.

**Live:** https://bodylens-ai.sumitsinghsolutions.workers.dev

An illustration fitted to the body, for learning, not medical use. It cannot see anyone's real organs.

## What it does

- **Body view:** 30 parts in four layers (organs, muscles, nerves, tendons) that follow the body.
- **Hand close-up:** 20 parts (bones, muscles, nerves, tendons) that follow each finger.
- **Spoken lessons:** 50 short lessons with captions, each naming its source.
- **Hand signals:** point to pick a part, open palm for the next layer, thumbs up to hear more, fist to stop the voice. Mouse, touch and keyboard work too.
- **No camera needed:** the start screen shows the 3D model, and every lesson works there. Photos and videos also work.
- **Private:** video is processed on the device. Nothing is saved or uploaded.

## How it works

| Part | Job |
|---|---|
| MediaPipe Pose Landmarker | Finds 33 body points in each frame |
| MediaPipe Gesture Recognizer | Finds 21 points per hand, in a worker so it never holds up the picture |
| `src/fit.ts`, `src/hand.ts` | Turn those points into bone positions for the 3D model |
| Three.js, `src/scene.ts` | Draws the fitted model over the picture |
| `src/gestures.ts` | Reads hand signals and how long each is held |
| `src/lessons.ts`, `src/voice.ts` | Lesson text, sources and speech |

## Run it

Needs Node 22.19 or newer.

```sh
npm install
npm run dev      # local site
npm test         # tests
npm run build    # production build in dist/
npm run deploy   # build and publish to Cloudflare Workers
```

`scripts/build-anatomy.mjs` made `public/anatomy/parts.glb` and `src/atlas.json` from the original models. It is only needed to change the models.

## Known limits

- The brain sits too far forward when the head is turned.
- Seated poses with raised knees can be off.
- Nerve routes, and the body view's tendons except the Achilles, are drawn by this project. Their general courses were compared with published summaries, but no anatomist has checked them.

## Credits

- Body and hand models, simplified: BodyParts3D, © The Database Center for Life Science, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- Lungs, resized: Human Reference Atlas, Browne and Schlehlein, [Lung, Male v1.4](https://doi.org/10.48539/HBM532.KLZD.394), CC BY 4.0.
- Lesson sources: OpenStax Anatomy and Physiology 2e, and StatPearls.
- Tracking: [MediaPipe](https://ai.google.dev/edge/mediapipe), Apache License 2.0.
- Typeface: Atkinson Hyperlegible Next, SIL Open Font License. Icons: Phosphor, MIT License.
