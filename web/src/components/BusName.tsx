/** Route number with its kind (as on Seoul's buses) and a low-floor mark. Nothing is shown when unknown. */
export const KIND_COLOR: Record<string, string> = { 간선: '#0061a8', 지선: '#2f7d32', 순환: '#8a6500', 광역: '#c4151c', 마을: '#2f7d32', 공항: '#7a5c36', 심야: '#1a237e' };

export function BusName({ route, kind, lowFloor }: { route: string; kind?: string | null; lowFloor?: boolean }) {
  return (
    <>
      <b className="bus-badge" style={{ background: (kind && KIND_COLOR[kind]) || 'var(--muted)' }}>
        {kind ? `${kind} ` : ''}
        {route}번
      </b>
      {lowFloor && <span className="low-floor"> 저상</span>}
    </>
  );
}
