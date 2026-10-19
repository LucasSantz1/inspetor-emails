import type { DomainInfo } from './domain/domain.js';
import type { RawHeader } from './mime/headers.js';
import type { EmailAddress } from './mime/address.js';

export type { DomainInfo, RawHeader, EmailAddress };

export type LinkFlag = 'ip' | 'shortener' | 'idn' | 'mixed-script' | 'text-mismatch' | 'generic-host';

export interface EmailLink {
  readonly href: string;
  /** Texto visível do link (vazio se veio de texto simples). */
  readonly text: string;
  readonly host: string;
  readonly isWeb: boolean;
  readonly flags: readonly LinkFlag[];
}

export interface EmailAttachment {
  readonly name: string;
  readonly mimeType: string;
  readonly size: number;
}

export type DateSource = 'header' | 'filename' | 'none';

/** Dados de um QR Code de Pix (BR Code do Banco Central). */
export interface PixInfo {
  readonly key: string | null;
  readonly name: string | null;
  readonly city: string | null;
  /** Valor como escrito no código (ex.: "1500.00"). */
  readonly amount: string | null;
  /** Pix dinâmico: endereço de onde o banco busca a cobrança. */
  readonly url: string | null;
}

/** QR Code lido de uma imagem do e-mail (SEG-08). */
export interface QrCode {
  readonly text: string;
  /** Nome da imagem onde estava. */
  readonly source: string;
  /** Quando o conteúdo é um endereço web. */
  readonly link: EmailLink | null;
  readonly pix: PixInfo | null;
}

/** Imagem do e-mail (anexo, embutida ou em data:), para leitura de QR Code. */
export interface ExtractedImage {
  readonly name: string;
  readonly mimeType: string;
  readonly bytes: Uint8Array;
}

/** Resultado puro da leitura de um e-mail bruto — sem nenhuma avaliação de risco. */
export interface ParsedEmail {
  readonly fileName: string;
  readonly size: number;
  /** Falso quando o arquivo não parece ser um e-mail. */
  readonly looksLikeEmail: boolean;
  readonly headers: readonly RawHeader[];
  readonly rawHeaderBlock: string;

  readonly subject: string;
  readonly from: EmailAddress;
  readonly fromDomain: DomainInfo;
  readonly to: readonly EmailAddress[];
  readonly cc: readonly EmailAddress[];
  readonly replyTo: readonly EmailAddress[];
  readonly returnPath: EmailAddress;
  readonly deliveredTo: string;
  readonly messageId: string;

  readonly date: Date | null;
  readonly dateSource: DateSource;
  readonly dateRaw: string;

  readonly html: string;
  readonly text: string;
  readonly textDerivedFromHtml: boolean;

  readonly attachments: readonly EmailAttachment[];
  readonly inlineImageCount: number;
  readonly links: readonly EmailLink[];
  readonly remoteImageCount: number;
  readonly trackingPixelCount: number;
  /**
   * QR Codes lidos das imagens (SEG-08). Preenchido depois da leitura, pelo navegador
   * (decodificar imagem não é função pura); ausente quando não houve leitura.
   */
  readonly qrCodes?: readonly QrCode[];
}
