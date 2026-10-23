/** Mensagens entre a página e o Web Worker de análise (PLT-10). */
import type { Analysis, DomainFacts, ParsedEmail } from '@/core';

export interface ReadItem {
  readonly id: string;
  readonly raw: ArrayBuffer;
  readonly fileName: string;
}

export type WorkerRequest =
  | { readonly id: number; readonly kind: 'read'; readonly items: readonly ReadItem[]; readonly qr: boolean }
  | {
      readonly id: number;
      readonly kind: 'analyze';
      readonly parsed: readonly ParsedEmail[];
      readonly facts: DomainFacts;
    };

export type WorkerResponse =
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'read';
      readonly results: readonly {
        readonly id: string;
        readonly parsed?: ParsedEmail;
        readonly error?: string;
      }[];
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'analyze';
      readonly analyses: readonly Analysis[];
    }
  | { readonly id: number; readonly ok: false; readonly error: string };
