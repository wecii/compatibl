// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ChipInput } from '../../src/options/components';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Harness({ onVals }: { onVals: (v: string[]) => void }) {
  const [v, setV] = useState<string[]>(['Go']);
  return <ChipInput label="Skills" values={v} onChange={(n) => { setV(n); onVals(n); }} />;
}

describe('ChipInput', () => {
  it('adds on Enter, removes via button, dedupes', async () => {
    let last: string[] = [];
    const el = document.createElement('div'); document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(<Harness onVals={(v) => (last = v)} />); });
    const input = el.querySelector('input')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    const type = async (t: string) => {
      await act(async () => { setter.call(input, t); input.dispatchEvent(new Event('input', { bubbles: true })); });
      await act(async () => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    };
    await type('Rust'); expect(last).toEqual(['Go', 'Rust']);
    await type('go'); expect(last).toEqual(['Go', 'Rust']);
    await act(async () => { (el.querySelector('button[aria-label="Remove Go"]') as HTMLButtonElement).click(); });
    expect(last).toEqual(['Rust']);
    expect(el.querySelectorAll('[role=listitem]').length).toBe(1);
    root.unmount();
  });
});
