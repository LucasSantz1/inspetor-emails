# 0006 · AGPL-3.0 no núcleo e módulos comerciais em `ee/`

- Status: aceita (a validar com advogado antes da 1.0)
- Data: 2026-10-16

## Decisão

- Núcleo sob AGPL-3.0: quem oferecer o Inspetor pela rede precisa disponibilizar o código das suas
  mudanças. O app mostra o link "Código aberto" quando `SOURCE_URL` é definido.
- Módulos comerciais futuros ficam em `ee/`, com licença própria. O núcleo funciona inteiro sem eles.
- Contribuições com DCO (`Signed-off-by`), sem cessão de direitos.
- Regra de ouro: funcionalidade de proteção nunca vai para `ee/`.

## Consequências

- Empresas podem usar e modificar o Inspetor no próprio servidor sem custo.
- Concorrentes não podem fechar o código e vender como serviço.
