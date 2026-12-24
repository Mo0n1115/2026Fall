export type Detent = 'folded' | 'mid' | 'full';

/** Where a released panel should rest: the stop nearest to where its speed (px/s, + grows) is taking it. */
export function snapDetent(height: number, velocity: number, points: Record<Detent, number>): Detent {
  const projected = height + velocity * 0.1;
  return (Object.keys(points) as Detent[]).reduce((best, d) => (Math.abs(points[d] - projected) < Math.abs(points[best] - projected) ? d : best));
}

/** Past an end the panel still follows the finger, but less and less. */
export function rubberband(height: number, min: number, max: number): number {
  const soft = (over: number) => (over * max * 0.55) / (max + 0.55 * over);
  return height > max ? max + soft(height - max) : height < min ? min - soft(min - height) : height;
}
