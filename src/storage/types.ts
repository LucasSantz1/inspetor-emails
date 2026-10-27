import type { Analysis, FolderKind, ParsedEmail, RiskLevel, SenderSummary } from '@/core';
import type { IncomingProtocol, ServerEndpoint, SpecialUse } from '@/shared/mail-api';

export type LevelCounts = Partial<Record<RiskLevel, number>>;

/** Pasta espelhada de uma conta de e-mail (IMAP, ou a caixa de entrada de uma conta POP3). */
export interface RemoteSource {
  readonly kind: 'imap';
  readonly accountId: string;
  /** Caminho da pasta no servidor (ex.: "INBOX", "INBOX.spam"). */
  readonly path: string;
  readonly specialUse: SpecialUse;
  /** Muda quando o servidor renumera a pasta — aí a cópia local é descartada. */
  readonly uidValidity: string | null;
  readonly lastSyncAt: number | null;
  readonly serverTotal: number | null;
  readonly serverUnseen: number | null;
}

/**
 * Uma "pasta": um lote de arquivos enviados (como uma conversa no histórico)
 * ou o espelho de uma pasta de uma conta de e-mail (`source`).
 */
export interface Folder {
  readonly id: string;
  readonly title: string;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly messageCount: number;
  /** Resumo da última análise (para exibir na barra lateral sem reanalisar). */
  readonly levelCounts: LevelCounts;
  readonly pinned: boolean;
  readonly source?: RemoteSource;
}

export interface RemoteMessageState {
  readonly uid: number;
  readonly flags: readonly string[];
  /** A mensagem era grande demais e veio sem o conteúdo dos anexos. */
  readonly trimmed: boolean;
}

/** Metadados de um arquivo guardado (sem o conteúdo bruto). */
export interface StoredMessageMeta {
  readonly id: string;
  readonly folderId: string;
  readonly fileName: string;
  readonly size: number;
  readonly sha256: string;
  /** Chave de duplicidade dentro da pasta: hash (arquivos) ou UID (servidor). */
  readonly dedupeKey: string;
  readonly addedAt: number;
  readonly remote?: RemoteMessageState;
}

export interface StoredMessage extends StoredMessageMeta {
  /**
   * Bytes originais do arquivo — fonte da verdade; a análise é sempre derivada dela.
   * Com o cofre ativo, no banco fica a versão cifrada (e `sealedIv`); quem lê pelo repositório
   * recebe sempre o conteúdo já decifrado.
   */
  readonly raw: ArrayBuffer;
  /** IV do AES-GCM quando `raw` está cifrado pelo cofre. */
  readonly sealedIv?: ArrayBuffer;
}

export interface NewMessageInput {
  readonly fileName: string;
  readonly bytes: Uint8Array;
  readonly sha256: string;
  readonly remote?: RemoteMessageState;
}

export interface AddMessagesResult {
  readonly added: StoredMessageMeta[];
  readonly duplicates: string[];
}

export type FolderPatch = Partial<Pick<Folder, 'title' | 'levelCounts' | 'pinned'>> & {
  readonly source?: Partial<Omit<RemoteSource, 'kind' | 'accountId' | 'path'>>;
};

/** Leitura guardada de uma mensagem (PLT-03): refeita só se o arquivo ou o leitor mudarem. */
export interface CachedReading {
  readonly id: string;
  readonly sha256: string;
  readonly parserVersion: number;
  readonly parsed: ParsedEmail;
}

/**
 * Análise guardada de uma pasta (PLT-03). `key` junta a versão das regras, o conjunto de
 * mensagens e os fatos consultados: se nada disso mudou, a análise é reaproveitada inteira.
 */
export interface CachedAnalyses {
  readonly key: string;
  readonly analyses: Readonly<Record<string, Analysis>>;
  /** Domínios já consultados no RDAP (SEG-03), para não perguntar de novo. */
  readonly domains: Readonly<Record<string, DomainCheck>>;
  /** Resumo de remetentes da pasta (SEG-05); ausente em análises guardadas por versões antigas. */
  readonly senders?: SenderSummary;
  /** Tipo da pasta usado no resumo. */
  readonly sendersKind?: FolderKind;
}

/** Resultado guardado da consulta de um domínio. */
export interface DomainCheck {
  /** Data de registro (ISO) ou null quando o registro não informa. */
  readonly createdAt: string | null;
  /** Quando foi consultado (ms). */
  readonly checkedAt: number;
}

/**
 * Contrato de armazenamento. A implementação atual usa IndexedDB (dados ficam só no
 * navegador). Uma versão em nuvem só precisa implementar esta interface.
 */
export interface FolderRepository {
  listFolders(): Promise<Folder[]>;
  getFolder(id: string): Promise<Folder | undefined>;
  createFolder(title: string, source?: RemoteSource): Promise<Folder>;
  updateFolder(id: string, patch: FolderPatch): Promise<Folder>;
  deleteFolder(id: string): Promise<void>;
  listMessages(folderId: string): Promise<StoredMessage[]>;
  addMessages(folderId: string, inputs: readonly NewMessageInput[]): Promise<AddMessagesResult>;
  deleteMessage(messageId: string): Promise<void>;
  /** Remove mensagens de uma pasta espelhada pelo UID. */
  deleteRemoteMessages(folderId: string, uids: readonly number[]): Promise<number>;
  /** Atualiza marcadores (lida, etc.) de mensagens espelhadas. */
  updateRemoteFlags(folderId: string, flags: ReadonlyMap<number, readonly string[]>): Promise<number>;
  /** Apaga todo o conteúdo local de uma pasta (ex.: UIDVALIDITY mudou). */
  clearFolder(folderId: string): Promise<void>;
  /** Metadados das mensagens, sem abrir o conteúdo (rápido, sem decifrar). */
  listMessageMetas(folderId: string): Promise<StoredMessageMeta[]>;
  /** Conteúdo bruto (decifrado) só das mensagens pedidas. */
  getMessageBytes(ids: readonly string[]): Promise<Map<string, ArrayBuffer>>;
  getReadings(folderId: string): Promise<Map<string, CachedReading>>;
  putReadings(folderId: string, readings: readonly CachedReading[]): Promise<void>;
  deleteReadings(ids: readonly string[]): Promise<void>;
  getAnalyses(folderId: string): Promise<CachedAnalyses | undefined>;
  putAnalyses(folderId: string, value: CachedAnalyses): Promise<void>;
}

