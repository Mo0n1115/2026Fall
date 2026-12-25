import { isTransit } from '../domain/types';
import { lineColor } from './LegBar';
import { useEffect, useRef } from 'react';
import type { LatLng } from '../domain/types';
import { toKakao, type Kakao } from '../map/kakao';
import { mins } from './format';
import { badgePoint, clampPad, css, frameKey, framePoints, reducedMotion, routeColor, shouldFit, type MapProps } from './mapTypes';
import { signalMarkers } from '../data/realtime/signals';
import { pathPieces } from '../domain/walk';

/** Remove previously drawn overlays from the map. */
const clear = (items: Kakao[]) => items.splice(0).forEach((o) => o.setMap(null));

function dot(className: string): HTMLElement {
  const el = document.createElement('span');
  el.className = `kmap-dot ${className}`;
  return el;
}

/**
 * Kakao Maps implementation of the map. The map container stops at the top of the bottom
 * sheet on small screens so that the Kakao logo and copyright stay visible.
 */
export function KakaoMapView({ kakao, ...p }: MapProps & { kakao: Kakao }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<Kakao>(null);
  const drawn = useRef<Kakao[]>([]);
  const me = useRef<{ dot: Kakao; circle: Kakao } | null>(null);
  const latest = useRef(p);
  latest.current = p;
  const framed = useRef({ key: '', touched: false });
  const zoomedToMe = useRef(false);
  const ll = (pt: LatLng) => toKakao(kakao, pt);

  // Create the map once.
  useEffect(() => {
    const m = new kakao.maps.Map(el.current, { center: ll([37.5665, 126.978]), level: 7 });
    m.addControl(new kakao.maps.ZoomControl(), kakao.maps.ControlPosition.RIGHT);
    kakao.maps.event.addListener(m, 'dragstart', () => latest.current.onFollowChange(false));
    map.current = m;
    // The user's own drag, pinch or wheel: from then on a resized panel must not move their map.
    const touched = () => (framed.current.touched = true);
    const box = el.current!;
    box.addEventListener('pointerdown', touched, true);
    box.addEventListener('wheel', touched, { capture: true, passive: true });
    const ro = new ResizeObserver(() => m.relayout());
    ro.observe(el.current!);
    return () => {
      ro.disconnect();
      box.removeEventListener('pointerdown', touched, true);
      box.removeEventListener('wheel', touched, true);
      clear(drawn.current);
      map.current = null;
    };
  }, [kakao]);

  // Routes, badges, transfer nodes and endpoints.
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    clear(drawn.current);
    const add = (o: Kakao) => {
      o.setMap(m);
      drawn.current.push(o);
      return o;
    };
    const ordered = [...p.routes].sort((a, b) => Number(a.id === p.selectedId) - Number(b.id === p.selectedId));
    for (const r of ordered) {
      const isSel = r.id === p.selectedId;
      const color = routeColor(p, r);
      r.legs.forEach((leg, i) => {
        const dim = isSel && p.focusLeg !== null && p.focusLeg !== i;
        // Walks are drawn for the chosen route only, and not as a straight line while its path loads.
        if (leg.mode === 'WALK' && (!isSel || p.walkPending)) return;
        for (const piece of leg.mode === 'WALK' ? pathPieces(leg.path, p.crossings) : (leg.shape ?? [leg.path])) {
          // A white edge keeps the chosen line readable over roads of any colour.
          if (isSel && !dim && leg.mode !== 'WALK')
            add(new kakao.maps.Polyline({ path: piece.map(ll), strokeWeight: 13, strokeColor: '#ffffff', strokeOpacity: 1, zIndex: 1 }));
          const line = add(
            new kakao.maps.Polyline({
              path: piece.map(ll),
              strokeWeight: isSel ? (leg.mode === 'WALK' ? 5 : 8) : 5,
              // While guiding, each ride takes the colour of its line or bus kind.
              strokeColor: (isSel && p.focusLeg !== null && lineColor(leg)) || color,
              strokeOpacity: isSel ? (dim ? 0.35 : 1) : 0.5,
              strokeStyle: leg.mode === 'WALK' ? 'shortdot' : 'solid',
              zIndex: isSel ? 2 : 1,
            }),
          );
          kakao.maps.event.addListener(line, 'click', () => latest.current.onSelect(r.id));
        }
      });
    }
    if (p.focusLeg === null)
      for (const r of p.routes.filter((x) => p.roles.has(x.id))) {
        const role = p.roles.get(r.id)!;
        const isSel = r.id === p.selectedId;
        const badge = document.createElement('button');
        badge.type = 'button';
        badge.className = `time-badge kmap ${role} ${isSel ? 'on' : ''}`;
        badge.innerHTML = `<b>${mins(r.duration)}분</b>${role === 'fast' ? '빠르게' : '편하게'}`;
        badge.setAttribute('aria-label', `${role === 'fast' ? '가장 빠르게' : '편하게'} ${mins(r.duration)}분 경로 선택`);
        badge.addEventListener('click', () => latest.current.onSelect(r.id));
        add(new kakao.maps.CustomOverlay({ position: ll(badgePoint(r)), content: badge, xAnchor: 0.5, yAnchor: 0.5, zIndex: isSel ? 5 : 4, clickable: true }));
      }
    const selected = p.routes.find((r) => r.id === p.selectedId);
    if (selected) {
      const color = routeColor(p, selected);
      // Every stop and station the ride goes through, under the other markers.
      for (const leg of selected.legs)
        if (isTransit(leg))
          for (const stop of leg.stopList ?? [])
            add(new kakao.maps.CustomOverlay({ position: ll(stop.position), content: dot('stop'), xAnchor: 0.5, yAnchor: 0.5, zIndex: 2 }));
      for (const leg of selected.legs.slice(1)) {
        const node = dot('node');
        node.style.borderColor = color;
        add(new kakao.maps.CustomOverlay({ position: ll(leg.from.position), content: node, xAnchor: 0.5, yAnchor: 0.5, zIndex: 3 }));
      }
    }
    for (const via of p.vias ?? [])
      add(new kakao.maps.CustomOverlay({ position: ll(via.position), content: dot('via'), xAnchor: 0.5, yAnchor: 0.5, zIndex: 6 }));
    if (p.origin) add(new kakao.maps.CustomOverlay({ position: ll(p.origin.position), content: dot('origin'), xAnchor: 0.5, yAnchor: 0.5, zIndex: 6 }));
    if (p.destination)
      add(new kakao.maps.CustomOverlay({ position: ll(p.destination.position), content: dot('dest'), xAnchor: 0.5, yAnchor: 0.5, zIndex: 6 }));
  }, [p.routes, p.selectedId, p.roles, p.focusLeg, p.origin, p.destination, p.vias, p.crossings, p.walkPending]);

  // Nearby pedestrian signals: one overlay per intersection, its text refreshed every tick.
  const sigDrawn = useRef<Map<string, { overlay: Kakao; el: HTMLElement }>>(new Map());
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const list = signalMarkers(p.signals, p.walkPending ? [] : (p.signalCrossings ?? []));
    const keep = new Set(list.map((s) => s.key));
    for (const [key, o] of sigDrawn.current) if (!keep.has(key)) (o.overlay.setMap(null), sigDrawn.current.delete(key));
    for (const s of list) {
      let o = sigDrawn.current.get(s.key);
      if (!o) {
        const el = document.createElement('div');
        // A crosswalk marker has no size: its dot and time place themselves around the point.
        o = { el, overlay: new kakao.maps.CustomOverlay({ position: ll(s.position), content: el, xAnchor: 0.5, yAnchor: s.onCrosswalk ? 0.5 : 1.15, zIndex: s.onCrosswalk ? 9 : 8 }) };
        o.overlay.setMap(m);
        sigDrawn.current.set(s.key, o);
      }
      o.el.innerHTML = s.html;
    }
  }, [p.signals, p.signalCrossings, p.walkPending]);

  // Current location.
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    if (!p.fix) {
      me.current?.dot.setMap(null);
      me.current?.circle.setMap(null);
      me.current = null;
      return;
    }
    const pos = ll(p.fix.position);
    if (!me.current) {
      const fast = css('--fast') || '#2563eb';
      me.current = {
        circle: new kakao.maps.Circle({ center: pos, radius: p.fix.accuracy, strokeWeight: 1, strokeColor: fast, strokeOpacity: 0.6, fillColor: fast, fillOpacity: 0.12 }),
        dot: new kakao.maps.CustomOverlay({ position: pos, content: dot('me'), xAnchor: 0.5, yAnchor: 0.5, zIndex: 7 }),
      };
      me.current.circle.setMap(m);
      me.current.dot.setMap(m);
    } else {
      me.current.circle.setPosition(pos);
      me.current.circle.setRadius(p.fix.accuracy);
      me.current.dot.setPosition(pos);
    }
  }, [p.fix]);

  // Frame the selection (not while following the user).
  useEffect(() => {
    const m = map.current;
    if (!m || !shouldFit(framed.current, frameKey(p), p.follow)) return;
    m.relayout();
    const pts = framePoints(p);
    if (!pts.length) return;
    const bounds = new kakao.maps.LatLngBounds();
    pts.forEach((pt) => bounds.extend(ll(pt)));
    const { top, right, left } = p.insets;
    const { clientWidth: w, clientHeight: h } = el.current!;
    m.setBounds(bounds, clampPad(top + 24, h), clampPad(right + 24, w), 24, left + 24);
  }, [frameKey(p), p.follow, p.insets.top, p.insets.right, p.insets.bottom, p.insets.left]);

  useEffect(() => {
    const m = map.current;
    if (!p.follow) zoomedToMe.current = false;
    if (!m || !p.follow || !p.fix) return;
    // Zoom in once when following starts; afterwards only move, so a pinch is not undone.
    if (!zoomedToMe.current && m.getLevel() > 4) m.setLevel(4);
    zoomedToMe.current = true;
    if (reducedMotion()) m.setCenter(ll(p.fix.position));
    else m.panTo(ll(p.fix.position));
  }, [p.follow, p.fix]);

  // The sheet covers the bottom on phones: end the map at its top edge so the Kakao logo and
  // copyright stay visible (insets.bottom is 0 on desktop).
  return <div ref={el} className="map kakao-map" style={{ bottom: Math.max(0, p.insets.bottom) }} />;
}
