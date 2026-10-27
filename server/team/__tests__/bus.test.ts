// @vitest-environment node
/**
 * Avisos da equipe entre réplicas (LISTEN/NOTIFY): entrega local na hora, sem eco; avisos de outra
 * réplica chegam; a conexão do LISTEN cai e volta sozinha.
 */
import { EventEmitter } from 'node:events';
import { createPgTeamBus, type ListenClient, type TeamEvent } from '../bus.js';

/** Um "banco" de mentira: NOTIFY entrega para todos os clientes em LISTEN. */
function fakePg() {
  const listening = new Set<FakeClient>();
  class FakeClient extends EventEmitter implements ListenClient {
    async connect() {}
    async query(text: string) {
      if (text.startsWith('LISTEN')) listening.add(this);
    }
    async end() {
      listening.delete(this);
    }
    drop() {
      listening.delete(this);
      this.emit('error', new Error('conexão caiu'));
    }
  }
  const clients: FakeClient[] = [];
  return {
    newClient: () => {
      const c = new FakeClient();
      clients.push(c);
      return c;
    },
    notify: async (channel: string, payload: string) => {
      for (const c of listening) c.emit('notification', { channel, payload });
    },
    clients,
    listening,
  };
}

const tick = () => new Promise((r) => setTimeout(r, 5));
const conversa = (chave: string): TeamEvent => ({ tipo: 'conversa', empresa: 'e1', caixa: 'c1', chave });

describe('avisos da equipe pelo PostgreSQL', () => {
  it('duas réplicas: cada aviso chega uma vez em cada uma; outra empresa não recebe', async () => {
    const pg = fakePg();
    const a = createPgTeamBus(pg.newClient, pg.notify);
    const b = createPgTeamBus(pg.newClient, pg.notify);
    await tick();
    const gotA: TeamEvent[] = [];
    const gotB: TeamEvent[] = [];
    const other: TeamEvent[] = [];
    a.subscribe('e1', (e) => gotA.push(e));
    b.subscribe('e1', (e) => gotB.push(e));
    b.subscribe('e2', (e) => other.push(e));
    await a.publish(conversa('k1'));
    await b.publish(conversa('k2'));
    await tick();
    expect(gotA.map((e) => (e as { chave: string }).chave)).toEqual(['k1', 'k2']);
    expect(gotB.map((e) => (e as { chave: string }).chave).sort()).toEqual(['k1', 'k2']);
    expect(other).toEqual([]);
    await a.close();
    await b.close();
  });

  it('o LISTEN cai e volta; enquanto isso, a réplica ainda entrega os próprios avisos', async () => {
    const pg = fakePg();
    const errors: unknown[] = [];
    const bus = createPgTeamBus(pg.newClient, pg.notify, {
      onError: (e) => errors.push(e),
      backoff: { min: 10, max: 20 },
    });
    await tick();
    const got: TeamEvent[] = [];
    bus.subscribe('e1', (e) => got.push(e));
    pg.clients[0]!.drop();
    await bus.publish(conversa('local'));
    expect(got).toHaveLength(1);
    await new Promise((r) => setTimeout(r, 60));
    expect(pg.clients).toHaveLength(2);
    expect(pg.listening.size).toBe(1);
    // Aviso de outra réplica, depois de reconectar.
    await pg.notify('inspetor_equipe', JSON.stringify(conversa('de-fora')));
    expect(got.map((e) => (e as { chave: string }).chave)).toEqual(['local', 'de-fora']);
    expect(errors).toHaveLength(1);
    await bus.close();
  });
});
