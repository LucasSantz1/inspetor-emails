import { BlockList, isIP } from 'node:net';

/**
 * Endereços que o servidor nunca deve alcançar em nome de um usuário (proteção contra SSRF):
 * rede interna, loopback, link-local (inclui o serviço de metadados da nuvem 169.254.169.254),
 * CGNAT, multicast, reservados e faixas de documentação — tabela de propósitos especiais da IANA.
 *
 * Usa `net.BlockList`, que também confere IPv4 escrito dentro de IPv6 (`::ffff:7f00:1`), a forma
 * que o `new URL()` produz para `https://[::ffff:127.0.0.1]/`. Faixas de transição que embutem
 * IPv4 (NAT64 64:ff9b::/96, 6to4 2002::/16 e o antigo "compatível" ::/96) têm o IPv4 extraído e
 * conferido também.
 */

const V4: readonly [string, number][] = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
];

const V6: readonly [string, number][] = [
  ['::', 128],
  ['::1', 128],
  ['100::', 64],
  ['2001::', 32], // Teredo
  ['2001:2::', 48],
  ['2001:10::', 28],
  ['2001:20::', 28],
  ['2001:db8::', 32],
  ['64:ff9b:1::', 48],
  ['fc00::', 7],
  ['fe80::', 10],
  ['fec0::', 10],
  ['ff00::', 8],
];

const blocked = new BlockList();
for (const [net, prefix] of V4) blocked.addSubnet(net, prefix, 'ipv4');
for (const [net, prefix] of V6) blocked.addSubnet(net, prefix, 'ipv6');

/** Expande um IPv6 em 8 grupos de 16 bits (aceita IPv4 no fim: ::ffff:1.2.3.4). */
function ipv6Groups(ip: string): number[] | null {
  let text = ip.toLowerCase().split('%')[0]!;
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(text);
  if (v4) {
    const p = v4[1]!.split('.').map(Number);
    text =
      text.slice(0, -v4[1]!.length) +
      `${((p[0]! << 8) | p[1]!).toString(16)}:${((p[2]! << 8) | p[3]!).toString(16)}`;
  }
  const [head = '', tail] = text.split('::');
  const a = head ? head.split(':') : [];
  const b = tail !== undefined ? (tail ? tail.split(':') : []) : [];
  const missing = 8 - a.length - b.length;
  if (tail === undefined ? a.length !== 8 : missing < 0) return null;
  const groups = [...a, ...Array(tail === undefined ? 0 : missing).fill('0'), ...b].map((g) =>
    parseInt(g, 16),
  );
  return groups.length === 8 && groups.every((g) => g >= 0 && g <= 0xffff) ? groups : null;
}

const v4From = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;

export function isBlockedAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return blocked.check(ip, 'ipv4');
  if (family !== 6) return true; // não é IP: quem chama deve resolver o nome antes
  if (blocked.check(ip, 'ipv6')) return true;
  const g = ipv6Groups(ip);
  if (!g) return true;
  // ::/96 (IPv4 "compatível", obsoleto) e ::ffff:0:0/96 (mapeado)
  if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0 || g[5] === 0xffff)) {
    return blocked.check(v4From(g[6]!, g[7]!), 'ipv4');
  }
  // NAT64 64:ff9b::/96 — o IPv4 de destino está nos últimos 32 bits
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) {
    return blocked.check(v4From(g[6]!, g[7]!), 'ipv4');
  }
  // 6to4 2002::/16 — o IPv4 está nos bits 16 a 47
  if (g[0] === 0x2002) return blocked.check(v4From(g[1]!, g[2]!), 'ipv4');
  return false;
}
