import type { Vector3 } from 'three';
import atlas from './atlas.json';
import { armWeights, legWeights, neckWeights, pelvisWeights, rootedWeights, type Region, type Side, type Weights } from './fit';
import type { View } from './gestures';
import { handWeights, PALM_BONE } from './hand';

export type Layer = 'organs' | 'bones' | 'muscles' | 'nerves' | 'tendons';
const SHARED = [{ id: 'muscles', name: 'Muscles' }, { id: 'nerves', name: 'Nerves' }, { id: 'tendons', name: 'Tendons' }] as const;
export const LAYERS: Record<View, readonly { id: Layer; name: string }[]> = {
  body: [{ id: 'organs', name: 'Organs' }, ...SHARED],
  hand: [{ id: 'bones', name: 'Bones' }, ...SHARED],
};

export interface Part {
  id: string;
  name: string;
  /** For one of a pair, when "Left" or "Right" goes in front. */
  one?: string;
  view: View;
  layer: Layer;
  color: number;
  paired: boolean;
  /** Drawn from a route in atlas.json, as a tube of this radius in metres. Otherwise a mesh in parts.glb. */
  tube?: number;
  /** Where the label points, in atlas metres. Defaults to the middle of the part. */
  anchor?: [number, number, number];
  /** Which way the part faces; on the hand, front is the palm. It fades when the body turns that side away. */
  faces?: 'front' | 'back';
  bone: (s: Side) => string;
  region: (s: Side) => Region;
  weights: (p: Vector3, s: Side) => Weights;
}

type Rig = Pick<Part, 'bone' | 'region' | 'weights'>;
const rig = {
  torso: { bone: () => 'torso', region: () => 'torso', weights: () => [['torso', 1]] },
  head: { bone: () => 'head', region: () => 'head', weights: () => [['head', 1]] },
  neck: { bone: () => 'torso', region: () => 'torso', weights: neckWeights },
  arm: { bone: (s) => `upper${s}`, region: (s) => `arm${s}`, weights: armWeights },
  hand: { bone: (s) => `foreEnd${s}`, region: (s) => `arm${s}`, weights: armWeights },
  shoulder: { bone: (s) => `upper${s}`, region: (s) => `arm${s}`, weights: (p, s) => rootedWeights(p, s, 'arm') },
  chest: { bone: () => 'torso', region: () => 'torso', weights: (p, s) => rootedWeights(p, s, 'arm') },
  seat: { bone: () => 'torso', region: (s) => `thigh${s}`, weights: (p, s) => rootedWeights(p, s, 'leg') },
  thigh: { bone: (s) => `thigh${s}`, region: (s) => `thigh${s}`, weights: legWeights },
  pelvis: { bone: (s) => `thigh${s}`, region: (s) => `thigh${s}`, weights: pelvisWeights },
  shin: { bone: (s) => `shin${s}`, region: (s) => `shin${s}`, weights: legWeights },
  closeUp: { bone: () => PALM_BONE, region: () => 'hand', weights: handWeights },
} satisfies Record<string, Rig>;

const NERVE = 0.0032, HAND_NERVE = 0.0011;
const part = (layer: Layer, id: string, name: string, color: number, r: Rig, more: Partial<Part> = {}): Part =>
  ({ id, name, view: 'body', layer, color, paired: true, ...r, ...more });
/** A close-up hand part. Its label points between two of the 21 hand points, the right hand's. */
const hand = (layer: Layer, id: string, name: string, color: number, [a, b, t]: [number, number, number], more: Partial<Part> = {}): Part => {
  const [p, q] = [atlas.hand.joints[a], atlas.hand.joints[b]], mix = (k: number) => p[k] + (q[k] - p[k]) * t;
  return part(layer, `hand_${id}`, name, color, rig.closeUp, { view: 'hand', anchor: [mix(0), mix(1), mix(2)], ...more });
};
const single = { paired: false };

