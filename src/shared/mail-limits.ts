/**
 * Limites compartilhados entre navegador e servidor. Arquivo sem dependências:
 * pode ser importado pelo front-end sem levar o zod (validação do servidor) junto.
 */
export const MAIL_LIMITS = {
  /** A Vercel limita corpo de requisição/resposta a 4,5 MB; base64 aumenta ~33%. */
  maxResponseRawBytes: 3_000_000,
  maxAttachmentsTotalBytes: 3_000_000,
  syncMetadataLimit: 5000,
  fetchBatchMaxUids: 50,
} as const;
