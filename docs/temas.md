# Temas e marca da empresa

O Inspetor de E-mails aceita temas, como o Chrome e o Thunderbird: dá para usar um tema pronto, um
tema da comunidade ou criar o tema da própria empresa, com logo, nome e cores.

## Para quem usa

- **Abrir:** ícone de paleta no rodapé da barra lateral, ou menu de tema → "Temas e logo da empresa…".
- **Temas prontos:** Padrão, Oceano, Floresta, Terracota, Grafite e Alto contraste, cada um com modo
  claro e escuro. Mais os temas enviados pela comunidade.
- **Tema da empresa:** "Criar tema a partir do atual" abre o editor:
  - nome da empresa (aparece no topo da barra lateral e na aba do navegador);
  - logo (PNG, JPEG, WebP ou SVG; imagens grandes são reduzidas sozinhas) e uma logo opcional para o
    modo escuro. A logo também vira o ícone da aba do navegador;
  - cores dos modos claro e escuro, cantos e fonte, com prévia ao vivo dos dois modos;
  - avisos quando alguma combinação de cores fica difícil de ler (contraste abaixo de 4,5:1).
- **Compartilhar:** "Exportar arquivo" gera um `.inspetor-tema.json`. Quem receber usa "Importar tema".
- O tema fica guardado **neste navegador**. Com o login da equipe (0.22.0), o administrador define o
  tema da empresa uma vez e ele vale para toda a equipe ([caixa-da-equipe.md](caixa-da-equipe.md#tema-da-empresa-administrador)).

**O que um tema nunca muda:** as cores de alerta (golpe, suspeito, spam, atenção). Assim um golpe
nunca parece um e-mail normal, em nenhum tema.

## Formato do arquivo (versão 1)

Um tema é só dados (JSON). Esquema completo: [`src/themes/schema-v1.json`](../src/themes/schema-v1.json).

```json
{
  "format": 1,
  "id": "gm-imoveis",
  "name": "GM Imóveis",
  "author": "GM Imóveis",
  "version": "1.0.0",
  "license": "CC0-1.0",
  "colors": {
    "light": { "primary": "#0b5cad", "sidebar": "#eef5fc", "sidebarForeground": "#0d2238" },
    "dark": { "primary": "#6cb4ff", "background": "#0b1622", "foreground": "#e6eef7" }
  },
  "radius": 0.625,
  "font": "geist",
  "brand": { "name": "GM Imóveis", "logo": "data:image/png;base64,..." }
}
```

| Campo                                         | Obrigatório | Regras                                                                               |
| --------------------------------------------- | ----------- | ------------------------------------------------------------------------------------ |
| `format`                                      | sim         | Sempre `1` nesta versão. Um formato maior é recusado com o aviso de atualizar o app. |
| `id`                                          | sim         | 2 a 64 caracteres: letras minúsculas, números e hífen.                               |
| `name`                                        | sim         | Até 60 caracteres.                                                                   |
| `author`, `version`, `description`, `license` | não         | Texto curto. `homepage` só com `https://`.                                           |
| `colors.light`, `colors.dark`                 | não         | Só cores em hexadecimal (`#1a73e8`). O que faltar usa a cor padrão do app.           |
| `radius`                                      | não         | Cantos em rem, de 0 a 1,5.                                                           |
| `font`                                        | não         | `geist`, `sistema` ou `serifada` (fontes que já vêm com o app; nada é baixado).      |
| `brand`                                       | não         | `name`, `logo` e `logoDark` (data URL de imagem, até 256 KB cada).                   |

Cores disponíveis: `primary`, `primaryForeground`, `background`, `foreground`, `card`, `sidebar`,
`sidebarForeground`, `accent`, `muted`, `mutedForeground`, `border`. Se `primaryForeground` ou
`sidebarForeground` faltarem, o app escolhe branco ou preto, o que tiver mais contraste.

## Segurança

- **Sem código:** não há CSS nem script no formato. Campos desconhecidos são ignorados com aviso, e cores
  que não são hexadecimais são recusadas, então um tema não consegue esconder botões nem alertas.
- **Logo controlada:** só PNG, JPEG, WebP ou SVG, até 256 KB, exibida como imagem (`<img>`), onde um SVG
  não executa scripts.
- **Arquivo importado** passa pela mesma validação, tem limite de 1 MB e nunca substitui um tema do app.
- **Temas da galeria não têm marca:** logos e nomes de empresa só valem no tema da própria empresa, para
  ninguém distribuir a marca de outra pessoa.

## Enviar um tema para a comunidade

1. Crie o tema no editor e exporte o arquivo.
2. Coloque em `src/themes/community/<id>.json`, sem o campo `brand`, com `author` e uma licença aberta.
3. `npm run test` confere formato, nome do arquivo, licença e contraste AA nos dois modos.
4. Abra um pull request com uma captura da prévia. Detalhes em
   [`src/themes/community/README.md`](../src/themes/community/README.md).

## Próximos passos

| Quando             | O que entra                                                                                                                |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| R0 (0.5.0, pronto) | Temas prontos, editor com logo, importar e exportar arquivo, galeria da comunidade embutida                                |
| R1 (pronto)        | Tema da empresa no servidor, definido pelo administrador para toda a equipe (PLT-16, 0.22.0); assinatura com logo (PRD-10) |
| R3                 | Galeria online da comunidade dentro do app, com revisão, avaliações e verificação de autoria (OSS-04)                      |
| Ideias             | Cor ou logo por conta de e-mail, para separar empresas diferentes na mesma tela; papel de parede leve                      |

Decisão de arquitetura: [ADR-0008](adr/0008-temas.md).
