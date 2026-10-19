import { PNG } from 'pngjs';
import QRCode from 'qrcode';
import { decodeRgba } from '@/services/qr-decoder';
import { buildEml, type EmlOptions } from '@/test/eml-builder';
import { analyzeEmail } from '../analysis/engine.js';
import { parseEmail } from '../parse-email.js';
import { extractImages, parsePix, qrFromText } from '../qr/qr.js';
import type { ParsedEmail } from '../types.js';

const tlv = (id: string, v: string) => `${id}${String(v.length).padStart(2, '0')}${v}`;
const PIX =
  tlv('00', '01') +
  tlv('26', tlv('00', 'br.gov.bcb.pix') + tlv('01', 'financeiro@golpe-aluguel.com')) +
  tlv('52', '0000') +
  tlv('53', '986') +
  tlv('54', '1850.00') +
  tlv('58', 'BR') +
  tlv('59', 'JOAO DA SILVA') +
  tlv('60', 'SAO PAULO') +
  tlv('62', tlv('05', '***')) +
  '6304ABCD';

async function qrPngBase64(text: string): Promise<string> {
  return (await QRCode.toBuffer(text, { type: 'png', margin: 2, scale: 6 })).toString('base64');
}

describe('QR Code: leitura (SEG-08)', () => {
  it('jsQR lê um QR Code de verdade a partir dos pixels', async () => {
    const png = PNG.sync.read(Buffer.from(await qrPngBase64('https://golpe.example/pagar'), 'base64'));
    expect(await decodeRgba(new Uint8ClampedArray(png.data), png.width, png.height)).toBe(
      'https://golpe.example/pagar',
    );
  });

  it('separa imagens anexadas, embutidas e em data:, e ignora pixels de rastreio', async () => {
    const qr = await qrPngBase64('https://exemplo.com.br');
    const raw = buildEml({
      html: `<p>Pague pelo QR</p><img src="cid:qr1"><img src="data:image/png;base64,${qr}">`,
      attachments: [
        { name: 'boleto.png', mimeType: 'image/png', base64: qr },
        { name: 'qr1.png', mimeType: 'image/png', base64: qr, contentId: 'qr1' },
        { name: 'pixel.gif', mimeType: 'image/gif', base64: 'R0lGODlhAQABAAAAACw=' },
      ],
    });
    const images = extractImages(raw);
    expect(images.map((i) => i.name).sort()).toEqual(['boleto.png', 'imagem no corpo do e-mail', 'qr1.png']);
  });

  it('interpreta Pix copia e cola e endereço web', () => {
    expect(parsePix(PIX)).toEqual({
      key: 'financeiro@golpe-aluguel.com',
      name: 'JOAO DA SILVA',
      city: 'SAO PAULO',
      amount: '1850.00',
      url: null,
    });
    expect(parsePix('https://exemplo.com')).toBeNull();
    const web = qrFromText('https://bit.ly/abc', 'img.png');
    expect(web.link?.host).toBe('bit.ly');
    expect(web.link?.flags).toContain('shortener');
  });
});

describe('QR Code: análise (SEG-08)', () => {
  const withQr = (o: EmlOptions, texts: string[]): ParsedEmail => ({
    ...parseEmail(buildEml(o), 'm.eml'),
    qrCodes: texts.map((t) => qrFromText(t, 'imagem.png')),
  });
  const qrSignals = (p: ParsedEmail) => analyzeEmail(p).signals.filter((s) => s.ruleId === 'qr-code');

  it('QR para hospedagem genérica vira alerta forte', () => {
    const p = withQr(
      {
        from: 'Condomínio <adm@condominio.com.br>',
        subject: 'Boleto',
        text: 'Escaneie o QR Code para pagar.',
      },
      ['https://pagamento-condominio.pages.dev/boleto'],
    );
    const [s] = qrSignals(p);
    expect(s!.tone).toBe('danger');
    expect(s!.message).toContain('pagamento-condominio.pages.dev');
  });

  it('pede para escanear e leva a outro site: alerta', () => {
    const p = withQr(
      {
        from: 'RH <rh@imobiliaria.com.br>',
        subject: 'Benefícios',
        text: 'Aponte a câmera e escaneie o QR Code.',
      },
      ['https://beneficios-portal.com.br/login'],
    );
    expect(qrSignals(p)[0]!.tone).toBe('warning');
  });

  it('Pix: mostra o recebedor; com remetente falso, alerta forte', () => {
    const ok = withQr({ from: 'Ana <ana@cliente.com.br>', subject: 'Sinal', text: 'Segue o QR do Pix.' }, [
      PIX,
    ]);
    expect(qrSignals(ok)[0]!.message).toContain('JOAO DA SILVA');
    expect(qrSignals(ok)[0]!.tone).toBe('warning');
    const fake = withQr(
      {
        from: 'Banco do Brasil <cobranca@bb-pagamentos.top>',
        subject: 'Pague hoje',
        text: 'Pague pelo Pix.',
      },
      [PIX],
    );
    expect(qrSignals(fake)[0]!.tone).toBe('danger');
  });
});

describe('troca de Pix (golpe do aluguel)', () => {
  it('"novo Pix" com QR de Pix vira alerta forte, mesmo de remetente sem outros sinais', () => {
    const p: ParsedEmail = {
      ...parseEmail(
        buildEml({
          from: 'Proprietário <joao.silva.aluguel@gmail.com>',
          subject: 'Novo Pix para o aluguel',
          text: 'Olá, a partir deste mês o aluguel deve ser pago neste novo Pix (QR em anexo).',
        }),
        'm.eml',
      ),
      qrCodes: [qrFromText(PIX, 'qrcode.png')],
    };
    const a = analyzeEmail(p);
    expect(a.signals.find((s) => s.ruleId === 'bank-change')).toBeTruthy();
    expect(a.signals.find((s) => s.ruleId === 'qr-code')!.tone).toBe('danger');
    expect(['golpe', 'suspeito']).toContain(a.level);
  });
});

it('"nova chave do apartamento" não é troca de Pix', () => {
  const a = analyzeEmail(
    parseEmail(
      buildEml({
        from: 'Ana <ana@cliente.com.br>',
        subject: 'Chaves',
        text: 'Retirei a nova chave do apartamento. O aluguel continua no mesmo Pix de sempre.',
      }),
      'm.eml',
    ),
  );
  expect(a.signals.find((s) => s.ruleId === 'bank-change')).toBeUndefined();
});

describe('proteção contra imagem gigante', () => {
  it('lê o tamanho do cabeçalho sem decodificar e recusa bomba de pixels', async () => {
    const { imageDimensions, MAX_PIXELS } = await import('@/services/qr-decoder');
    const png = Buffer.from(await qrPngBase64('x'), 'base64');
    const dims = PNG.sync.read(png);
    expect(imageDimensions(new Uint8Array(png))).toEqual({ width: dims.width, height: dims.height });
    // cabeçalho PNG adulterado: 60000 × 60000 pixels num arquivo minúsculo
    const bomb = new Uint8Array(png);
    const view = new DataView(bomb.buffer);
    view.setUint32(16, 60000);
    view.setUint32(20, 60000);
    const d = imageDimensions(bomb)!;
    expect(d.width * d.height).toBeGreaterThan(MAX_PIXELS);
    expect(imageDimensions(new Uint8Array([1, 2, 3, 4]))).toBeNull();
  });
});
