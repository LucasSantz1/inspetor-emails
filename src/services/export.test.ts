import { inspectedFrom } from '@/test/fixtures';
import { buildCsv, buildFlaggedList, csvCell, safeFileName } from './export';

describe('exportações', () => {
  const emails = inspectedFrom([
    { fileName: 'ok.eml', ...{ from: 'Meta <a@facebookmail.com>', subject: 'Aviso', text: 'oi' } },
    {
      fileName: 'golpe.eml',
      ...{
        from: 'Bradesco <x@neobrasil2.com>',
        subject: 'Recadastro TOKEN',
        text: 'Atualize seus dados cadastrais',
      },
    },
  ]);

  it('neutraliza fórmulas e escapa aspas no CSV', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('linha1\nlinha2')).toBe('"linha1 linha2"');
  });

  it('CSV começa com BOM, cabeçalho e ordena por gravidade', () => {
    const csv = buildCsv(emails);
    expect(csv.startsWith('\uFEFF"Arquivo";')).toBe(true);
    const lines = csv.split('\r\n');
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain('"golpe.eml"');
  });

  it('lista apenas arquivos problemáticos', () => {
    const list = buildFlaggedList(emails);
    expect(list).toContain('golpe.eml');
    expect(list).not.toContain('ok.eml');
    expect(buildFlaggedList([emails[0]!])).toMatch(/^Nenhum/);
  });

  it('gera nomes de arquivo seguros', () => {
    expect(safeFileName('Lote de 16/10 às 11:20')).toBe('lote-de-16-10-as-11-20');
    expect(safeFileName('///')).toBe('pasta');
  });
});
