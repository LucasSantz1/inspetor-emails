import { useState } from 'react';
import { CopyIcon, ImageIcon, ImageOffIcon, QrCodeIcon, ShieldIcon } from 'lucide-react';
import { decodeHeaderValue, type LinkFlag, type QrCode } from '@/core';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { copyToClipboard } from '@/lib/clipboard';
import { formatBytes } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { InspectedEmail } from '@/services/inspection';
import { SafeHtmlFrame } from './safe-html-frame';

const FLAG_LABEL: Record<LinkFlag, { text: string; danger: boolean }> = {
  'text-mismatch': { text: 'texto ≠ destino', danger: true },
  ip: { text: 'endereço IP', danger: true },
  'mixed-script': { text: 'alfabetos misturados', danger: true },
  'generic-host': { text: 'hospedagem genérica', danger: false },
  shortener: { text: 'encurtador', danger: false },
  idn: { text: 'domínio especial', danger: false },
};

function Pre({ children }: { children: React.ReactNode }) {
  return (
    <pre className="bg-muted/40 max-h-[70vh] overflow-auto rounded-lg border p-4 font-mono text-[13px] leading-relaxed break-words whitespace-pre-wrap">
      {children}
    </pre>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-muted-foreground py-10 text-center text-sm">{children}</p>;
}

function MessageTab({ email }: { email: InspectedEmail }) {
  const [allowImages, setAllowImages] = useState(false);
  const p = email.parsed;
  if (!p.html) return <Pre>{p.text || '(mensagem vazia)'}</Pre>;
  return (
    <div className="space-y-3">
      <div className="bg-muted/40 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm">
        <span className="text-muted-foreground flex items-center gap-2">
          <ShieldIcon className="size-4 shrink-0" />
          Visualização segura: links desativados
          {p.remoteImageCount > 0 &&
            (allowImages
              ? ' · imagens externas carregadas'
              : ` · ${p.remoteImageCount} imagem(ns) externa(s) bloqueada(s)`)}
        </span>
        {p.remoteImageCount > 0 && (
          <Button size="sm" variant="outline" onClick={() => setAllowImages((v) => !v)}>
            {allowImages ? <ImageOffIcon /> : <ImageIcon />}
            {allowImages ? 'Bloquear imagens' : 'Mostrar imagens'}
          </Button>
        )}
      </div>
      {allowImages && (
        <p className="text-muted-foreground text-xs">
          Ao mostrar imagens externas, o remetente pode saber que o e-mail foi aberto.
        </p>
      )}
      <SafeHtmlFrame html={p.html} allowRemoteImages={allowImages} />
    </div>
  );
}

const brl = (amount: string) => {
  const n = Number(amount);
  return Number.isFinite(n) ? n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : amount;
};

/** QR Codes lidos das imagens (SEG-08): destino ou dados do Pix, para conferir antes de escanear. */
function QrCodes({ codes }: { codes: readonly QrCode[] }) {
  return (
    <section className="space-y-2" aria-label="QR Codes nas imagens">
      <h4 className="flex items-center gap-2 text-sm font-medium">
        <QrCodeIcon className="size-4" aria-hidden /> QR Codes nas imagens ({codes.length})
      </h4>
      <p className="text-muted-foreground text-sm">
        O app leu o código das imagens para você ver o destino sem apontar a câmera do celular.
      </p>
      <ul className="space-y-2">
        {codes.map((q, i) => (
          <li key={i} className="bg-muted/40 rounded-md border px-3 py-2 text-sm">
            <p className="text-muted-foreground text-xs">Imagem: {q.source}</p>
            {q.pix ? (
              <dl className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5">
                <dt className="text-muted-foreground">Pix para</dt>
                <dd className="font-medium break-words">
                  {q.pix.name ?? '(não informado)'}
                  {q.pix.city ? ` · ${q.pix.city}` : ''}
                </dd>
                {q.pix.key && (
                  <>
                    <dt className="text-muted-foreground">Chave</dt>
                    <dd className="font-mono text-xs break-all">{q.pix.key}</dd>
                  </>
                )}
                {q.pix.amount && (
                  <>
                    <dt className="text-muted-foreground">Valor</dt>
                    <dd className="tabular-nums">{brl(q.pix.amount)}</dd>
                  </>
                )}
                {q.pix.url && (
                  <>
                    <dt className="text-muted-foreground">Cobrança</dt>
                    <dd className="font-mono text-xs break-all">{q.pix.url}</dd>
                  </>
                )}
              </dl>
            ) : (
              <p className="mt-1 flex items-start gap-2">
                <span className="min-w-0 flex-1 font-mono text-xs break-all">
                  {q.link?.host ? (
                    <>
                      <span className="text-muted-foreground">
                        {q.link.href.slice(0, q.link.href.indexOf(q.link.host))}
                      </span>
                      <strong>{q.link.host}</strong>
                      <span className="text-muted-foreground">
                        {q.link.href.slice(
                          q.link.href.indexOf(q.link.host) + q.link.host.length,
                          q.link.href.indexOf(q.link.host) + q.link.host.length + 100,
                        )}
                      </span>
                    </>
                  ) : (
                    q.text.slice(0, 200)
                  )}
                </span>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  className="-my-1 shrink-0"
                  aria-label="Copiar conteúdo do QR Code"
                  onClick={() => copyToClipboard(q.text, 'Conteúdo copiado')}
                >
                  <CopyIcon />
                </Button>
              </p>
            )}
            {!!q.link?.flags.length && (
              <div className="mt-1 flex flex-wrap gap-1">
                {q.link.flags.map((f) => (
                  <Badge
                    key={f}
                    variant="outline"
                    className={cn(
                      FLAG_LABEL[f].danger ? 'risk-golpe' : 'risk-suspeito',
                      'border-(--c)/40 bg-(--cs) text-(--ci)',
                    )}
                  >
                    {FLAG_LABEL[f].text}
                  </Badge>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function LinksTab({ email }: { email: InspectedEmail }) {
  const links = email.parsed.links;
  const codes = email.parsed.qrCodes ?? [];
  if (!links.length && !codes.length) return <Empty>Este e-mail não tem links.</Empty>;
  if (!links.length) return <QrCodes codes={codes} />;
  return (
    <div className="space-y-3">
      {codes.length > 0 && <QrCodes codes={codes} />}
      <p className="text-muted-foreground text-sm">
        Os links não são clicáveis aqui, de propósito. Confira o{' '}
        <strong className="text-foreground">destino real</strong>: se não bater com o que o e-mail diz, é
        golpe.
      </p>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Texto exibido</TableHead>
            <TableHead>Destino real</TableHead>
            <TableHead>Alertas</TableHead>
            <TableHead className="w-10" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {links.map((l, i) => {
            const at = l.host ? l.href.indexOf(l.host) : -1;
            return (
              <TableRow key={`${l.href}-${i}`}>
                <TableCell className="max-w-48 break-words">
                  {l.text || <span className="text-muted-foreground">—</span>}
                </TableCell>
                <TableCell className="max-w-md font-mono text-xs break-all">
                  {at >= 0 ? (
                    <>
                      <span className="text-muted-foreground">{l.href.slice(0, at)}</span>
                      <strong className="text-foreground">{l.host}</strong>
                      <span className="text-muted-foreground">
                        {l.href.slice(at + l.host.length, at + l.host.length + 100)}
                      </span>
                    </>
                  ) : (
                    l.href.slice(0, 160)
                  )}
                </TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-1">
                    {l.flags.map((f) => (
                      <Badge
                        key={f}
                        variant="outline"
                        className={cn(
                          FLAG_LABEL[f].danger ? 'risk-golpe' : 'risk-suspeito',
                          'border-(--c)/40 bg-(--cs) text-(--ci)',
                        )}
                      >
                        {FLAG_LABEL[f].text}
                      </Badge>
                    ))}
                  </div>
                </TableCell>
                <TableCell>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label="Copiar link"
                    onClick={() => copyToClipboard(l.href, 'Link copiado')}
                  >
                    <CopyIcon />
                  </Button>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

function AttachmentsTab({ email }: { email: InspectedEmail }) {
  const items = email.parsed.attachments;
  if (!items.length) return <Empty>Este e-mail não tem anexos.</Empty>;
  return (
    <div className="space-y-3">
      <p className="text-muted-foreground text-sm">
        Os anexos não são abertos nem baixados por esta ferramenta — só nomes e tamanhos são exibidos.
      </p>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Nome</TableHead>
            <TableHead>Tipo</TableHead>
            <TableHead className="text-right">Tamanho</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((a, i) => (
            <TableRow key={`${a.name}-${i}`}>
              <TableCell className="break-all">{a.name}</TableCell>
              <TableCell className="font-mono text-xs">{a.mimeType}</TableCell>
              <TableCell className="text-right tabular-nums">{formatBytes(a.size)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function TechnicalTab({ email }: { email: InspectedEmail }) {
  const { parsed: p, analysis: a, meta } = email;
  const received = p.headers.filter((h) => h.name === 'received').map((h) => decodeHeaderValue(h.value));
  const rows: [string, string | null][] = [
    ['Arquivo', meta.fileName],
    ['Tamanho', formatBytes(meta.size)],
    ['SHA-256', meta.sha256],
    ['Message-ID', p.messageId],
    ['Return-Path', p.returnPath.address],
    ['Entregue a', p.deliveredTo],
    ['Responder para', p.replyTo.map((r) => r.address).join(', ')],
    ['SPF / DKIM / DMARC', [a.auth.spf, a.auth.dkim, a.auth.dmarc].map((x) => x ?? '—').join(' / ')],
    [
      'Filtro anti-spam do servidor',
      `${a.serverSpam.flagged ? 'marcado como spam' : 'não marcado'}${a.serverSpam.score !== null ? ` (nota ${a.serverSpam.score})` : ''}`,
    ],
    ['Versão do motor de análise', String(a.engineVersion)],
  ];
  return (
    <div className="space-y-4">
      <Table>
        <TableBody>
          {rows.map(([k, v]) => (
            <TableRow key={k}>
              <TableHead className="w-48 align-top">{k}</TableHead>
              <TableCell className="font-mono text-xs break-all">
                {v || <span className="text-muted-foreground">—</span>}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <details className="rounded-lg border p-3">
        <summary className="cursor-pointer text-sm font-medium">
          Caminho da mensagem ({received.length} servidores)
        </summary>
        <div className="mt-3">
          <Pre>{received.join('\n\n') || '—'}</Pre>
        </div>
      </details>
      <details className="rounded-lg border p-3">
        <summary className="cursor-pointer text-sm font-medium">Cabeçalhos completos (brutos)</summary>
        <div className="mt-3">
          <Pre>{p.rawHeaderBlock}</Pre>
        </div>
      </details>
    </div>
  );
}

export function ReaderTabs({ email }: { email: InspectedEmail }) {
  const p = email.parsed;
  return (
    <Tabs defaultValue="mensagem" className="gap-4">
      <TabsList className="h-auto flex-wrap">
        <TabsTrigger value="mensagem">Mensagem</TabsTrigger>
        <TabsTrigger value="texto">Texto simples</TabsTrigger>
        <TabsTrigger value="links">
          Links ({p.links.length}
          {p.qrCodes?.length ? ` + ${p.qrCodes.length} QR` : ''})
        </TabsTrigger>
        <TabsTrigger value="anexos">Anexos ({p.attachments.length})</TabsTrigger>
        <TabsTrigger value="tecnico">Dados técnicos</TabsTrigger>
      </TabsList>
      <TabsContent value="mensagem">
        <MessageTab email={email} />
      </TabsContent>
      <TabsContent value="texto">
        {p.textDerivedFromHtml && (
          <p className="text-muted-foreground mb-2 text-xs">Texto extraído da versão HTML do e-mail.</p>
        )}
        <Pre>{p.text || '(sem texto)'}</Pre>
      </TabsContent>
      <TabsContent value="links">
        <LinksTab email={email} />
      </TabsContent>
      <TabsContent value="anexos">
        <AttachmentsTab email={email} />
      </TabsContent>
      <TabsContent value="tecnico">
        <TechnicalTab email={email} />
      </TabsContent>
    </Tabs>
  );
}
