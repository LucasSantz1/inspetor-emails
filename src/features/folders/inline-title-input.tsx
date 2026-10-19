import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

interface InlineTitleInputProps {
  initial: string;
  onSubmit(title: string): void;
  onCancel(): void;
  className?: string;
  'aria-label'?: string;
}

/** Campo de edição de título: Enter salva, Esc cancela, perder o foco salva. */
export function InlineTitleInput({ initial, onSubmit, onCancel, className, ...rest }: InlineTitleInputProps) {
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);

  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);

  const finish = (save: boolean) => {
    if (done.current) return;
    done.current = true;
    const trimmed = value.trim();
    if (save && trimmed && trimmed !== initial) onSubmit(trimmed);
    else onCancel();
  };

  return (
    <input
      ref={ref}
      value={value}
      maxLength={120}
      aria-label={rest['aria-label'] ?? 'Título da pasta'}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') finish(true);
        if (e.key === 'Escape') finish(false);
      }}
      className={cn(
        'border-ring bg-background ring-ring/30 w-full min-w-0 rounded-md border px-2 py-1 text-sm ring-[3px] outline-none',
        className,
      )}
    />
  );
}
