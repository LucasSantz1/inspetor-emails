# 0008 · Temas como dados, em formato aberto

- Status: aceita
- Data: 2026-10-17

## Contexto

As empresas querem o Inspetor com a própria cara (logo, nome, cores), e a comunidade deve poder criar e
distribuir temas, como no Chrome e no Thunderbird. Ao mesmo tempo, o app é uma ferramenta de segurança:
um tema não pode esconder um alerta de golpe nem executar código.

## Decisão

- Tema é um arquivo JSON versionado (`format: 1`, esquema em `src/themes/schema-v1.json`) com cores em
  hexadecimal, cantos, uma fonte da lista e a marca. **Nada de CSS ou script.**
- As cores de risco ficam fora do tema.
- Uma única validação (`src/themes/validate.ts`) vale para temas do app, da comunidade, importados e
  salvos.
- O tema vira variáveis CSS do shadcn/ui; uma cópia fica no armazenamento local para aplicar antes do
  primeiro desenho da tela (sem "flash").
- Distribuição em fases: (1) arquivo exportado e pasta `src/themes/community/` por pull request;
  (2) tema da empresa no banco, definido pelo administrador; (3) galeria online com curadoria.
- Temas da galeria não levam marca (logo ou nome de empresa).

## Consequências

- Criar um tema não exige saber programar, e revisar um tema da comunidade é ler um JSON curto.
- Mudanças no formato geram `format: 2`, com conversão automática do formato 1.
- Logos ficam limitadas a 256 KB para caber no armazenamento do navegador; no servidor (R1) passam para
  o armazenamento de arquivos.
