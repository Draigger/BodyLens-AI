import {
  AmbientLight, Bone, BufferGeometry, CatmullRomCurve3, Color, DirectionalLight, Float32BufferAttribute, Matrix4, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, OrthographicCamera, Scene, Skeleton, SkinnedMesh, SRGBColorSpace, TubeGeometry,
  WebGLRenderTarget,
  Uint16BufferAttribute, Vector3, WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import atlas from './atlas.json';
import { BONES, smoothstep, type Fit, type Side, type Weights } from './fit';
import type { View } from './gestures';
import { HAND_BONES } from './hand';
import { fullName, PARTS, type Layer, type Part } from './parts';

interface Item { part: Part; side: Side; mesh: SkinnedMesh<BufferGeometry, MeshStandardMaterial>; anchor: Vector3; anchorWeights: Weights; pick: MeshBasicMaterial; solid: boolean }
export interface Label { key: string; text: string; x: number; y: number; opacity: number }

const DIMMED = 0.12;

function makeRig(names: readonly string[]) {
  const bones = names.map(() => { const b = new Bone(); b.matrixAutoUpdate = b.matrixWorldAutoUpdate = false; return b; });
  return { names, bones, skeleton: new Skeleton(bones, names.map(() => new Matrix4())) };
}

/** Turns a right-hand mesh into a left-hand one, keeping its outside facing out. */
function mirrored(geometry: BufferGeometry) {
  const g = geometry.clone(), idx = g.getIndex()!;
  for (const name of ['position', 'normal']) { const a = g.getAttribute(name); for (let i = 0; i < a.count; i++) a.setX(i, -a.getX(i)); }
  for (let i = 0; i < idx.count; i += 3) { const b = idx.getX(i + 1); idx.setX(i + 1, idx.getX(i + 2)); idx.setX(i + 2, b); }
  return g;
}

export class AnatomyScene {
  view: View = 'body';
  layer: Layer = 'organs';
  /** The part brought forward, or null for the whole layer. */
  focus: string | null = null;
  /** Shows the other layers faintly behind this one, for when there is no body underneath. */
  ghosts = false;
  private scene = new Scene();
  private camera = new OrthographicCamera(0, 1, 1, 0, -5000, 5000);
  private renderer: WebGLRenderer;
  private rigs = { body: makeRig(BONES), hand: makeRig(HAND_BONES) };
  private size = { w: 1, h: 1 };
  private items: Item[] = [];
  private labelSide = new Map<string, Side>();

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
    this.renderer.outputColorSpace = SRGBColorSpace;
    const key = new DirectionalLight(0xffffff, 2.6);
    key.position.set(-0.4, 0.8, 1);
    this.scene.add(new AmbientLight(0xffffff, 1.1), key);
  }

  async load() {
    const gltf = await new GLTFLoader().loadAsync('/anatomy/parts.glb');
    for (const part of PARTS) for (const side of (part.paired ? ['R', 'L'] : ['R']) as Side[]) {
      const hand = part.view === 'hand', flip = hand && side === 'L' ? mirrored : (g: BufferGeometry) => g;
      if (part.tube) {
        const routes = ((hand ? atlas.hand : atlas[side]).paths as Record<string, number[][][]>)[part.id];
        const curves = routes.map((r) => new CatmullRomCurve3(r.map((p) => new Vector3(p[0], p[1], p[2])), false, 'centripetal'));
        const middle = curves[Math.floor(curves.length / 2)];
        this.add(part, side, flip(mergeGeometries(curves.map((c) => new TubeGeometry(c, hand ? 48 : 100, part.tube, hand ? 6 : 8)))), middle.getPointAt(part.layer === 'nerves' ? 0.68 : 0.5));
      } else {
        const name = part.paired && !hand ? `${part.id}_${side.toLowerCase()}` : part.id;
        this.add(part, side, flip((gltf.scene.getObjectByName(name) as Mesh).geometry.clone()));
      }
    }
  }

  private add(part: Part, side: Side, geometry: BufferGeometry, anchor?: Vector3) {
    const rig = this.rigs[part.view], pos = geometry.getAttribute('position'), idx: number[] = [], wts: number[] = [], p = new Vector3();
    for (let i = 0; i < pos.count; i++) {
      const w = part.weights(p.fromBufferAttribute(pos, i), side);
      for (let k = 0; k < 4; k++) { idx.push(w[k] ? rig.names.indexOf(w[k][0]) : 0); wts.push(w[k]?.[1] ?? 0); }
    }
    geometry.setAttribute('skinIndex', new Uint16BufferAttribute(idx, 4));
    geometry.setAttribute('skinWeight', new Float32BufferAttribute(wts, 4));
    geometry.computeBoundingBox();
    const mesh = new SkinnedMesh(geometry, new MeshStandardMaterial({ color: part.color, emissive: part.color, emissiveIntensity: part.tube ? 0.35 : 0, roughness: 0.5, transparent: true }));
    mesh.bind(rig.skeleton, new Matrix4());
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    const own = part.anchor && new Vector3(...part.anchor);
    if (own && part.view === 'hand' && side === 'L') own.x *= -1;
    const at = own ?? anchor ?? geometry.boundingBox!.getCenter(new Vector3());
    this.items.push({ part, side, mesh, anchor: at, anchorWeights: part.weights(at, side),
      pick: new MeshBasicMaterial({ color: new Color().setRGB((this.items.length + 1) / 255, 0, 0) }), solid: false });
  }

  resize(w: number, h: number) {
    // The buffer matches the camera image, so one scene unit is one image pixel.
    this.size = { w, h };
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(w, h, false);
    Object.assign(this.camera, { left: 0, right: w, top: h, bottom: 0 });
    this.camera.updateProjectionMatrix();
  }

  /** Draws one frame. Labels come back in image pixels, y down. */
  draw(fit: Fit | null, width: number, height: number): Label[] {
    const rig = this.rigs[this.view];
    if (fit) rig.names.forEach((name, i) => rig.bones[i].matrixWorld.copy(fit.bones[name]));
    const seen: (Label & { item: Item })[] = [];
    for (const item of this.items) {
      const { part, side, mesh } = item, own = part.layer === this.layer, focused = own && this.focus === part.id;
      item.solid = false;
      let c = fit && part.view === this.view && (own || this.ghosts) && (fit.side ?? side) === side ? fit.confidence[part.region(side)] ?? 0 : 0;
      if (fit && c && part.faces) {
        const toward = new Vector3(0, 0, part.faces === 'front' ? 1 : -1).transformDirection(fit.bones[part.bone(side)]).z;
        // A chosen part shows through the body even when it faces away, so it can always be studied.
        c *= Math.max(focused ? 0.8 : 0, smoothstep(-0.15, 0.3, toward));
      }
      const dim = !own || (this.focus !== null && !focused);
      mesh.visible = c > 0.02;
      if (!mesh.visible || !fit) continue;
      mesh.material.opacity = c * (dim ? DIMMED : part.layer === 'organs' || part.layer === 'muscles' || part.layer === 'bones' ? 0.9 : 1);
      mesh.material.depthWrite = !dim;
      item.solid = own && c >= 0.4;
      if (dim || c < 0.4) continue;
      const at = new Vector3();
      for (const [bone, w] of item.anchorWeights) at.addScaledVector(item.anchor.clone().applyMatrix4(fit.bones[bone]), w);
      if (at.x < 0 || at.x > width || at.y < 0 || at.y > height) continue;
      seen.push({ item, key: part.id + side, text: focused ? fullName(part, side) : part.name, x: at.x, y: height - at.y, opacity: c });
    }
    this.renderer.render(this.scene, this.camera);
    if (this.focus) return seen;
    // For the whole layer, a pair shares one label, kept on the same side while that side is visible.
    return seen.filter(({ item: { part, side } }) => {
      if (!part.paired) return true;
      const kept = this.labelSide.get(part.id);
      if (kept && kept !== side && seen.some((o) => o.item.part === part && o.item.side === kept)) return false;
      this.labelSide.set(part.id, side);
      return true;
    }).filter((l, i, all) => all.findIndex((o) => o.item.part === l.item.part) === i);
  }

  /** The part drawn nearest to an image point (y down), within `reach` pixels, or null. Call after draw(). */
  pick(x: number, y: number, reach: number): string | null {
    const r = Math.round(reach), n = r * 2 + 1, { w, h } = this.size, target = new WebGLRenderTarget(n, n), pixels = new Uint8Array(n * n * 4);
    const worn = this.items.map((i) => ({ i, look: i.mesh.material, shown: i.mesh.visible }));
    for (const { i } of worn) { i.mesh.visible = i.solid; (i.mesh as Mesh).material = i.pick; }
    this.camera.setViewOffset(w, h, Math.round(x) - r, Math.round(y) - r, n, n);
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.camera);
    this.renderer.readRenderTargetPixels(target, 0, 0, n, n, pixels);
    this.renderer.setRenderTarget(null);
    this.camera.clearViewOffset();
    for (const { i, look, shown } of worn) { i.mesh.material = look; i.mesh.visible = shown; }
    target.dispose();
    let best: string | null = null, low = r * r + 1;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const id = pixels[(j * n + i) * 4], d = (i - r) ** 2 + (j - r) ** 2;
      if (id && d < low) { low = d; best = this.items[id - 1].part.id; }
    }
    return best;
  }
}
