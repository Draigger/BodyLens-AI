# BodyLens AI

**A live camera anatomy tutor that runs in the browser.** It draws organs, muscles, nerves and tendons over the person on camera, names them, and explains each one out loud. You control it with hand signals.

### [Open the live app](https://bodylens-ai.sumitsinghsolutions.workers.dev)

![Start screen: the 3D model with its organs labelled, next to the list of parts](docs/start.png)

> For learning, not medical use. This is an illustration fitted to the body. It cannot see anyone's real organs.

**Contents:** [Features](#features) · [Screenshots](#screenshots) · [Controls](#controls) · [Tech stack](#tech-stack) · [The AI in it](#the-ai-in-it) · [How it works](#how-it-works) · [Run it](#run-it) · [Project structure](#project-structure) · [Known limits](#known-limits) · [Credits](#credits)

## Features

- **Live body view.** 30 parts in four layers follow the person as they move, turn and bend their arms.
- **Hand close-up.** Hold a hand near the camera and 20 more parts follow each finger. Turn the hand over to see the other side.
- **Spoken lessons.** 50 short lessons, each with a "tell me more". Captions highlight the sentence being read, and every lesson names its source.
- **Hand signals.** Point, open palm, thumbs up and fist run the app from across the room.
- **Works without a camera.** Explore the 3D model on the start screen, or use a photo or video.
- **Private.** Video is processed on the device. Nothing is saved or uploaded, and the site's security rules block requests to other sites.
- **Phone, tablet and laptop layouts,** with mouse, touch and full keyboard control.
- **Made to be read from a distance.** Large text in a high-legibility typeface, and reduced motion is respected.

### What you can explore

| View | Layer | Parts |
|---|---|---|
| Body | Organs | Brain, lungs, heart, liver, stomach, kidneys, large and small intestine, bladder |
| Body | Muscles | Trapezius, deltoid, pectoralis major, biceps, triceps, brachioradialis, external oblique, gluteus maximus, quadriceps, hamstrings, tibialis anterior, calf muscles |
| Body | Nerves | Median, ulnar, radial, femoral, sciatic |
| Body | Tendons | Biceps, finger flexor, patellar and Achilles tendons |
| Hand | Bones | Wrist bones, palm bones, proximal, middle and distal phalanges |
| Hand | Muscles | Thumb muscles, adductor pollicis, little finger muscles, lumbricals, dorsal and palmar interossei |
| Hand | Nerves | Median, ulnar, radial |
| Hand | Tendons | Superficial and deep finger flexors, thumb flexor, finger extensors, thumb extensors, carpal tunnel roof |

## Screenshots

| Lesson with captions | Muscles |
|---|---|
| ![Kidneys lesson: the model has turned round to show both kidneys from behind](docs/lesson.png) | ![Muscle layer with labels](docs/muscles.png) |

| Hand bones | Hand tendons |
|---|---|
| ![Bones of the hand with labels](docs/hand-bones.png) | ![Tendons of the hand and the roof of the carpal tunnel](docs/hand-tendons.png) |

| Nerves | On a phone |
|---|---|
| ![Main nerves of the arms and legs](docs/nerves.png) | ![Phone layout: start screen and a heart lesson](docs/phone.png) |

## Controls

| Hand signal | Keyboard | What it does |
|---|---|---|
| Point at a part for a second | Left and right arrows | Pick a part |
| Open palm | N | Next layer |
| Thumbs up | M | Tell me more |
| Fist | S | Stop the voice |
| | Esc | Back to the list |

You can also click or tap a part in the picture. Hand signals work on the live camera. In the hand close-up, signal with your other hand.

## Tech stack

| Area | Used |
|---|---|
| Language | TypeScript 7 |
| Build tool | Vite 8 |
| 3D | Three.js: skinned meshes, glTF models |
| Body and hand tracking | MediaPipe Tasks Vision: Pose Landmarker, Gesture Recognizer |
| Speech | Web Speech API, built into the browser |
| Interface | Plain HTML and CSS, no framework |
| Model preparation | glTF Transform, meshoptimizer |
| Tests | Vitest |
| Hosting | Cloudflare Workers static assets |

There is no server code, database or account.

## The AI in it

BodyLens uses computer vision: pre-trained neural networks from Google's MediaPipe that run inside the browser.

| AI part | What it does |
|---|---|
| **Body tracking** (MediaPipe Pose Landmarker) | Finds 33 points on your body in each camera frame, such as shoulders, elbows and knees |
| **Hand tracking** (MediaPipe Gesture Recognizer) | Finds 21 points on each hand, so the bones and tendons follow your fingers |
| **Gesture recognition** (same model) | Recognises open palm, thumbs up and fist. Pointing is worked out by the project's own code from the hand points |

The anatomy is a 3D model fitted to those points, the lessons are written in advance, and the voice is the browser's own text-to-speech.

## How it works

```mermaid
flowchart LR
  A[Camera, photo or video] --> B[Pose Landmarker<br/>33 body points]
  A --> C[Gesture Recognizer in a worker<br/>21 points per hand]
  B --> D[Smooth and fit<br/>points to bones]
  C --> D
  D --> E[Three.js draws<br/>the fitted model]
  C --> F[Hand signals]
  F --> G[Lesson, voice<br/>and captions]
  E --> H[Picture with labels]
```

1. **Track.** The pose model finds the body in each frame. Hands are tracked in a separate worker so they do not hold up the picture. For someone standing back, the hand tracker gets a zoomed crop around each wrist.
2. **Fit.** Each limb becomes a bone running between two tracked points. Its length follows the tracking and its thickness follows body size, so parts bend with the elbows, knees and fingers.
3. **Draw.** Parts fade when they face away or when the tracker is unsure. Labels look for free space and avoid covering the body or each other.
4. **Teach.** A signal must be held for about a second, so passing movements do nothing.

## Run it

Needs [Node.js](https://nodejs.org) 22.19 or newer.

```sh
git clone https://github.com/Draigger/BodyLens-AI.git
cd BodyLens-AI
npm install
npm run dev
```

| Command | What it does |
|---|---|
| `npm run dev` | Starts the local site |
| `npm test` | Runs the tests |
| `npm run build` | Checks types and builds into `dist/` |
| `npm run deploy` | Builds and publishes to Cloudflare (needs `npx wrangler login`) |

Browsers only allow the camera on `localhost` or over HTTPS.

## Project structure

```text
src/
  main.ts           Camera, tracking loop and interface
  fit.ts, hand.ts   Turn tracked points into bones for the body and the hand
  scene.ts          3D drawing and picking a part
  stand.ts          The model on its own, without a camera
  gestures.ts       Hand signals, hold timing and view switching
  hands.worker.ts   Hand tracking, off the main thread
  labels.ts         Label placement
  parts.ts          Every part: name, layer, colour and how it moves
  lessons.ts        Lesson text and sources
  voice.ts          Speech and captions
public/             3D models, tracking models, fonts and hosting headers
scripts/            Asset preparation
tests/              Fitting, gestures, labels, parts and lessons
```

`scripts/build-anatomy.mjs` made `public/anatomy/parts.glb` and `src/atlas.json` from the original models. It is only needed to change them.

## Known limits

- The brain sits too far forward when the head is turned.
- Seated poses with raised knees can be off.
- Nerve routes, and the body view's tendons except the Achilles, are drawn by this project. Their general courses were compared with published summaries, but no anatomist has checked them.
- The first visit downloads about 26 MB of models. Later visits use the browser's cache.

## Credits

- Body and hand models, simplified: BodyParts3D, © The Database Center for Life Science, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Left hands are the right one mirrored.
- Lungs, resized: [Human Reference Atlas](https://humanatlas.io/3d-reference-library), Browne and Schlehlein, [Lung, Male v1.4](https://doi.org/10.48539/HBM532.KLZD.394), CC BY 4.0.
- Lesson sources: [OpenStax Anatomy and Physiology 2e](https://openstax.org/details/books/anatomy-and-physiology-2e) and StatPearls.
- Tracking: [MediaPipe](https://ai.google.dev/edge/mediapipe), Apache License 2.0.
- Typeface: Atkinson Hyperlegible Next, SIL Open Font License. Icons: [Phosphor](https://phosphoricons.com), MIT License.
