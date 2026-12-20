import type { Component, Id } from './types.ts';
import { ALTURA_MODULO_PADRAO_MM, LARGURA_MODULO_DIN_MM } from './quadroCapacidade.ts';
import type { ModuloQuadro } from './quadroModulos.ts';
import type { PenteQuadro, TrilhoQuadro } from './quadroTipos.ts';
import { alturaDoTrilhoMm, polosOcupadosDoModulo, type ProblemaInteriorQuadro } from './quadroTrilhos.ts';

/*
 * Posicionamento dos módulos e barramentos pente nos trilhos configuráveis do quadro (ficha elet-quadro-trilhos):
 * compactar, empurrar vizinhos, pentes e limites de fileira. Funções puras, sem alterar o projeto.
 */

/** Compacta um trilho: mantém a ordem dos módulos e os encosta à esquerda (slot 0, sem vãos). */
export function compactarTrilhoQuadro(
  modulos: readonly ModuloQuadro[],
  trilho: number,
  comprimentoModulos: number,
): { ok: true; modulos: ModuloQuadro[] } | { ok: false; codigo: string; mensagem: string } {
  const doTrilho = modulos
    .map((m, ordem) => ({ m, ordem }))
    .filter((x) => (x.m.trilho ?? 1) === trilho && x.m.slot !== undefined)
    .sort((a, b) => (a.m.slot! - b.m.slot!) || a.ordem - b.ordem);
  let cursor = 0;
  const pos = new Map<Id, number>();
  for (const { m } of doTrilho) {
    const p = polosOcupadosDoModulo(m);
    if (cursor + p > comprimentoModulos) {
      return { ok: false, codigo: 'quadro-trilho-excede', mensagem: `O trilho ${trilho} não comporta todos os módulos (${comprimentoModulos} posições).` };
    }
    pos.set(m.id, cursor);
    cursor += p;
  }
  return {
    ok: true,
    modulos: modulos.map((m) => (pos.has(m.id) ? { ...m, trilho, slot: pos.get(m.id)! } : m)),
  };
}

/**
 * Move um módulo empurrando os vizinhos do trilho de destino para a direita quando necessário. Outros trilhos ficam
 * intactos. Falha com estouro quando a soma não cabe no trilho.
 */
export function moverModuloEmpurrando(
  modulos: readonly ModuloQuadro[],
  moduloId: Id,
  trilho: number,
  slot: number,
  comprimentoModulos: number,
): { ok: true; modulos: ModuloQuadro[] } | { ok: false; codigo: string; mensagem: string } {
  const alvo = modulos.find((m) => m.id === moduloId);
  if (!alvo) return { ok: false, codigo: 'inexistente', mensagem: `Módulo inexistente no quadro: ${moduloId}` };
  if (!Number.isInteger(slot) || slot < 0) return { ok: false, codigo: 'quadro-slot-invalido', mensagem: 'Posição inválida no trilho.' };
  const larguraAlvo = polosOcupadosDoModulo(alvo);
  if (slot + larguraAlvo > comprimentoModulos) {
    return { ok: false, codigo: 'quadro-trilho-excede', mensagem: `O módulo ocupa ${larguraAlvo} posição(ões) e estoura o trilho ${trilho} (${comprimentoModulos} posições).` };
  }
  const doTrilho = modulos
    .filter((m) => m.id !== moduloId && (m.trilho ?? 1) === trilho)
    .map((m, ordem) => ({ m, ordem, slot: m.slot ?? ordem }));
  const todos = [
    { m: alvo, ordem: -1, slot, ehAlvo: true },
    ...doTrilho.map((x) => ({ ...x, ehAlvo: false })),
  ].sort((a, b) => (a.slot - b.slot) || (a.ehAlvo ? -1 : b.ehAlvo ? 1 : a.ordem - b.ordem));
  let cursor = 0;
  const pos = new Map<Id, number>();
  for (const x of todos) {
    const s = Math.max(x.slot, cursor);
    const p = polosOcupadosDoModulo(x.m);
    if (s + p > comprimentoModulos) {
      return { ok: false, codigo: 'quadro-trilho-excede', mensagem: `Empurrar os vizinhos faria o trilho ${trilho} passar de ${comprimentoModulos} posições.` };
    }
    pos.set(x.m.id, s);
    cursor = s + p;
  }
  const novos = modulos.map((m) => {
    if (m.id === moduloId) return { ...m, trilho, slot: pos.get(m.id)! };
    if (pos.has(m.id)) return { ...m, trilho, slot: pos.get(m.id)! };
    return m;
  });
  return { ok: true, modulos: novos };
}

