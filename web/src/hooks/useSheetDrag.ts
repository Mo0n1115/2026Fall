import { animate, type AnimationPlaybackControls } from 'motion';
import { useRef, type MouseEvent, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { reducedMotion } from '../components/mapTypes';
import { rubberband, snapDetent, type Detent } from '../components/sheetSnap';

/** Movement before a press counts as a drag rather than a tap. */
const SLOP = 6;

interface Drag {
  id: number;
  y: number;
  height: number;
  moved: boolean;
  points: Record<Detent, number>;
  samples: { y: number; t: number }[];
}

/**
 * Drag the panel by its header (phones only). It follows the finger, can be caught while settling, and
 * rests folded, half open or fully open. The map is framed again only once the panel has stopped.
 */
export function useSheetDrag(sheet: RefObject<HTMLElement>, setDetent: (d: Detent) => void) {
  const drag = useRef<Drag | null>(null);
  const spring = useRef<AnimationPlaybackControls>();
  const dragged = useRef(false);

  const measure = (el: HTMLElement, head: HTMLElement): Record<Detent, number> => {
    const body = el.querySelector<HTMLElement>('.sheet-body')!;
    const was = { height: el.style.height, detent: el.dataset.detent, hidden: body.hidden, dragging: el.dataset.dragging };
    // While dragging the height limit is lifted; it has to apply to measure the half-open height.
    delete el.dataset.dragging;
    el.style.height = '';
    el.dataset.detent = 'mid';
    body.hidden = false;
    const mid = el.offsetHeight;
    el.style.height = was.height;
    el.dataset.detent = was.detent;
    body.hidden = was.hidden;
    if (was.dragging) el.dataset.dragging = was.dragging;
    const top = parseFloat(el.parentElement!.style.getPropertyValue('--top-h')) || 0;
    return { folded: head.offsetHeight + (el.querySelector<HTMLElement>('.sheet-tabs')?.offsetHeight ?? 0), mid, full: Math.max(mid, window.innerHeight - top - 8) };
  };

  const finish = (el: HTMLElement, to: Detent) => {
    spring.current = undefined;
    flushSync(() => setDetent(to));
    el.style.height = '';
    delete el.dataset.dragging;
    delete el.parentElement!.dataset.dragging;
    window.dispatchEvent(new Event('resize'));
  };

  const release = (e: PointerEvent) => {
    const d = drag.current;
    const el = sheet.current;
    drag.current = null;
    if (!d || !el) return;
    if (!d.moved) {
      // A tap that caught a settling panel: let it come to rest where it is nearest.
      if (el.dataset.dragging) finish(el, snapDetent(el.offsetHeight, 0, d.points));
      return;
    }
    dragged.current = true;
    window.setTimeout(() => (dragged.current = false), 0);
    const first = d.samples[0]!;
    const span = (e.timeStamp - first.t) / 1000;
    const velocity = span > 0 ? (first.y - e.clientY) / span : 0;
    settle(el, snapDetent(el.offsetHeight, velocity, d.points), d.points, velocity);
  };

  const settle = (el: HTMLElement, to: Detent, points: Record<Detent, number>, velocity: number) => {
    if (reducedMotion()) return finish(el, to);
    // The spring starts at the finger's speed; it bounces a little only when thrown.
    spring.current = animate(el.offsetHeight, points[to], {
      type: 'spring',
      bounce: Math.abs(velocity) > 500 ? 0.15 : 0,
      duration: 0.35,
      velocity,
      onUpdate: (h) => (el.style.height = `${h}px`),
      onComplete: () => finish(el, to),
    });
  };

  const move = (e: PointerEvent) => {
    const d = drag.current;
    const el = sheet.current;
    if (!d || !el || e.pointerId !== d.id) return;
    const dy = d.y - e.clientY;
    if (!d.moved) {
      if (Math.abs(dy) < SLOP) return;
      d.moved = true;
      el.dataset.dragging = '1';
      el.parentElement!.dataset.dragging = '1';
      el.style.height = `${d.height}px`;
      if (el.dataset.detent === 'folded') setDetent('mid');
    }
    d.samples.push({ y: e.clientY, t: e.timeStamp });
    while (d.samples.length > 2 && e.timeStamp - d.samples[0]!.t > 100) d.samples.shift();
    el.style.height = `${rubberband(d.height + dy, d.points.folded, d.points.full)}px`;
  };

  /** Folds or opens the panel with the same motion as a drag; it can be caught on the way. */
  const go = (to: Detent) => {
    const el = sheet.current;
    if (!el || window.matchMedia('(min-width: 900px)').matches) return setDetent(to);
    const height = el.offsetHeight;
    spring.current?.stop();
    const points = measure(el, el.querySelector<HTMLElement>('.sheet-top')!);
    el.dataset.dragging = '1';
    el.parentElement!.dataset.dragging = '1';
    el.style.height = `${height}px`;
    if (el.dataset.detent === 'folded') flushSync(() => setDetent('mid'));
    settle(el, to, points, 0);
  };

  const handlers = {
    onPointerDown(e: ReactPointerEvent<HTMLElement>) {
      const el = sheet.current;
      if (!el || e.button !== 0 || drag.current || window.matchMedia('(min-width: 900px)').matches) return;
      // Start from what is on screen now, so a settling panel can be caught.
      const height = el.offsetHeight;
      spring.current?.stop();
      if (el.dataset.dragging) el.style.height = `${height}px`;
      drag.current = { id: e.pointerId, y: e.clientY, height, moved: false, points: measure(el, e.currentTarget), samples: [{ y: e.clientY, t: e.timeStamp }] };
      // The finger soon leaves the thin header, so the rest is followed on the window.
      // (Capturing the pointer instead would take the tap away from the fold button.)
      const end = (up: PointerEvent) => {
        if (up.pointerId !== e.pointerId) return;
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', end);
        window.removeEventListener('pointercancel', end);
        release(up);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);
    },
    onClickCapture(e: MouseEvent) {
      if (dragged.current) {
        e.stopPropagation();
        e.preventDefault();
      }
    },
  };
  return { handlers, go };
}
