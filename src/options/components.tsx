import { useId, useState, type KeyboardEvent } from 'react';
import { addChip } from './mapping';

export function ChipInput({ label, values, onChange, placeholder }: { label: string; values: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  const id = useId();
  const [text, setText] = useState('');
  const commit = () => { if (text.trim()) onChange(addChip(values, text)); setText(''); };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); commit(); }
    else if (e.key === 'Backspace' && !text && values.length) onChange(values.slice(0, -1));
  };
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      <div className="chips" role="list" aria-label={`${label} values`}>
        {values.map((v) => (
          <span className="chip" role="listitem" key={v}>{v}
            <button type="button" aria-label={`Remove ${v}`} onClick={() => onChange(values.filter((x) => x !== v))}>×</button>
          </span>
        ))}
      </div>
      <input id={id} type="text" value={text} placeholder={placeholder ?? 'Type and press Enter'} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} onBlur={commit} />
    </div>
  );
}

export function NumberField({ label, value, onChange, min, step }: { label: string; value: number | null; onChange: (v: number | null) => void; min?: number; step?: number }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      <input id={id} type="number" min={min} step={step} value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} />
    </div>
  );
}

export function TextField({ label, value, onChange, multiline }: { label: string; value: string; onChange: (v: string) => void; multiline?: boolean }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      {multiline ? <textarea id={id} value={value} onChange={(e) => onChange(e.target.value)} /> : <input id={id} type="text" value={value} onChange={(e) => onChange(e.target.value)} />}
    </div>
  );
}