export const PARTS: Part[] = [
  part('organs', 'brain', 'Brain', 0xe0a3a0, rig.head, single),
  part('organs', 'lung', 'Lungs', 0xe58f98, rig.torso, { one: 'lung' }),
  part('organs', 'heart', 'Heart', 0xb5353c, rig.torso, single),
  part('organs', 'liver', 'Liver', 0x8c3b2e, rig.torso, single),
  part('organs', 'stomach', 'Stomach', 0xe0a07a, rig.torso, single),
  part('organs', 'kidney', 'Kidneys', 0xa3423f, rig.torso, { one: 'kidney', faces: 'back' }),
  part('organs', 'large_intestine', 'Large intestine', 0xc98a6b, rig.torso, { ...single, anchor: [-0.095, 0.96, 0.13] }),
  part('organs', 'small_intestine', 'Small intestine', 0xeab49a, rig.torso, single),
  part('organs', 'bladder', 'Bladder', 0xe3c46a, rig.torso, single),

  part('muscles', 'trapezius', 'Trapezius', 0xa84a45, rig.neck, { faces: 'back' }),
  part('muscles', 'deltoid', 'Deltoid', 0xd2685a, rig.shoulder),
  part('muscles', 'pectoralis', 'Pectoralis major', 0xb8483f, rig.chest, { faces: 'front' }),
  part('muscles', 'biceps', 'Biceps', 0xc9594f, rig.arm, { faces: 'front' }),
  part('muscles', 'triceps', 'Triceps', 0xb65248, rig.arm, { faces: 'back' }),
  part('muscles', 'brachioradialis', 'Brachioradialis', 0xdb7a68, rig.arm),
  part('muscles', 'oblique', 'External oblique', 0xc56a5c, rig.torso, { faces: 'front' }),
  part('muscles', 'gluteus', 'Gluteus maximus', 0xc05248, rig.seat, { faces: 'back' }),
  part('muscles', 'quadriceps', 'Quadriceps', 0xc2524a, rig.thigh, { faces: 'front' }),
  part('muscles', 'hamstrings', 'Hamstrings', 0xad4a42, rig.thigh, { faces: 'back' }),
  part('muscles', 'tibialis', 'Tibialis anterior', 0xd06e5e, rig.shin, { faces: 'front' }),
  part('muscles', 'calf', 'Calf muscles', 0xb9564c, rig.shin, { faces: 'back' }),

  part('nerves', 'median', 'Median nerve', 0xffd23f, rig.arm, { tube: NERVE }),
  part('nerves', 'ulnar', 'Ulnar nerve', 0x7fe0a8, rig.arm, { tube: NERVE }),
  part('nerves', 'radial', 'Radial nerve', 0xffa14a, rig.arm, { tube: NERVE }),
  part('nerves', 'femoral', 'Femoral nerve', 0x8fd0ff, rig.pelvis, { tube: 0.004 }),
  part('nerves', 'sciatic', 'Sciatic nerve', 0xffd23f, rig.pelvis, { tube: 0.0055 }),

  part('tendons', 'biceps_tendon', 'Biceps tendon', 0xfff3d6, rig.arm, { tube: 0.006, faces: 'front' }),
  part('tendons', 'finger_tendons', 'Finger flexor tendons', 0xfff3d6, rig.hand, { tube: 0.0028 }),
  part('tendons', 'patellar', 'Patellar tendon', 0xfff3d6, rig.shin, { tube: 0.008, faces: 'front' }),
  part('tendons', 'achilles', 'Achilles tendon', 0xfff3d6, rig.shin, { faces: 'back' }),

  hand('bones', 'carpals', 'Wrist bones', 0xe9d3a8, [0, 9, 0.12]),
  hand('bones', 'metacarpals', 'Palm bones', 0xf4ead2, [0, 17, 0.65]),
  hand('bones', 'proximal', 'Proximal phalanges', 0xe3dcc6, [5, 6, 0.5]),
  hand('bones', 'middle', 'Middle phalanges', 0xf6e4bd, [10, 11, 0.5]),
  hand('bones', 'distal', 'Distal phalanges', 0xfff6e0, [15, 16, 0.5]),

  hand('muscles', 'thenar', 'Thumb muscles', 0xd2685a, [1, 2, 0.5], { faces: 'front' }),
  hand('muscles', 'adductor', 'Adductor pollicis', 0xa84a45, [2, 9, 0.5]),
  hand('muscles', 'hypothenar', 'Little finger muscles', 0xc9594f, [0, 17, 0.6], { faces: 'front' }),
  hand('muscles', 'lumbricals', 'Lumbricals', 0xe08a72, [0, 9, 0.8], { faces: 'front' }),
  hand('muscles', 'dorsal_interossei', 'Dorsal interossei', 0xb8483f, [0, 5, 0.65], { faces: 'back' }),
  hand('muscles', 'palmar_interossei', 'Palmar interossei', 0xc56a5c, [0, 13, 0.7], { faces: 'front' }),

  hand('nerves', 'median', 'Median nerve', 0xffd23f, [0, 9, 0.2], { tube: HAND_NERVE, faces: 'front' }),
  hand('nerves', 'ulnar', 'Ulnar nerve', 0x7fe0a8, [0, 17, 0.45], { tube: HAND_NERVE, faces: 'front' }),
  hand('nerves', 'radial', 'Radial nerve', 0xffa14a, [1, 5, 0.15], { tube: HAND_NERVE, faces: 'back' }),

  hand('tendons', 'superficial_flexor', 'Superficial finger flexor', 0xfff3d6, [9, 10, 0.4], { faces: 'front' }),
  hand('tendons', 'deep_flexor', 'Deep finger flexor', 0xd9c9a0, [7, 8, 0.3], { faces: 'front' }),
  hand('tendons', 'thumb_flexor', 'Thumb flexor', 0xf7dca4, [2, 3, 0.5], { faces: 'front' }),
  hand('tendons', 'extensors', 'Finger extensors', 0xfff3d6, [0, 9, 0.7], { faces: 'back' }),
  hand('tendons', 'thumb_extensors', 'Thumb extensors', 0xf7dca4, [1, 2, 0.6], { faces: 'back' }),
  hand('tendons', 'retinaculum', 'Carpal tunnel roof', 0x9fd8d0, [0, 9, 0.15], { faces: 'front' }),
];

export const fullName = (p: Part, s: Side) => {
  if (!p.paired || p.view === 'hand') return p.name;
  const own = p.one ?? p.name[0].toLowerCase() + p.name.slice(1);
  return `${s === 'L' ? 'Left' : 'Right'} ${own}`;
};
