# 0012 · Acesso simples: usuário e senha, cadastro pelo administrador

- Status: aceita (versão 0.14.0); substitui os convites por link do ADR-0011
- Data: 2026-10-19

## Contexto

Na 0.13 a pessoa entrava com e-mail e senha, e o administrador convidava por link. Na prática o
fluxo confundiu: o link precisava ser compartilhado, vencia em poucos dias, o token ficava depois
do `#` e o administrador não sabia explicar o que a pessoa ia ver. O pedido foi deixar o acesso
"igual a um webmail": usuário e senha, com a verificação em duas etapas opcional.

Foram consideradas duas formas:

1. **Entrar com o e-mail e a senha do próprio e-mail** (como o Roundcube, autenticando no IMAP).
2. **Usuário e senha do próprio app**, cadastrados pelo administrador.

Escolhida a 2, por decisão do dono do produto: a conta de e-mail continua conectada à parte,
dentro do app, e o acesso ao Inspetor é independente do servidor de e-mail.

## Decisão

- **Login por usuário** (`usuarios.usuario`, citext, único na instalação). Usuário novo: de 3 a 40
  caracteres `[a-z0-9._-]`, sugerido a partir do nome (`Ana Souza` → `ana.souza`). Quem veio da 0.13
  entra com o e-mail no campo de usuário (a migração copia o e-mail para `usuario`).
- **Cadastro pelo administrador** com **senha temporária** gerada pelo servidor (`abcd-efgh-jkmn`,
  12 sorteios de 31 símbolos sem ambíguos, ≈59 bits), mostrada uma vez. A coluna `trocar_senha`
  marca a pessoa: a sessão só serve para criar a própria senha (`/api/auth/senha-inicial`) ou sair.
  E-mail, CRM e o resto do login respondem `403 TROCAR_SENHA`.
- **Esqueceu a senha:** o administrador gera outra temporária; as sessões da pessoa caem. **Perdeu
  o celular:** o administrador desliga as duas etapas da pessoa. As duas ações vão para a trilha.
- **Sai a tabela `convites`** e as rotas de convite (`0002_acesso_simples`).
- **Duas etapas continua opcional;** a central de segurança mostra como dica, não como alerta.

## Consequências

- Uma tela de entrada só (usuário e senha), sem link para compartilhar.
- O administrador passa a ver (uma vez) uma senha que dá acesso. Mitigações: ela só serve para
  criar a senha definitiva, não abre e-mail nem CRM, e não vai para registros nem auditoria.
- Redefinição de senha por e-mail continua fora (não depende de SMTP configurado no servidor).
