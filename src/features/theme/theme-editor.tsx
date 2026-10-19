import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertTriangleIcon,
  ArrowLeftIcon,
  DownloadIcon,
  ImageIcon,
  RotateCcwIcon,
  SaveIcon,
  XIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAppearanceStore } from '@/state/appearance-store';
import {
  COLOR_TOKENS,
  DEFAULT_PALETTES,
  FONT_LABELS,
  RADIUS_PRESETS,
  THEME_FONTS,
  TOKEN_LABELS,
  isHexColor,
  normalizeHex,
  parseTheme,
  type ColorToken,
  type ThemeBrand,
  type ThemeFont,
  type ThemeManifest,
  type ThemeMode,
} from '@/themes';
import { exportThemeFile } from './export-theme';
import { logoFromFile } from './logo-file';
import { ThemePreview } from './theme-preview';

const MODE_LABEL: Record<ThemeMode, string> = { light: 'Modo claro', dark: 'Modo escuro' };

function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-muted-foreground text-xs">{hint}</p>}
    </div>
  );
}

function ColorRow({
  token,
  mode,
  value,
  onChange,
}: {
  token: ColorToken;
  mode: ThemeMode;
  value: string | undefined;
  onChange(value: string | undefined): void;
}) {
  const fallback = DEFAULT_PALETTES[mode][token];
  const [text, setText] = useState(value ?? '');
  useEffect(() => setText(value ?? ''), [value]);
  const id = `cor-${mode}-${token}`;
  return (
    <div className="grid grid-cols-[2.25rem_1fr_6.5rem_2rem] items-center gap-2">
      <input
        type="color"
        aria-label={`${TOKEN_LABELS[token]} (${MODE_LABEL[mode].toLowerCase()})`}
        value={value ?? fallback}
        onChange={(e) => onChange(normalizeHex(e.target.value))}
        className="h-8 w-9 cursor-pointer rounded-md border bg-transparent p-0.5"
      />
      <Label htmlFor={id} className="min-w-0 text-sm font-normal">
        <span className="truncate">{TOKEN_LABELS[token]}</span>
        {!value && <span className="text-muted-foreground ml-1 text-xs">(padrão)</span>}
      </Label>
      <Input
        id={id}
        value={text}
        placeholder={fallback}
        spellCheck={false}
        className="h-8 font-mono text-xs"
        onChange={(e) => {
          setText(e.target.value);
          if (isHexColor(e.target.value)) onChange(normalizeHex(e.target.value));
        }}
        onBlur={() => setText(value ?? '')}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        disabled={!value}
        onClick={() => onChange(undefined)}
        aria-label={`Voltar ${TOKEN_LABELS[token]} ao padrão`}
      >
        <RotateCcwIcon />
      </Button>
    </div>
  );
}

