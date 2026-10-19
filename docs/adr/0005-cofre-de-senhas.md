# 0005 · Cofre de senhas com cifra de envelope

- Status: proposta (entra na R1, história PLT-08)
- Data: 2026-10-16

## Contexto

Para receber e-mails em tempo real sem o navegador aberto, o servidor precisa da senha da conta de
e-mail. Hoje a senha fica cifrada só no navegador e passa pelo servidor a cada pedido, sem ser gravada.

## Decisão

- Cada senha é cifrada com uma chave de dados própria (AES-256-GCM); a chave de dados é cifrada por uma
  chave mestra que fica fora do banco (arquivo protegido ou KMS).
- Só o worker decifra; a API nunca devolve a senha.
- Onde o provedor permitir (Google, Microsoft), OAuth2 substitui a senha.

## Consequências

- Rotação da chave mestra documentada e testada.
- Teste de invasão externo antes da 1.0 (OPS-04) cobre este cofre.
