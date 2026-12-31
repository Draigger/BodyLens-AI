import again from '@phosphor-icons/core/assets/bold/arrow-counter-clockwise-bold.svg?raw';
import camera from '@phosphor-icons/core/assets/bold/camera-bold.svg?raw';
import cameraOff from '@phosphor-icons/core/assets/bold/camera-slash-bold.svg?raw';
import close from '@phosphor-icons/core/assets/bold/x-bold.svg?raw';
import fist from '@phosphor-icons/core/assets/bold/hand-fist-bold.svg?raw';
import flip from '@phosphor-icons/core/assets/bold/camera-rotate-bold.svg?raw';
import help from '@phosphor-icons/core/assets/bold/info-bold.svg?raw';
import image from '@phosphor-icons/core/assets/bold/image-bold.svg?raw';
import list from '@phosphor-icons/core/assets/bold/list-bullets-bold.svg?raw';
import next from '@phosphor-icons/core/assets/bold/caret-right-bold.svg?raw';
import palm from '@phosphor-icons/core/assets/bold/hand-palm-bold.svg?raw';
import point from '@phosphor-icons/core/assets/bold/hand-pointing-bold.svg?raw';
import previous from '@phosphor-icons/core/assets/bold/caret-left-bold.svg?raw';
import stop from '@phosphor-icons/core/assets/bold/stop-bold.svg?raw';
import thumb from '@phosphor-icons/core/assets/bold/thumbs-up-bold.svg?raw';
import voiceOff from '@phosphor-icons/core/assets/bold/speaker-slash-bold.svg?raw';
import voiceOn from '@phosphor-icons/core/assets/bold/speaker-high-bold.svg?raw';

const ICONS = { again, camera, cameraOff, close, fist, flip, help, image, list, next, palm, point, previous, stop, thumb, voiceOff, voiceOn };
export type Icon = keyof typeof ICONS;

/** Fills an element marked data-icon. The words beside it, or the button's label, say what it means. */
export function setIcon(el: HTMLElement, name: Icon) {
  if (el.dataset.drawn === name) return;
  el.dataset.drawn = name;
  el.innerHTML = ICONS[name];
  el.setAttribute('aria-hidden', 'true');
}
export const drawIcons = () => document.querySelectorAll<HTMLElement>('[data-icon]').forEach((el) => setIcon(el, el.dataset.icon as Icon));
