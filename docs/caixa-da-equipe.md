# Caixa da equipe, notas internas, tema e política da empresa

Recursos do login da equipe (precisam do banco de dados; veja [login-da-equipe.md](login-da-equipe.md)).
Decisões técnicas no [ADR-0015](adr/0015-caixa-da-equipe-tema-e-politica.md).

## Caixa da equipe (contato@)

Uma conta da empresa atendida por várias pessoas, sem ninguém responder duas vezes ao mesmo cliente.

### Configurar (administrador ou gestor)

1. **Configurações → Caixas da equipe → Nova caixa da equipe.**
2. Informe o e-mail, a senha e os servidores (o app sugere `mail.seudominio`). Ao criar, o app testa
   a conexão antes de guardar.
3. Marque **quem participa**. Só essas pessoas veem a caixa, as conversas e as notas. Quem configura
   não lê a caixa se não estiver na lista.
4. Opcional: nome do remetente (ex.: "Imobiliária Exemplo") e a assinatura da caixa.

A senha fica cifrada no servidor e nunca volta para o navegador. Tirar alguém da lista vale na hora:
a pessoa para de receber e a cópia das mensagens sai do navegador dela.

### Atender (quem participa)

- A caixa aparece no topo da barra lateral, com o ícone da equipe.
- Na Caixa de Entrada, os filtros **Abertas · Minhas · Sem responsável · Todas** separam o trabalho.
  Cada conversa mostra o **status** (Novo, Em andamento, Resolvido), o **responsável** e quem está
  respondendo agora.
- Ao abrir uma conversa, o painel **Atendimento da equipe** permite:
  - **Assumir** (vira "Comigo" e passa para "Em andamento");
  - mudar o status ou passar para outra pessoa;
  - ler e escrever **notas internas**.
- Resolvida em que o cliente escreveu de novo aparece como **Reaberta**.

### Resposta em duplicidade

- Abriu a resposta: quem está na mesma conversa vê "Fulano está respondendo".
- Abriu a resposta e outra pessoa já respondeu: a janela mostra o aviso.
- Na hora de enviar, se alguém respondeu depois que você abriu a janela, o app pergunta antes de
  mandar.
- Responder pela caixa marca a conversa como "Em andamento" e, se ninguém tinha assumido, ela fica
  com quem respondeu.

### Notas internas e menções

- As notas ficam no servidor do app e **nunca vão para o cliente**.
- Digite `@` para chamar um colega que participa da caixa; ele recebe o aviso na hora (mesmo em outra
  réplica do servidor) e vê o número de menções na barra lateral.
- Só quem escreveu apaga a própria nota. O auditor lê as notas, mas não escreve.
- A trilha registra que houve nota e quantas menções, nunca o texto.

## Tema da empresa (administrador)

Em **Configurações → Aparência**, escolha ou crie o tema (logo, cores) e clique em **Usar “…” para
toda a equipe**. Quem estiver com o app aberto vê a troca na hora. Cada pessoa continua escolhendo
claro, escuro ou igual ao sistema. **Tirar o tema da empresa** volta cada um ao tema que tinha
escolhido.

## Política do cofre (administrador)

Em **Configurações → Segurança → Política da empresa**:

- **Exigir o cofre em todo navegador:** quem ainda não tem cofre precisa criar a senha antes de
  continuar usando o app (inclusive o administrador).
- **Bloqueio automático:** no máximo 5, 15, 30 ou 60 minutos sem uso. O app ajusta sozinho quem
  estava acima disso (ou em "nunca") e não deixa escolher mais.

O administrador e o gestor veem **quem cumpre**: cada navegador informa só se o cofre está ligado e o
tempo de bloqueio (e um id aleatório do navegador, sem dado pessoal). Contam os navegadores usados na
última semana; os que não aparecem há 30 dias saem do relatório e, depois de 90, são apagados.

## Permissões

| Cargo         | Caixa da equipe                                 | Notas        | Tema e política         |
| ------------- | ----------------------------------------------- | ------------ | ----------------------- |
| Administrador | configura; atende se participar                 | lê e escreve | define                  |
| Gestor        | configura; atende se participar                 | lê e escreve | vê o relatório do cofre |
| Corretor      | atende se participar                            | lê e escreve | —                       |
| Auditor       | lê se participar (não responde nem muda status) | só lê        | —                       |
