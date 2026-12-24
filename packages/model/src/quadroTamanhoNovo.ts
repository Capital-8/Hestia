import type { Component } from './types.ts';
import { LARGURA_MODULO_DIN_MM } from './quadroCapacidade.ts';
import { DIMENSOES_TIPICAS_ANTERIORES_QUADRO, dimensoesTipicasQuadro } from './quadroModulos.ts';
import { barramentosPadraoLegado, barramentosPadraoNovosDoQuadro, modulosDoBarramentoNoTrilho, normalizarBarramentoParaLeitura } from './quadroBarramentosPosicao.ts';
import { layoutDosModulosDoQuadro } from './quadroGeometria.ts';
import { polosOcupadosDoModulo, type dimensoesBasicasDoQuadro } from './quadroTrilhos.ts';
import { trilhosDistribuidosDoQuadro, trilhosSaoLayoutLegado } from './quadroTrilhosDistribuicao.ts';
import type { BarramentoQuadro, PenteQuadro, TrilhoQuadro } from './quadroTipos.ts';

/*
 * Quadro salvo sem L/A próprios passa à caixa da tabela atual ao ser lido: trilhos, barramentos, módulos e pentes vão
 * junto. O que era padrão da caixa anterior vira o padrão da nova; o que o usuário ajustou é recentralizado.
 */

type Dim = ReturnType<typeof dimensoesBasicasDoQuadro>;

/**
 * Medidas e fileiras que a tabela anterior dava a este quadro. Null quando L ou A são da instância ou a caixa não é a
 * típica atual.
 */
export function dimensoesDaTabelaAnterior(c: Component, dim: Dim): Dim | null {
  if (c.values?.L !== undefined || c.values?.A !== undefined) return null;
  const antes = DIMENSOES_TIPICAS_ANTERIORES_QUADRO[dim.modulosDIN];
  const atual = dimensoesTipicasQuadro(dim.modulosDIN, dim.montagem);
  if (!antes || dim.L !== atual.L || dim.A !== atual.A) return null;
  return {
    ...dim,
    L: antes.L,
    A: antes.A,
    trilhos: c.values?.trilhos === undefined ? antes.trilhos : dim.trilhos,
    posicoesPorTrilho: c.values?.posicoesPorTrilho === undefined ? antes.posicoesPorTrilho : dim.posicoesPorTrilho,
  };
}

const perto = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6;

/** Os trilhos gravados são os que o quadro recebia sozinho nestas medidas (ou o layout antigo delas)? */
function trilhosSaoPadraoDe(trilhos: readonly TrilhoQuadro[], dim: Dim): boolean {
  if (trilhosSaoLayoutLegado(trilhos, dim)) return true;
  const padrao = trilhosDistribuidosDoQuadro(dim);
  return trilhos.length === padrao.length && trilhos.every((t, i) => {
    const q = padrao[i]!;
    return t.id === q.id && perto(t.z, q.z) && perto(t.recuoEsquerdo, q.recuoEsquerdo)
      && perto(t.recuoDireito, q.recuoDireito) && t.comprimentoModulos === q.comprimentoModulos;
  });
}

/** Todos os trilhos ainda centrados na largura da caixa anterior. */
function trilhosDaCaixaAnterior(trilhos: readonly TrilhoQuadro[], anterior: Dim): boolean {
  return trilhos.length > 0 && trilhos.every((t) => {
    const recuo = (anterior.L - t.comprimentoModulos * LARGURA_MODULO_DIN_MM) / 2;
    return perto(t.recuoEsquerdo, recuo) && perto(t.recuoDireito, recuo);
  });
}

function recentralizarTrilhos(trilhos: readonly TrilhoQuadro[], dx: number, dz: number): TrilhoQuadro[] {
  return trilhos.map((t) => ({ ...t, z: t.z + dz, recuoEsquerdo: t.recuoEsquerdo + dx, recuoDireito: t.recuoDireito + dx }));
}

const canonico = (lista: readonly BarramentoQuadro[]): string =>
  JSON.stringify(lista.map((b) => Object.entries(normalizarBarramentoParaLeitura(b)).sort(([x], [y]) => (x < y ? -1 : 1))));

/** A lista é a que as versões anteriores criavam sozinhas na caixa antiga? */
function barramentosSaoPadraoAntigo(lista: readonly BarramentoQuadro[], anterior: Dim, fileiras: readonly number[]): boolean {
  const gravado = canonico(lista);
  const { L, A } = anterior;
  return [barramentosPadraoNovosDoQuadro({ L, A }), barramentosPadraoNovosDoQuadro(anterior), barramentosPadraoNovosDoQuadro(anterior, true), ...fileiras.map((n) => barramentosPadraoLegado(anterior, n))]
    .some((padrao) => canonico(padrao) === gravado);
}

interface Item {
  trilho: number;
  slot: number;
  largura: number;
  moduloId?: string;
  barraId?: string;
}

interface Realocado {
  modulos: Component['modulos'];
  barramentos: BarramentoQuadro[] | undefined;
  pentes: PenteQuadro[] | undefined;
}

/**
 * Passa módulos, barramentos de trilho e pentes das fileiras antigas para as novas, na mesma ordem e mantendo os vãos
 * quando couber. Null quando não cabem nas fileiras novas.
 */
