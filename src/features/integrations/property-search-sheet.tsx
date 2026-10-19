import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  BedDoubleIcon,
  CopyIcon,
  ExternalLinkIcon,
  HomeIcon,
  Loader2Icon,
  MapPinIcon,
  PlusIcon,
  SearchIcon,
  TriangleAlertIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { copyToClipboard } from '@/lib/clipboard';
import { safeExternalUrl } from '@/lib/safe-url';
import { featuresLine, insertAt, placeLine, priceLine, propertyText } from '@/services/crm/property-text';
import type { PropertyQuery } from '@/shared/crm-providers';
import { useAccountsStore } from '@/state/accounts-store';
import {
  capableOf,
  useIntegrationsStore,
  type PropertyHit,
  type PropertyLookup,
} from '@/state/integrations-store';

const ALL = 'todas';

function PropertyCard({
  hit,
  showSource,
  actionLabel,
  onPick,
}: {
  hit: PropertyHit;
  showSource: boolean;
  actionLabel: string | null;
  onPick(): void;
}) {
  const p = hit.property;
  const [imageOk, setImageOk] = useState(!!p.photo);
  const features = featuresLine(p);
  const place = placeLine(p);
  return (
    <li className="bg-card overflow-hidden rounded-lg border">
      <div className="flex gap-3 p-3">
        <div className="bg-muted flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-md">
          {safeExternalUrl(p.photo) && imageOk ? (
            <img
              src={safeExternalUrl(p.photo)}
              alt=""
              loading="lazy"
              referrerPolicy="no-referrer"
              className="size-full object-cover"
              onError={() => setImageOk(false)}
            />
          ) : (
            <HomeIcon className="text-muted-foreground size-6" aria-hidden />
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="line-clamp-2 text-sm leading-snug font-medium">{p.title}</p>
          <p className="text-sm font-semibold tabular-nums">{priceLine(p)}</p>
          {features && (
            <p className="text-muted-foreground flex items-center gap-1 text-xs">
              <BedDoubleIcon className="size-3 shrink-0" aria-hidden /> {features}
            </p>
          )}
          <p className="text-muted-foreground flex items-center gap-1 text-xs">
            <MapPinIcon className="size-3 shrink-0" aria-hidden />
            <span className="truncate">{[place, `Cód. ${p.code}`].filter(Boolean).join(' · ')}</span>
          </p>
          {showSource && <p className="text-muted-foreground/80 text-[11px]">{hit.integration.label}</p>}
        </div>
      </div>
      <div className="bg-muted/40 flex flex-wrap gap-1.5 border-t px-3 py-2">
        {actionLabel && (
          <Button size="sm" onClick={onPick}>
            <PlusIcon /> {actionLabel}
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          onClick={() => copyToClipboard(propertyText(p), 'Dados do imóvel copiados')}
        >
          <CopyIcon /> Copiar texto
        </Button>
        {safeExternalUrl(p.url) && (
          <Button size="sm" variant="ghost" asChild>
            <a href={safeExternalUrl(p.url)} target="_blank" rel="noreferrer noopener">
              Abrir <ExternalLinkIcon />
            </a>
          </Button>
        )}
      </div>
    </li>
  );
}

/**
 * Painel lateral de busca de imóveis nos CRMs conectados. Abre a partir do e-mail
 * (“responder com este imóvel”) ou da janela de escrita (“inserir imóvel”).
 */
export function PropertySearchSheet() {
  const {
    propertyTarget: target,
    closePropertySearch,
    searchProperties,
    integrations,
    openDialog,
  } = useIntegrationsStore();
  const updateComposer = useAccountsStore((s) => s.updateComposer);
  const sources = capableOf(integrations, 'properties');

  const [text, setText] = useState('');
  const [purpose, setPurpose] = useState<NonNullable<PropertyQuery['purpose']>>('qualquer');
  const [bedrooms, setBedrooms] = useState('0');
  const [maxPrice, setMaxPrice] = useState('');
  const [source, setSource] = useState(ALL);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<PropertyLookup | null>(null);
  const textRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (target) setTimeout(() => textRef.current?.focus(), 50);
  }, [target]);

  const run = async () => {
    setLoading(true);
    try {
      const price = Number(maxPrice.replace(/\D/g, ''));
      setResult(
        await searchProperties(
          {
            text: text.trim(),
            purpose,
            minBedrooms: Number(bedrooms) || undefined,
            maxPrice: price > 0 ? price : undefined,
            limit: 20,
          },
          source === ALL ? undefined : source,
        ),
      );
    } finally {
      setLoading(false);
    }
  };

  const pick = (hit: PropertyHit) => {
    if (!target) return;
    const block = propertyText(hit.property);
    if (target.kind === 'insert') {
      const draft = useAccountsStore.getState().composer;
      if (draft) {
        const body = insertAt(draft.body, block, target.cursor);
        updateComposer({ body });
        // Próximo imóvel entra logo depois deste.
        const nextCursor = body.indexOf(block) + block.length;
        useIntegrationsStore.setState({ propertyTarget: { kind: 'insert', cursor: nextCursor } });
        toast.success('Imóvel inserido na mensagem');
      }
    } else if (target.kind === 'reply') {
      target.onPick(block);
      closePropertySearch();
    }
  };

  const actionLabel = !target
    ? null
    : target.kind === 'insert'
      ? 'Inserir'
      : target.kind === 'reply'
        ? target.label
        : null;

  return (
    <Sheet open={!!target} onOpenChange={(o) => !o && closePropertySearch()}>
      <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-lg">
        <div className="space-y-1 border-b p-4 pr-10">
          <SheetTitle className="flex items-center gap-2">
            <HomeIcon className="size-4" /> Buscar imóvel
          </SheetTitle>
          <SheetDescription>
            {sources.length
              ? `Em ${sources.map((s) => s.label).join(', ')}.`
              : 'Nenhum CRM com imóveis conectado.'}
          </SheetDescription>
        </div>

        {!sources.length ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm">
            <p className="text-muted-foreground">
              Conecte um CRM com catálogo de imóveis (ou o XML dos portais) para buscar aqui.
            </p>
            <Button
              onClick={() => {
                closePropertySearch();
                openDialog({ kind: 'new', provider: 'feed-xml' });
              }}
            >
              Conectar CRM
            </Button>
          </div>
        ) : (
          <>
            <form
              className="grid grid-cols-2 gap-2 border-b p-4"
              onSubmit={(e) => {
                e.preventDefault();
                void run();
              }}
            >
              <div className="relative col-span-2">
                <SearchIcon className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
                <Input
                  ref={textRef}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Código, bairro, cidade ou tipo"
                  aria-label="Código, bairro, cidade ou tipo"
                  className="pl-8"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ps-purpose" className="text-xs">
                  Finalidade
                </Label>
                <Select value={purpose} onValueChange={(v) => setPurpose(v as typeof purpose)}>
                  <SelectTrigger id="ps-purpose" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="qualquer">Venda ou aluguel</SelectItem>
                    <SelectItem value="venda">Venda</SelectItem>
                    <SelectItem value="aluguel">Aluguel</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="ps-bedrooms" className="text-xs">
                  Dormitórios
                </Label>
                <Select value={bedrooms} onValueChange={setBedrooms}>
                  <SelectTrigger id="ps-bedrooms" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="0">Qualquer</SelectItem>
                    {[1, 2, 3, 4].map((n) => (
                      <SelectItem key={n} value={String(n)}>
                        {n}+
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="ps-price" className="text-xs">
                  Preço até (R$)
                </Label>
                <Input
                  id="ps-price"
                  inputMode="numeric"
                  value={maxPrice}
                  onChange={(e) => setMaxPrice(e.target.value)}
                  placeholder="Sem limite"
                />
              </div>
              {sources.length > 1 ? (
                <div className="space-y-1">
                  <Label htmlFor="ps-source" className="text-xs">
                    Onde
                  </Label>
                  <Select value={source} onValueChange={setSource}>
                    <SelectTrigger id="ps-source" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ALL}>Todos</SelectItem>
                      {sources.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : (
                <div />
              )}
              <Button type="submit" className="col-span-2" disabled={loading}>
                {loading ? <Loader2Icon className="animate-spin" /> : <SearchIcon />} Buscar
              </Button>
            </form>

            <div className="min-h-0 flex-1 overflow-y-auto p-4" aria-live="polite">
              {result?.errors.map((e) => (
                <p
                  key={e.integration.id}
                  role="alert"
                  className="risk-golpe mb-3 flex gap-2 rounded-md bg-(--cs) px-3 py-2 text-xs"
                >
                  <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0 text-(--ci)" />
                  <span>
                    <strong>{e.integration.label}:</strong> {e.message}
                  </span>
                </p>
              ))}
              {result && !result.hits.length && !result.errors.length && (
                <p className="text-muted-foreground py-8 text-center text-sm">
                  Nenhum imóvel com esses filtros.
                </p>
              )}
              {result && result.hits.length > 0 && (
                <>
                  <p className="text-muted-foreground mb-2 text-xs">
                    {result.total > result.hits.length
                      ? `Mostrando ${result.hits.length} de ${result.total}. Refine a busca para ver outros.`
                      : `${result.hits.length} ${result.hits.length === 1 ? 'imóvel' : 'imóveis'}.`}
                  </p>
                  <ul className="space-y-3">
                    {result.hits.map((hit) => (
                      <PropertyCard
                        key={`${hit.integration.id}:${hit.property.id}`}
                        hit={hit}
                        showSource={sources.length > 1}
                        actionLabel={actionLabel}
                        onPick={() => pick(hit)}
                      />
                    ))}
                  </ul>
                </>
              )}
              {!result && (
                <p className="text-muted-foreground py-8 text-center text-sm">
                  Digite o código do imóvel ou um bairro e clique em Buscar.
                </p>
              )}
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