/** Pentes padrão: um pente por trilho cobrindo o comprimento útil inteiro. */
export function pentesPadraoDoQuadro(trilhos: readonly TrilhoQuadro[]): PenteQuadro[] {
  return trilhos.map((t, i) => ({ trilho: i + 1, inicio: 0, comprimento: Math.max(0, Math.round(t.comprimentoModulos)) }));
}

export function pentesDoQuadro(c: Pick<Component, 'pentesQuadro'>, trilhos: readonly TrilhoQuadro[]): PenteQuadro[] {
  return Array.isArray(c.pentesQuadro) ? c.pentesQuadro : pentesPadraoDoQuadro(trilhos);
}

export function limparPentesDoQuadro(pentes: readonly PenteQuadro[], trilhos: readonly TrilhoQuadro[]): PenteQuadro[] {
  return trilhos.map((t, i) => {
    const p = pentes.find((x) => x.trilho === i + 1);
    const largura = Math.max(0, Math.round(t.comprimentoModulos));
    if (!p) return { trilho: i + 1, inicio: 0, comprimento: largura };
    const inicio = Math.max(0, Math.min(largura, Math.round(p.inicio)));
    const comprimento = Math.max(0, Math.min(largura - inicio, Math.round(p.comprimento)));
    return { trilho: i + 1, inicio, comprimento };
  });
}

/** Validação do barramento pente: limites e módulos fora do alcance (aviso claro). */
export function validarPentesQuadro(
  pentes: readonly PenteQuadro[],
  trilhos: readonly TrilhoQuadro[],
  modulos: readonly ModuloQuadro[],
): ProblemaInteriorQuadro[] {
  const out: ProblemaInteriorQuadro[] = [];
  for (const p of pentes) {
    const t = trilhos[p.trilho - 1];
    if (!t) {
      out.push({ codigo: 'quadro-pente-trilho', severidade: 'erro', mensagem: `O barramento pente aponta para o trilho ${p.trilho}, que não existe.`, trilho: p.trilho });
      continue;
    }
    const cap = Math.max(0, Math.round(t.comprimentoModulos));
    if (!Number.isInteger(p.inicio) || p.inicio < 0 || !Number.isInteger(p.comprimento) || p.comprimento < 0 || p.inicio + p.comprimento > cap) {
      out.push({ codigo: 'quadro-pente-limites', severidade: 'erro', mensagem: `Barramento pente do trilho ${p.trilho}: início ${p.inicio} e comprimento ${p.comprimento} passam das ${cap} posições do trilho.`, trilho: p.trilho });
      continue;
    }
    for (const m of modulos) {
      if ((m.trilho ?? 1) !== p.trilho || m.slot === undefined) continue;
      const inicio = m.slot;
      const fim = m.slot + polosOcupadosDoModulo(m);
      if (inicio < p.inicio || fim > p.inicio + p.comprimento) {
        out.push({
          codigo: 'quadro-pente-fora-alcance',
          severidade: 'aviso',
          mensagem: `O módulo "${m.rotulo?.trim() || m.id}" fica fora do alcance do barramento pente do trilho ${p.trilho} (posições ${p.inicio + 1} a ${p.inicio + p.comprimento}).`,
          trilho: p.trilho,
          moduloId: m.id,
        });
      }
    }
  }
  return out;
}

/** Distância entre o eixo de um trilho e o limite mais próximo da caixa (mm). */
export function folgaVerticalDoTrilhoMm(t: Pick<TrilhoQuadro, 'z' | 'tipo'>, A: number): number {
  const h = alturaDoTrilhoMm(t.tipo) / 2;
  return Math.min(t.z - h, A - (t.z + h));
}

/** Altura mínima para uma fileira com módulos do tipo informado (para mensagens de limite). */
export function alturaNecessariaDaFileiraMm(tipoModulo?: string): number {
  if (tipoModulo === 'GERAL') return 100;
  if (tipoModulo === 'DR2P' || tipoModulo === 'DR4P' || tipoModulo === 'DPS' || tipoModulo === 'SECCIONADOR' || tipoModulo === 'CONTATOR') return 90;
  return ALTURA_MODULO_PADRAO_MM;
}

export const TRILHOS_QUADRO_LARGURA_MODULO_MM = LARGURA_MODULO_DIN_MM;