function realocarNasFileiras(c: Component, anterior: Dim, dim: Dim, trilhosAntigos: readonly TrilhoQuadro[]): Realocado | null {
  const modulos = c.modulos ?? [];
  const porId = new Map(modulos.map((m) => [m.id, m] as const));
  const itens: Item[] = layoutDosModulosDoQuadro(modulos, anterior, trilhosAntigos)
    .map((d) => ({ trilho: d.trilho, slot: d.slot, largura: polosOcupadosDoModulo(porId.get(d.moduloId)!), moduloId: d.moduloId }));
  for (const b of c.barramentosQuadro ?? []) {
    if (b.montagem !== 'trilho') continue;
    itens.push({ trilho: b.trilho ?? 1, slot: b.slot ?? 0, largura: modulosDoBarramentoNoTrilho(b.terminais), barraId: b.id });
  }
  const linear = (i: Pick<Item, 'trilho' | 'slot'>): number => (i.trilho - 1) * anterior.posicoesPorTrilho + i.slot;
  itens.sort((a, b) => linear(a) - linear(b));
  const cap = dim.posicoesPorTrilho;
  const dispor = (comVaos: boolean): number[] | null => {
    let fim = 0;
    const inicios = itens.map((i) => {
      let s = comVaos ? Math.max(fim, linear(i)) : fim;
      if ((s % cap) + i.largura > cap) s = (Math.floor(s / cap) + 1) * cap;
      fim = s + i.largura;
      return s;
    });
    return fim <= cap * dim.trilhos ? inicios : null;
  };
  const inicios = dispor(true) ?? dispor(false);
  if (!inicios) return null;
  const novos = itens.map((i, k) => ({ ...i, antes: linear(i), trilho: Math.floor(inicios[k]! / cap) + 1, slot: inicios[k]! % cap }));
  const doModulo = new Map(novos.flatMap((i) => (i.moduloId ? [[i.moduloId, i] as const] : [])));
  const daBarra = new Map(novos.flatMap((i) => (i.barraId ? [[i.barraId, i] as const] : [])));
  const pentes = c.pentesQuadro?.flatMap((pe): PenteQuadro[] => {
    const de = linear({ trilho: pe.trilho, slot: pe.inicio });
    const cobertos = novos.filter((i) => i.antes < de + pe.comprimento && i.antes + i.largura > de);
    // Um pente por fileira nova: os módulos que ele ligava podem ter se dividido.
    return [...new Set(cobertos.map((i) => i.trilho))].map((trilho) => {
      const nela = cobertos.filter((i) => i.trilho === trilho);
      const inicio = Math.min(...nela.map((i) => i.slot));
      return { trilho, inicio, comprimento: Math.max(...nela.map((i) => i.slot + i.largura)) - inicio };
    });
  });
  return {
    modulos: c.modulos?.map((m) => {
      const i = doModulo.get(m.id);
      return i ? { ...m, trilho: i.trilho, slot: i.slot } : m;
    }),
    barramentos: c.barramentosQuadro?.map((b) => {
      const i = daBarra.get(b.id);
      return i ? { ...b, trilho: i.trilho, slot: i.slot } : b;
    }),
    pentes,
  };
}

/** Devolve o próprio componente quando não há o que mudar (idempotente). */
export function adotarCaixaAtualDoQuadro(c: Component, dim: Dim, anterior: Dim): Component {
  const gravados = c.trilhosQuadro;
  const padrao = gravados === undefined || trilhosSaoPadraoDe(gravados, anterior) || trilhosSaoLayoutLegado(gravados, dim);
  const daAntiga = gravados === undefined || trilhosDaCaixaAnterior(gravados, anterior);
  const dx = (dim.L - anterior.L) / 2;
  const dz = (dim.A - anterior.A) / 2;
  let next = c;
  if (padrao) {
    let trilhos = trilhosDistribuidosDoQuadro(dim).map((t, i) => ({ ...t, tipo: gravados?.[i]?.tipo ?? t.tipo, rotulo: gravados?.[i]?.rotulo ?? t.rotulo }));
    if (daAntiga && (anterior.trilhos !== dim.trilhos || anterior.posicoesPorTrilho !== dim.posicoesPorTrilho)) {
      const antigos = gravados ?? trilhosDistribuidosDoQuadro(anterior);
      const realocado = realocarNasFileiras(c, anterior, dim, antigos);
      if (!realocado) trilhos = recentralizarTrilhos(antigos, dx, dz);
      else {
        next = {
          ...next,
          ...(realocado.modulos ? { modulos: realocado.modulos } : {}),
          ...(realocado.barramentos ? { barramentosQuadro: realocado.barramentos } : {}),
          ...(realocado.pentes ? { pentesQuadro: realocado.pentes } : {}),
        };
      }
    }
    next = { ...next, trilhosQuadro: trilhos };
  } else if (daAntiga) {
    next = { ...next, trilhosQuadro: recentralizarTrilhos(gravados, dx, dz) };
  }
  const barras = next.barramentosQuadro;
  if (barras === undefined || (Array.isArray(barras) && barramentosSaoPadraoAntigo(barras, anterior, [anterior.trilhos, dim.trilhos, gravados?.length ?? anterior.trilhos]))) {
    next = { ...next, barramentosQuadro: barramentosPadraoNovosDoQuadro(dim) };
  } else if (daAntiga && Array.isArray(barras)) {
    next = {
      ...next,
      barramentosQuadro: barras.map((b) => (b.montagem === 'trilho' ? b : {
        ...b,
        ...(b.xMm !== undefined ? { xMm: b.xMm + dx } : {}),
        ...(b.zMm !== undefined ? { zMm: b.zMm + dz } : {}),
      })),
    };
  }
  return next;
}
