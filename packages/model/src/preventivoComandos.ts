import type { Mep029Command } from './mep029Commands.ts';
import { CAMPOS_ESPECIFICACAO, EQUIPAMENTOS_ESPECIFICACAO, type CampoEspecificacao, type EquipamentoEspecificacao } from './preventivoEspecificacoes.ts';
import type { Project } from './types.ts';

function validarEquipamentoPreventivo(eq: unknown): EquipamentoEspecificacao {
  if (typeof eq !== 'string' || !(EQUIPAMENTOS_ESPECIFICACAO as readonly string[]).includes(eq)) throw new Error('Equipamento do preventivo inválido: ' + String(eq));
  return eq as EquipamentoEspecificacao;
}

function validarCampoPreventivo(campo: unknown): CampoEspecificacao {
  if (typeof campo !== 'string' || !(CAMPOS_ESPECIFICACAO as readonly string[]).includes(campo)) throw new Error('Campo de especificação inválido: ' + String(campo));
  return campo as CampoEspecificacao;
}

/** Comandos do preventivo (0.3.0): especificação por equipamento e notas gerais. */
export function aplicarComandoPreventivo(
  p: Project,
  c: Extract<Mep029Command, { type: 'setPreventivoEspecificacao' | 'setPreventivoNotasGerais' }>,
): void {
  switch (c.type) {
    case 'setPreventivoEspecificacao': {
      const equipamento = validarEquipamentoPreventivo(c.equipamento);
      const campo = validarCampoPreventivo(c.campo);
      if (typeof c.valor !== 'string') throw new Error('O valor da especificação precisa ser texto.');
      if (c.valor.length > 400) throw new Error('O valor da especificação é longo demais.');
      const eqs = { ...(p.preventivoEspecificacoes ?? {}) };
      eqs[equipamento] = { ...(eqs[equipamento] ?? {}), [campo]: c.valor };
      p.preventivoEspecificacoes = eqs;
      break;
    }
    case 'setPreventivoNotasGerais': {
      if (c.linhas === undefined) {
        delete p.preventivoNotasGerais;
        break;
      }
      if (!Array.isArray(c.linhas) || !c.linhas.every((x) => typeof x === 'string')) throw new Error('As notas gerais precisam ser uma lista de textos.');
      if (c.linhas.some((x) => x.length > 400)) throw new Error('Uma nota geral é longa demais.');
      p.preventivoNotasGerais = [...c.linhas];
      break;
    }
  }
}
