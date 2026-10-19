import { useCallback, useId, useRef, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface Props {
  /** `horizontal`: painéis lado a lado (divisória vertical). `vertical`: um embaixo do outro. */
  orientation: 'horizontal' | 'vertical';
  first: ReactNode;
  second: ReactNode;
  /** Tamanho do primeiro painel: px (horizontal) ou % (vertical). */
  size: number;
  min: number;
  max: number;
  defaultSize: number;
  onResize(size: number): void;
  /** Nome da divisória para leitores de tela. */
  label: string;
  className?: string;
}

const STEP = { horizontal: 16, vertical: 2 } as const;

/**
 * Divisória arrastável entre dois painéis (PLT-02), no padrão "window splitter" do WAI-ARIA:
 * mouse, toque e teclado (setas, Shift + setas, Home, End; Enter volta ao tamanho padrão).
 */
export function ResizableSplit({
  orientation,
  first,
  second,
  size,
  min,
  max,
  defaultSize,
  onResize,
  label,
  className,
}: Props) {
  const container = useRef<HTMLDivElement>(null);
  const firstId = useId();
  const horizontal = orientation === 'horizontal';
  const clamp = useCallback((v: number) => Math.min(max, Math.max(min, v)), [min, max]);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture?.(e.pointerId);
    const start = horizontal ? e.clientX : e.clientY;
    const startSize = size;
    const total = (horizontal ? container.current?.clientWidth : container.current?.clientHeight) || 1;
    const move = (ev: PointerEvent) => {
      const delta = (horizontal ? ev.clientX : ev.clientY) - start;
      onResize(clamp(horizontal ? startSize + delta : startSize + (delta / total) * 100));
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = STEP[orientation] * (e.shiftKey ? 4 : 1);
    const back = horizontal ? 'ArrowLeft' : 'ArrowUp';
    const forward = horizontal ? 'ArrowRight' : 'ArrowDown';
    let next: number | null = null;
    if (e.key === back) next = size - step;
    else if (e.key === forward) next = size + step;
    else if (e.key === 'Home') next = min;
    else if (e.key === 'End') next = max;
    else if (e.key === 'Enter') next = defaultSize;
    if (next === null) return;
    e.preventDefault();
    onResize(clamp(next));
  };

  const unit = horizontal ? 'px' : '%';
  return (
    <div
      ref={container}
      className={cn('flex min-h-0 min-w-0', horizontal ? 'flex-row' : 'flex-col', className)}
    >
      <div
        id={firstId}
        className="flex min-h-0 min-w-0 shrink-0 flex-col"
        style={horizontal ? { width: `${size}px` } : { height: `${size}%` }}
      >
        {first}
      </div>
      <div
        role="separator"
        tabIndex={0}
        aria-label={label}
        aria-controls={firstId}
        aria-orientation={horizontal ? 'vertical' : 'horizontal'}
        aria-valuenow={Math.round(size)}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuetext={`${Math.round(size)}${unit}`}
        title="Arraste para ajustar · duplo clique volta ao padrão"
        onPointerDown={onPointerDown}
        onKeyDown={onKeyDown}
        onDoubleClick={() => onResize(defaultSize)}
        className={cn(
          'group focus-visible:ring-ring relative flex shrink-0 touch-none items-center justify-center outline-none select-none focus-visible:ring-2',
          horizontal ? 'w-3 cursor-col-resize' : 'h-3 cursor-row-resize',
        )}
      >
        <span
          className={cn(
            'bg-border group-hover:bg-primary/60 group-focus-visible:bg-primary rounded-full transition-colors',
            horizontal ? 'h-10 w-1' : 'h-1 w-10',
          )}
        />
      </div>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">{second}</div>
    </div>
  );
}
