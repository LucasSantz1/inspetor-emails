# Temas da comunidade

Cada arquivo `.json` desta pasta aparece no app, na galeria "Da comunidade". Para enviar o seu:

1. Crie o tema no app (Aparência → Editor) e use **Exportar arquivo**.
2. Renomeie para `<id>.json` (o mesmo `id` de dentro do arquivo) e coloque nesta pasta.
3. Remova o campo `brand`: temas da galeria não levam logo nem nome de empresa.
4. Defina `author` e uma licença aberta em `license` (ex.: `CC0-1.0` ou `CC-BY-4.0`).
5. Rode `npm run test`: o teste confere o formato e o contraste mínimo (4,5:1) nos modos claro e escuro.
6. Abra um pull request com uma captura de tela da prévia.

Guia completo: [docs/temas.md](../../../docs/temas.md).
