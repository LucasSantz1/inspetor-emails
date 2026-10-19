import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { findLookalike } from '@/core';
import { DomainCompare } from './email-reader';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('destaque da letra trocada (SEG-02)', () => {
  it('marca só o trecho trocado e mostra o domínio verdadeiro', () => {
    const m = findLookalike('rnercadolivre.com.br', ['mercadolivre.com.br'])!;
    const host = document.createElement('div');
    const root = createRoot(host);
    act(() => root.render(<DomainCompare highlight={m} />));
    const marks = [...host.querySelectorAll('mark')].map((e) => e.textContent);
    expect(marks).toEqual(['rn']);
    expect(host.querySelector('mark')?.getAttribute('title')).toBe('No verdadeiro: «m»');
    expect(host.textContent).toContain('Verdadeiro');
    expect(host.textContent).toContain('mercadolivre.com.br');
    act(() => root.unmount());
  });
});
