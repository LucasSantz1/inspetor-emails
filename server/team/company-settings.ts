/**
 * Configurações da empresa que valem para toda a equipe.
 *
 * - PLT-16 · Tema da empresa: o administrador escolhe (ou cria) o tema e ele vale para todo mundo
 *   que entra. Cada pessoa continua escolhendo claro ou escuro. O tema passa pela mesma validação
 *   do app (só cores em hexadecimal, logo como imagem de até 256 KB, sem CSS nem script).
 * - SEC-10 · Política do cofre: o administrador pode exigir o cofre (senha que cifra os e-mails
 *   guardados no navegador) e um tempo máximo para o bloqueio automático. Cada navegador informa
 *   se cumpre; o relatório mostra quem cumpre, quem não cumpre e quem ainda não abriu o app.
 */
import { z } from 'zod';
import { parseTheme } from '../../src/themes/validate.js';
import type { ThemeManifest } from '../../src/themes/format.js';
import { MENSAGEM_SEM_PERMISSAO, pode, type Permissao } from '../../src/shared/permissions.js';
import { AuthError, type AuthService, type SessionUser } from '../auth/service.js';
import type { TeamBus } from './bus.js';
import {
  deviceComplies,
  type Compliance,
  type ComplianceRow,
  type VaultPolicy,
} from '../../src/shared/team-api.js';

export { deviceComplies };
export type { Compliance, ComplianceRow, VaultPolicy };

export const NO_POLICY: VaultPolicy = { exigirCofre: false, bloqueioMaxMin: null, atualizadoEm: null };

export const vaultPolicySchema = z.object({
  exigirCofre: z.boolean(),
  bloqueioMaxMin: z.number().int().min(1).max(240).nullable(),
});

export const vaultReportSchema = z.object({
  /** Id aleatório deste navegador (gerado e guardado nele). */
  dispositivo: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  navegador: z.string().trim().max(60).default(''),
  cofre: z.boolean(),
  /** 0 = nunca bloqueia sozinho. */
  bloqueioMin: z.number().int().min(0).max(1440),
});

/** Quanto tempo um navegador que não aparece mais fica no relatório. */
export const DEVICE_STALE_DAYS = 30;
/**
 * Navegadores usados nos últimos dias decidem a situação. Um navegador trocado (ou com os dados
 * apagados) não deixa a pessoa "não cumpre" por um mês; sem nenhum recente, vale o mais novo.
 */
export const DEVICE_ACTIVE_DAYS = 7;

export type CompanySettings = ReturnType<typeof createCompanySettings>;

