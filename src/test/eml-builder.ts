/**
 * Monta e-mails sintéticos para testes. Nunca use e-mails reais de clientes nos testes
 * versionados — eles contêm dados pessoais.
 */
export interface EmlOptions {
  from?: string;
  to?: string;
  subject?: string;
  date?: string;
  headers?: Record<string, string>;
  text?: string;
  html?: string;
  /** `content` em texto; `base64` para binários (imagens). `contentId` vira imagem embutida. */
  attachments?: { name: string; mimeType?: string; content?: string; base64?: string; contentId?: string }[];
}

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');

export function buildEml(o: EmlOptions = {}): Uint8Array {
  const lines: string[] = [
    `From: ${o.from ?? 'Fulano <fulano@exemplo.com.br>'}`,
    `To: ${o.to ?? 'contato@imobiliaria.com.br'}`,
    `Subject: ${o.subject ?? 'Teste'}`,
  ];
  if (o.date !== '') lines.push(`Date: ${o.date ?? 'Fri, 16 Oct 2026 10:00:00 -0300'}`);
  for (const [k, v] of Object.entries(o.headers ?? {})) lines.push(`${k}: ${v}`);
  lines.push('MIME-Version: 1.0');

  const boundary = 'BOUNDARY_TESTE';
  lines.push(`Content-Type: multipart/mixed; boundary="${boundary}"`, '');
  if (o.text !== undefined) {
    lines.push(
      `--${boundary}`,
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: base64',
      '',
      b64(o.text),
    );
  }
  if (o.html !== undefined) {
    lines.push(
      `--${boundary}`,
      'Content-Type: text/html; charset=utf-8',
      'Content-Transfer-Encoding: base64',
      '',
      b64(o.html),
    );
  }
  for (const a of o.attachments ?? []) {
    lines.push(
      `--${boundary}`,
      `Content-Type: ${a.mimeType ?? 'application/octet-stream'}; name="${a.name}"`,
      a.contentId
        ? `Content-ID: <${a.contentId}>\r\nContent-Disposition: inline; filename="${a.name}"`
        : `Content-Disposition: attachment; filename="${a.name}"`,
      'Content-Transfer-Encoding: base64',
      '',
      a.base64 ?? b64(a.content ?? ''),
    );
  }
  lines.push(`--${boundary}--`, '');
  return new TextEncoder().encode(lines.join('\r\n'));
}
