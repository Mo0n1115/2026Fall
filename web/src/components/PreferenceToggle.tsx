export type Preference = 'comfort' | 'fast';

export function PreferenceToggle({ value, onChange }: { value: Preference; onChange(p: Preference): void }) {
  return (
    <div className="segmented" role="radiogroup" aria-label="이동 성향">
      {(['comfort', 'fast'] as const).map((p) => (
        <button key={p} type="button" role="radio" aria-checked={value === p} className={value === p ? `on ${p}` : ''} onClick={() => onChange(p)}>
          {p === 'comfort' ? '편하게' : '빠르게'}
        </button>
      ))}
    </div>
  );
}
