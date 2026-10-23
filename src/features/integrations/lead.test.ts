import { senderName } from './lead';

describe('nome do remetente para o cadastro', () => {
  it('usa o nome do "De", sem aspas', () => {
    expect(senderName('"Maria Souza"', 'maria@x.com')).toBe('Maria Souza');
    expect(senderName('João Lima', 'joao@x.com')).toBe('João Lima');
  });
  it('sem nome (ou com o próprio endereço no nome), monta a partir do e-mail', () => {
    expect(senderName('', 'maria.souza@x.com')).toBe('Maria Souza');
    expect(senderName('maria.souza@x.com', 'maria.souza@x.com')).toBe('Maria Souza');
    expect(senderName(undefined, 'contato_lima-eng@x.com')).toBe('Contato Lima Eng');
  });
});