export function createCompanySettings(auth: AuthService, bus: TeamBus, now: () => number = Date.now) {
  const { db, audit } = auth.internals;
  const ts = () => new Date(now()).toISOString();

  function require(user: SessionUser, permissao: Permissao) {
    if (!pode(user.cargo, permissao)) throw new AuthError('PROIBIDO', MENSAGEM_SEM_PERMISSAO[permissao]);
  }

  async function policyOf(empresaId: string): Promise<VaultPolicy> {
    return db.forCompany(empresaId, async (q) => {
      const { rows } = await q.query<{
        exigir_cofre: boolean;
        bloqueio_max_min: number | null;
        atualizado_em: Date;
      }>('SELECT exigir_cofre, bloqueio_max_min, atualizado_em FROM politicas_empresa');
      const r = rows[0];
      return r
        ? {
            exigirCofre: r.exigir_cofre,
            bloqueioMaxMin: r.bloqueio_max_min,
            atualizadoEm: new Date(r.atualizado_em).getTime(),
          }
        : NO_POLICY;
    });
  }

  return {
    /** O que todo mundo da empresa recebe ao entrar: tema e política. */
    async read(user: SessionUser): Promise<{
      tema: ThemeManifest | null;
      temaAtualizadoEm: number | null;
      politica: VaultPolicy;
    }> {
      const tema = await db.forCompany(user.empresaId, async (q) => {
        const { rows } = await q.query<{ tema: unknown; atualizado_em: Date }>(
          'SELECT tema, atualizado_em FROM temas_empresa',
        );
        if (!rows[0]) return null;
        const parsed = parseTheme(rows[0].tema);
        return parsed.ok ? { theme: parsed.theme, at: new Date(rows[0].atualizado_em).getTime() } : null;
      });
      return {
        tema: tema?.theme ?? null,
        temaAtualizadoEm: tema?.at ?? null,
        politica: await policyOf(user.empresaId),
      };
    },

    /** Define (ou tira, com null) o tema da empresa. */
    async setTheme(user: SessionUser, raw: unknown, ip: string): Promise<ThemeManifest | null> {
      require(user, 'empresa.configurar');
      let theme: ThemeManifest | null = null;
      if (raw !== null) {
        const parsed = parseTheme(raw);
        if (!parsed.ok) throw new AuthError('INVALIDO', parsed.errors.join(' '));
        theme = parsed.theme;
      }
      await db.forCompany(user.empresaId, async (q) => {
        if (theme)
          await q.query(
            `INSERT INTO temas_empresa (empresa_id, tema, atualizado_por, atualizado_em) VALUES ($1, $2, $3, $4)
             ON CONFLICT (empresa_id) DO UPDATE SET tema = $2, atualizado_por = $3, atualizado_em = $4`,
            [user.empresaId, JSON.stringify(theme), user.id, ts()],
          );
        else await q.query('DELETE FROM temas_empresa');
        await audit(q, user.empresaId, user.id, theme ? 'empresa.tema' : 'empresa.tema_removido', {
          detalhes: theme ? { tema: theme.id, comLogo: !!theme.brand?.logo } : {},
          ip,
        });
      });
      await bus.publish({ tipo: 'empresa', empresa: user.empresaId, o: 'tema' }).catch(() => undefined);
      return theme;
    },

    async setPolicy(user: SessionUser, raw: unknown, ip: string): Promise<VaultPolicy> {
      require(user, 'empresa.configurar');
      const input = vaultPolicySchema.parse(raw);
      await db.forCompany(user.empresaId, async (q) => {
        await q.query(
          `INSERT INTO politicas_empresa (empresa_id, exigir_cofre, bloqueio_max_min, atualizado_por, atualizado_em)
                VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (empresa_id) DO UPDATE
                SET exigir_cofre = $2, bloqueio_max_min = $3, atualizado_por = $4, atualizado_em = $5`,
          [user.empresaId, input.exigirCofre, input.bloqueioMaxMin, user.id, ts()],
        );
        await audit(q, user.empresaId, user.id, 'empresa.politica_cofre', { detalhes: input, ip });
      });
      await bus.publish({ tipo: 'empresa', empresa: user.empresaId, o: 'politica' }).catch(() => undefined);
      return policyOf(user.empresaId);
    },

    /** Cada navegador informa como está (cofre ligado? bloqueia em quanto tempo?). */
    async reportVault(user: SessionUser, raw: unknown): Promise<{ cumpre: boolean; politica: VaultPolicy }> {
      const input = vaultReportSchema.parse(raw);
      const politica = await policyOf(user.empresaId);
      await db.forCompany(user.empresaId, async (q) => {
        await q.query(
          `INSERT INTO cofre_situacao (usuario_id, dispositivo, empresa_id, navegador, cofre, bloqueio_min, informado_em)
                VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (usuario_id, dispositivo) DO UPDATE
                SET navegador = $4, cofre = $5, bloqueio_min = $6, informado_em = $7`,
          [user.id, input.dispositivo, user.empresaId, input.navegador, input.cofre, input.bloqueioMin, ts()],
        );
        // Navegadores esquecidos saem sozinhos (minimização, LGPD).
        await q.query(
          `DELETE FROM cofre_situacao WHERE informado_em < $1::timestamptz - make_interval(days => ${DEVICE_STALE_DAYS * 3})`,
          [ts()],
        );
      });
      return { cumpre: deviceComplies(politica, input), politica };
    },

    /** Relatório de quem cumpre a política (administrador e gestor). */
    async compliance(user: SessionUser): Promise<{ politica: VaultPolicy; pessoas: ComplianceRow[] }> {
      require(user, 'equipe.ver');
      const politica = await policyOf(user.empresaId);
      const pessoas = await db.forCompany(user.empresaId, async (q) => {
        const { rows } = await q.query<{
          id: string;
          nome: string;
          usuario: string;
          navegador: string | null;
          cofre: boolean | null;
          bloqueio_min: number | null;
          informado_em: Date | null;
        }>(
          `SELECT u.id, u.nome, u.usuario::text AS usuario, s.navegador, s.cofre, s.bloqueio_min, s.informado_em
             FROM usuarios u
             LEFT JOIN cofre_situacao s
               ON s.usuario_id = u.id AND s.informado_em >= $1::timestamptz - make_interval(days => ${DEVICE_STALE_DAYS})
            WHERE u.ativo
            ORDER BY u.nome, s.informado_em DESC`,
          [ts()],
        );
        const map = new Map<string, ComplianceRow & { navegadores: ComplianceRow['navegadores'] }>();
        for (const r of rows) {
          let row = map.get(r.id);
          if (!row) {
            row = { id: r.id, nome: r.nome, usuario: r.usuario, situacao: 'sem-registro', navegadores: [] };
            map.set(r.id, row);
          }
          if (r.informado_em && r.cofre !== null)
            row.navegadores.push({
              navegador: r.navegador ?? '',
              cofre: r.cofre,
              bloqueioMin: r.bloqueio_min ?? 0,
              cumpre: deviceComplies(politica, { cofre: r.cofre, bloqueioMin: r.bloqueio_min ?? 0 }),
              informadoEm: new Date(r.informado_em).getTime(),
              antigo: new Date(r.informado_em).getTime() < now() - DEVICE_ACTIVE_DAYS * 86_400_000,
            });
        }
        return [...map.values()].map((row) => {
          // Mais recente primeiro (a consulta já ordena); só os recentes contam.
          const recent = row.navegadores.filter((n) => !n.antigo);
          const counted = recent.length ? recent : row.navegadores.slice(0, 1);
          const navegadores = row.navegadores.map((n) =>
            counted.includes(n) ? { ...n, antigo: false } : { ...n, antigo: true },
          );
          return {
            ...row,
            navegadores,
            situacao: (!counted.length
              ? 'sem-registro'
              : counted.every((n) => n.cumpre)
                ? 'cumpre'
                : 'nao-cumpre') as Compliance,
          };
        });
      });
      return { politica, pessoas };
    },
  };
}
