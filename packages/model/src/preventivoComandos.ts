import type { Mep029Command } from './mep029Commands.ts';
import { normalizarCoberturaPreventiva, type CoberturaPreventivaVista } from './preventivoCobertura.ts';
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

function aplicarCoberturaPreventiva(p: Project, c: Extract<Mep029Command, { type: 'setCoberturaPreventivaVista' }>): void {
  const cobertura = normalizarCoberturaPreventiva(c.cobertura);
  let alvo: { coberturaPreventiva?: CoberturaPreventivaVista };
  switch (c.alvo.tipo) {
    case 'nivel': {
      const l = p.levels.find((x) => x.id === c.alvo.id);
      if (!l) throw new Error('Nível inexistente: ' + c.alvo.id);
      alvo = l;
      break;
    }
    case 'planta': {
      const v = p.planViews?.find((x) => x.id === c.alvo.id);
      if (!v) throw new Error('Planta inexistente: ' + c.alvo.id);
      alvo = v;
      break;
    }
    default:
      throw new Error('Tipo de vista inválido para a cobertura do preventivo: ' + String((c.alvo as { tipo?: unknown }).tipo));
  }
  if (cobertura === undefined) delete alvo.coberturaPreventiva;
  else alvo.coberturaPreventiva = cobertura;
}

/** Comandos do preventivo (0.3.0): especificação por equipamento, notas gerais e cobertura por vista. */
export function aplicarComandoPreventivo(
  p: Project,
  c: Extract<Mep029Command, { type: 'setPreventivoEspecificacao' | 'setPreventivoNotasGerais' | 'setCoberturaPreventivaVista' }>,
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
    case 'setCoberturaPreventivaVista':
      aplicarCoberturaPreventiva(p, c);
      break;
  }
}
