/**
 * Mensagens de validação em português (zod 4). Importado pelos contratos da API, que valem no
 * servidor e no navegador: "Dados inválidos em “to”: Grande demais…" em vez do texto em inglês.
 */
import { z } from 'zod';

z.config(z.locales.ptBR());