/* ---------- Contas de e-mail ---------- */

export interface EncryptedSecret {
  readonly iv: string;
  readonly data: string;
}

/** Assinatura de uma conta (PRD-10). */
export interface AccountSignature {
  readonly text: string;
  /** Inclui a logo do tema, embutida na mensagem (nunca como link externo). */
  readonly withLogo: boolean;
}

export interface MailAccount {
  readonly id: string;
  /** Nome curto exibido na barra lateral, ex.: "Contato". */
  readonly label: string;
  /** Nome que aparece como remetente nos e-mails enviados. */
  readonly displayName: string;
  readonly email: string;
  /** Protocolo de recebimento. Contas salvas antes da versão 0.4 não têm o campo: são IMAP. */
  readonly protocol?: IncomingProtocol;
  /** Servidor de recebimento (IMAP ou POP3, conforme `protocol`). */
  readonly imap: ServerEndpoint;
  readonly smtp: ServerEndpoint;
  readonly allowInvalidCertificate: boolean;
  /** Senha cifrada neste navegador. Ausente quando a senha está no servidor (`serverId`). */
  readonly secret?: EncryptedSecret;
  /** PLT-08: id da conta guardada no servidor (login da equipe). A senha fica só lá. */
  readonly serverId?: string;
  /** PRD-02: caixa da equipe (ex.: contato@). Configurada pelo administrador; a senha fica no servidor. */
  readonly sharedId?: string;
  readonly signature?: AccountSignature;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export type MailAccountInput = Omit<MailAccount, 'id' | 'secret' | 'createdAt' | 'updatedAt'> & {
  /** Em edição, omitir mantém a senha atual. */
  readonly password?: string;
};

export interface AccountRepository {
  listAccounts(): Promise<MailAccount[]>;
  getAccount(id: string): Promise<MailAccount | undefined>;
  saveAccount(input: MailAccountInput, id?: string): Promise<MailAccount>;
  readPassword(account: MailAccount): Promise<string>;
  /** Remove a conta e todas as pastas/mensagens espelhadas dela. */
  deleteAccount(id: string): Promise<void>;
}

/* ---------- Integrações com CRM ---------- */

/** Uma conexão com um CRM (catálogo em `src/shared/crm-providers.ts`). */
export interface Integration {
  readonly id: string;
  /** Id do catálogo, ex.: "vista", "hubspot", "feed-xml". */
  readonly provider: string;
  /** Nome exibido no app, ex.: "Vista — Matriz". */
  readonly label: string;
  /** Campos comuns (endereços, nomes). */
  readonly settings: Readonly<Record<string, string>>;
  /** Chaves e tokens, cifrados juntos (JSON). `null` quando a integração não usa segredo. */
  readonly secret: EncryptedSecret | null;
  /** Quais campos secretos estão preenchidos (para a tela mostrar “salvo”, sem o valor). */
  readonly secretKeys: readonly string[];
  readonly createdAt: number;
  readonly updatedAt: number;
  /**
   * CRM da empresa (INT-05): guardado no servidor, com as chaves cifradas lá. O navegador só
   * conhece o id e os campos comuns.
   */
  readonly company?: boolean;
}

export interface IntegrationInput {
  readonly provider: string;
  readonly label: string;
  readonly settings: Readonly<Record<string, string>>;
  /** Segredos novos. Campo vazio ou ausente mantém o valor salvo. */
  readonly secrets?: Readonly<Record<string, string>>;
  /** Segredos que a pessoa pediu para apagar. */
  readonly clearSecrets?: readonly string[];
}

export interface IntegrationRepository {
  listIntegrations(): Promise<Integration[]>;
  saveIntegration(input: IntegrationInput, id?: string): Promise<Integration>;
  readIntegrationSecrets(integration: Integration): Promise<Record<string, string>>;
  deleteIntegration(id: string): Promise<void>;
}

/* ---------- Cofre local e dados guardados ---------- */

export interface VaultStatus {
  /** O cofre com senha foi ativado neste navegador. */
  readonly enabled: boolean;
  /** A chave está na memória desta aba (desbloqueado). */
  readonly unlocked: boolean;
}

export interface StorageSummary {
  readonly fileFolders: number;
  readonly accountFolders: number;
  readonly messages: number;
  readonly sealedMessages: number;
  /** Tamanho somado dos e-mails guardados. */
  readonly bytes: number;
}

export interface VaultRepository {
  vaultStatus(): Promise<VaultStatus>;
  enableVault(passphrase: string, onProgress?: (done: number, total: number) => void): Promise<void>;
  unlockVault(passphrase: string): Promise<void>;
  lockVault(): void;
  changeVaultPassphrase(current: string, next: string): Promise<void>;
  storageSummary(): Promise<StorageSummary>;
  deleteFileFoldersOlderThan(days: number, now?: number): Promise<number>;
  close(): Promise<void>;
}
