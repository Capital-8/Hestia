import type { EscolhaReconhecimento, EscolhasReconhecimento } from '@hestia/io';
import { safeGet, safeRemove, safeSet } from './storage.ts';

/**
 * Preferências do programa para a conferência das famílias de um IFC importado. Guarda SÓ a chave estável
 * texto+classe e a escolha (família/tipo ou "manter objeto"), nunca o arquivo, o nome do projeto ou dados do cliente.
 */
export const CHAVE_PREFERENCIAS_IFC = 'hestia.ifcEscolhasReconhecimento.v1';

export type EscolhaLembrada = EscolhaReconhecimento;
export type EscolhasLembradas = Record<string, EscolhaLembrada>;

function escolhaValida(valor: unknown): EscolhaLembrada | null {
  if (valor === 'generico') return 'generico';
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return null;
  const o = valor as { familyId?: unknown; typeId?: unknown };
  if (typeof o.familyId !== 'string' || o.familyId.trim() === '') return null;
  if (o.typeId !== undefined && o.typeId !== null && typeof o.typeId !== 'string') return null;
  return o.typeId === undefined
    ? { familyId: o.familyId }
    : { familyId: o.familyId, typeId: o.typeId };
}

/** Lê as escolhas lembradas; JSON inválido ou entrada estranha é ignorada (nunca lança). */
export function lerEscolhasLembradas(): EscolhasLembradas {
  const raw = safeGet(CHAVE_PREFERENCIAS_IFC);
  if (!raw) return {};
  try {
    const bruto: unknown = JSON.parse(raw);
    if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) return {};
    const out: EscolhasLembradas = {};
    for (const [chave, valor] of Object.entries(bruto as Record<string, unknown>)) {
      if (!chave.trim()) continue;
      const valida = escolhaValida(valor);
      if (valida) out[chave] = valida;
    }
    return out;
  } catch {
    return {};
  }
}

function gravar(mapa: EscolhasLembradas): EscolhasLembradas {
  const limpo: EscolhasLembradas = {};
  for (const [chave, valor] of Object.entries(mapa)) {
    const valida = escolhaValida(valor);
    if (chave.trim() && valida) limpo[chave] = valida;
  }
  if (Object.keys(limpo).length === 0) safeRemove(CHAVE_PREFERENCIAS_IFC);
  else safeSet(CHAVE_PREFERENCIAS_IFC, JSON.stringify(limpo));
  return limpo;
}

/** Grava o mapa inteiro (usado para limpar/restaurar; prefere as ações abaixo). */
export function gravarEscolhasLembradas(escolhas: EscolhasLembradas): EscolhasLembradas {
  return gravar(escolhas);
}

/**
 * Acrescenta/atualiza as escolhas atuais das linhas da janela nas preferências, preservando as lembradas de outros
 * arquivos. A chave é a do grupo (texto+classe); nenhum nome de arquivo/projeto entra aqui.
 */
export function lembrarEscolhas(
  linhas: readonly { chave: string }[],
  alvos: Readonly<Record<string, EscolhaLembrada>>,
): EscolhasLembradas {
  const mapa = lerEscolhasLembradas();
  for (const linha of linhas) {
    const alvo = alvos[linha.chave];
    if (!alvo) continue;
    const valida = escolhaValida(alvo);
    if (valida) mapa[linha.chave] = valida;
  }
  return gravar(mapa);
}

/** Esquece a lembrança de uma chave específica. */
export function esquecerEscolha(chave: string): EscolhasLembradas {
  const mapa = lerEscolhasLembradas();
  delete mapa[chave];
  return gravar(mapa);
}

/** Esquece todas as escolhas lembradas (botão "Esquecer"). */
export function esquecerTodasEscolhas(): EscolhasLembradas {
  safeRemove(CHAVE_PREFERENCIAS_IFC);
  return {};
}

/** Escolhas aplicadas automaticamente na próxima importação IFC. */
export function escolhasParaImportacao(): EscolhasReconhecimento {
  return lerEscolhasLembradas();
}