function LogoField({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  value: string | undefined;
  onChange(value: string | undefined): void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      onChange(await logoFromFile(file));
    } catch (e) {
      toast.error('Logo não aceita', { description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      <div className="flex items-center gap-3">
        <div className="bg-muted/50 flex h-14 w-28 shrink-0 items-center justify-center rounded-md border p-1">
          {value ? (
            <img src={value} alt={`Prévia: ${label}`} className="max-h-full max-w-full object-contain" />
          ) : (
            <ImageIcon className="text-muted-foreground size-5" aria-hidden />
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            {value ? 'Trocar imagem' : 'Enviar imagem'}
          </Button>
          {value && (
            <Button type="button" variant="ghost" size="sm" onClick={() => onChange(undefined)}>
              <XIcon /> Remover
            </Button>
          )}
        </div>
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/svg+xml"
          className="hidden"
          aria-label={label}
          onChange={(e) => {
            void pick(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </div>
      <p className="text-muted-foreground text-xs">{hint}</p>
    </div>
  );
}

/** Editor de tema: marca da empresa, cores dos dois modos, cantos e fonte, com prévia ao vivo. */
export function ThemeEditor() {
  const editing = useAppearanceStore((s) => s.editing);
  const { saveTheme, openDialog } = useAppearanceStore();
  const [draft, setDraft] = useState<ThemeManifest | null>(editing);
  const [mode, setMode] = useState<ThemeMode>('light');
  useEffect(() => setDraft(editing), [editing]);

  const check = useMemo(() => (draft ? parseTheme(draft) : null), [draft]);
  if (!draft || !check) return null;

  const update = (patch: Partial<ThemeManifest>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const setBrand = (patch: Partial<ThemeBrand>) => {
    const brand = { ...draft.brand, ...patch };
    for (const k of Object.keys(brand) as (keyof ThemeBrand)[]) if (!brand[k]) delete brand[k];
    update({ brand: Object.keys(brand).length ? brand : undefined });
  };
  const setColor = (token: ColorToken, value: string | undefined) => {
    const palette = { ...draft.colors[mode] };
    if (value) palette[token] = value;
    else delete palette[token];
    update({ colors: { ...draft.colors, [mode]: palette } });
  };

  const save = () => {
    const result = saveTheme(draft);
    if (!result.ok) toast.error('O tema não foi salvo', { description: result.errors.join(' ') });
    else toast.success(`Tema “${result.theme.name}” salvo e em uso`);
  };
  const savedVersion = useAppearanceStore.getState().custom.find((t) => t.id === draft.id);

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_17rem]">
      <div className="grid min-w-0 gap-5">
        <section className="grid gap-3 sm:grid-cols-2" aria-label="Identificação">
          <Field id="tema-nome" label="Nome do tema">
            <Input
              id="tema-nome"
              value={draft.name}
              maxLength={60}
              onChange={(e) => update({ name: e.target.value })}
            />
          </Field>
          <Field id="tema-autor" label="Autor (aparece para quem receber o tema)">
            <Input
              id="tema-autor"
              value={draft.author ?? ''}
              maxLength={80}
              onChange={(e) => update({ author: e.target.value || undefined })}
            />
          </Field>
        </section>

        <section className="grid gap-3 rounded-lg border p-3" aria-label="Marca da empresa">
          <h3 className="text-sm font-semibold">Marca da empresa</h3>
          <Field
            id="tema-empresa"
            label="Nome da empresa"
            hint="Aparece no topo da barra lateral e na aba do navegador."
          >
            <Input
              id="tema-empresa"
              value={draft.brand?.name ?? ''}
              maxLength={60}
              placeholder="Nome da empresa"
              onChange={(e) => setBrand({ name: e.target.value })}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <LogoField
              label="Logo"
              hint="PNG, JPEG, WebP ou SVG. Imagens grandes são reduzidas automaticamente."
              value={draft.brand?.logo}
              onChange={(logo) => setBrand({ logo })}
            />
            <LogoField
              label="Logo para o modo escuro (opcional)"
              hint="Use uma versão clara da logo, se a normal sumir no fundo escuro."
              value={draft.brand?.logoDark}
              onChange={(logoDark) => setBrand({ logoDark })}
            />
          </div>
        </section>

        <section className="grid gap-3 rounded-lg border p-3" aria-label="Cores">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Cores</h3>
            <Tabs value={mode} onValueChange={(v) => setMode(v as ThemeMode)}>
              <TabsList>
                <TabsTrigger value="light">Modo claro</TabsTrigger>
                <TabsTrigger value="dark">Modo escuro</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
          <p className="text-muted-foreground text-xs">
            As cores de alerta (golpe, suspeito, spam) não mudam com o tema, para que um golpe nunca pareça
            normal.
          </p>
          <div className="grid gap-2">
            {COLOR_TOKENS.map((token) => (
              <ColorRow
                key={`${mode}-${token}`}
                token={token}
                mode={mode}
                value={draft.colors[mode][token]}
                onChange={(v) => setColor(token, v)}
              />
            ))}
          </div>
        </section>

        <section className="grid gap-3 sm:grid-cols-2" aria-label="Formas e fonte">
          <Field id="tema-cantos" label="Cantos">
            <Select
              value={String(draft.radius ?? 0.625)}
              onValueChange={(v) => update({ radius: Number(v) })}
            >
              <SelectTrigger id="tema-cantos">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {RADIUS_PRESETS.map((r) => (
                  <SelectItem key={r.value} value={String(r.value)}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field id="tema-fonte" label="Fonte">
            <Select value={draft.font ?? 'geist'} onValueChange={(v) => update({ font: v as ThemeFont })}>
              <SelectTrigger id="tema-fonte">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {THEME_FONTS.map((f) => (
                  <SelectItem key={f} value={f}>
                    {FONT_LABELS[f]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </section>
      </div>

      <aside className="grid content-start gap-3 lg:sticky lg:top-0" aria-label="Prévia">
        <h3 className="text-sm font-semibold">Prévia</h3>
        <ThemePreview theme={draft} mode="light" className="h-28" />
        <ThemePreview theme={draft} mode="dark" className="h-28" />
        {!check.ok && (
          <div
            role="alert"
            className="border-destructive/40 text-destructive grid gap-1 rounded-md border p-2 text-xs"
          >
            {check.errors.map((e) => (
              <p key={e}>{e}</p>
            ))}
          </div>
        )}
        {check.ok && check.warnings.length > 0 && (
          <div className="risk-atencao grid gap-1 rounded-md bg-(--cs) p-2 text-xs text-(--ci)" role="status">
            {check.warnings.map((w) => (
              <p key={w} className="flex gap-1">
                <AlertTriangleIcon className="mt-0.5 size-3 shrink-0" aria-hidden /> {w}
              </p>
            ))}
          </div>
        )}
        <div className="grid gap-2">
          <Button onClick={save} disabled={!check.ok}>
            <SaveIcon /> Salvar e usar
          </Button>
          <Button
            variant="outline"
            disabled={!savedVersion}
            onClick={() => savedVersion && exportThemeFile(savedVersion)}
          >
            <DownloadIcon /> Exportar arquivo
          </Button>
          <Button variant="ghost" onClick={() => openDialog('temas')}>
            <ArrowLeftIcon /> Voltar aos temas
          </Button>
        </div>
      </aside>
    </div>
  );
}
