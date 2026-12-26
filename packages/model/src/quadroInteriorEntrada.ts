import type { Component, Project } from './types.ts';
import { adotarCaixaAtualDoQuadro, dimensoesDaTabelaAnterior } from './quadroTamanhoNovo.ts';
import { dimensoesBasicasDoQuadro } from './quadroTrilhos.ts';
import {
  trilhosDistribuidosDoQuadro,
  trilhosSaoLayoutLegado,
} from './quadroTrilhosDistribuicao.ts';
import {
  barramentosPadraoLegado,
  barramentosPadraoNovosDoQuadro,
  barramentosQueJaForamPadrao,
  idDePontoBarramentoAtualizado,
  normalizarBarramentosParaLeitura,
} from './quadroBarramentosPosicao.ts';
import type { FioQuadro } from './quadroFiacao.ts';

/*
 * Entrada de dados do interior do quadro (`quadroInterior.ts`): migração por leitura, quadro novo e mudança de tamanho.
 */

/**
 * Migração por leitura (0.3.1, sem bump de esquema): quadros antigos sem `trilhosQuadro` (ou ainda no layout antigo
 * colado no alto) recebem os trilhos distribuídos na altura útil da caixa; sem `barramentosQuadro` recebem 1 neutro
 * e 1 terra nas posições antigas, e os ids legados `bar_` das ligações passam para `bus_`. Sem perda de módulos,
 * ligações ou personalizações; idempotente.
 */
export function normalizarInteriorDosQuadros(p: Project): Project {
  // A lista de fios físicos é normalizada por leitura (alias `fios`, ids legados); sem dados novos o projeto fica idêntico.
  const familias = p.componentFamilies;
  if (!familias) return p;
  let mudou = false;
  const elements = { ...p.elements };
  for (const [id, el] of Object.entries(elements)) {
    if (el.kind !== 'component') continue;
    const familia = familias[el.familyId];
    if (!familia?.parametros?.some((x) => x.id === 'modulosDIN')) continue;
    let next = el;
    const dim = dimensoesBasicasDoQuadro(p, el);
    const anterior = dimensoesDaTabelaAnterior(el, dim);
    if (anterior !== null) next = adotarCaixaAtualDoQuadro(el, dim, anterior);
    if (next.trilhosQuadro === undefined) {
      next = { ...next, trilhosQuadro: trilhosDistribuidosDoQuadro(dim) };
    } else if (anterior === null && trilhosSaoLayoutLegado(next.trilhosQuadro, dim)) {
      next = { ...next, trilhosQuadro: trilhosDistribuidosDoQuadro(dim) };
    }
    if (next.barramentosQuadro === undefined) {
      const trilhosCount = next.trilhosQuadro?.length ?? dim.trilhos;
      next = { ...next, barramentosQuadro: barramentosPadraoLegado(dim, trilhosCount) };
    } else if (Array.isArray(next.barramentosQuadro)) {
      const normal = normalizarBarramentosParaLeitura(next.barramentosQuadro);
      if (normal.mudou) next = { ...next, barramentosQuadro: normal.barramentos };
    }
    if (Array.isArray(next.ligacoesQuadro)) {
      let mexeuLig = false;
      const ligacoes = next.ligacoesQuadro.map((l) => {
        if (!l || typeof l !== 'object') return l;
        const origem = idDePontoBarramentoAtualizado(l.origem);
        const destino = idDePontoBarramentoAtualizado(l.destino);
        if (origem === l.origem && destino === l.destino) return l;
        mexeuLig = true;
        return { ...l, origem, destino };
      });
      if (mexeuLig) next = { ...next, ligacoesQuadro: ligacoes };
    }
    // Fiação física (ficha elet-quadro-fiacao): aceita o alias `fios` na leitura e reescreve ids legados bus_/bar_.
    const fiosBrutos: FioQuadro[] | undefined = Array.isArray(next.fiosQuadro) ? next.fiosQuadro : Array.isArray(next.fios) ? next.fios : undefined;
    if (fiosBrutos) {
      let mexeuFio = next.fiosQuadro === undefined || next.fios !== undefined;
      const fios = fiosBrutos.map((f, i): FioQuadro => {
        if (!f || typeof f !== 'object') return f;
        const de = typeof f.de === 'string' ? idDePontoBarramentoAtualizado(f.de) : f.de;
        const para = typeof f.para === 'string' ? idDePontoBarramentoAtualizado(f.para) : f.para;
        const id = typeof f.id === 'string' && f.id.trim() !== '' ? f.id : `f${i + 1}`;
        if (de === f.de && para === f.para && id === f.id) return f;
        mexeuFio = true;
        return { ...f, id, de, para };
      });
      if (mexeuFio) {
        const copia: Component = { ...next, fiosQuadro: fios };
        delete copia.fios;
        next = copia;
      }
    }
    if (next !== el) {
      elements[id] = next;
      mudou = true;
    }
  }
  return mudou ? { ...p, elements } : p;
}

/**
 * Quando o tamanho do quadro muda (módulos DIN ou L/A típicos), os trilhos distribuídos e os barramentos padrão
 * acompanham a nova geometria: mesma fonte (largura útil e posições por trilho da tabela), sem recuos órfãos da caixa
 * antiga. Trilhos e barramentos personalizados pelo usuário são preservados; barramentos só são regerados quando ainda
 * são exatamente os padrões da caixa anterior.
 */
export function sincronizarInteriorComTamanhoDoQuadro(
  p: Pick<Project, 'componentFamilies'>,
  anterior: Component,
  proximo: Component,
): Component {
  const familia = p.componentFamilies?.[proximo.familyId];
  if (!familia?.parametros.some((x) => x.id === 'modulosDIN')) return proximo;
  const antes = dimensoesBasicasDoQuadro(p, anterior);
  const depois = dimensoesBasicasDoQuadro(p, proximo);
  const mudou = antes.L !== depois.L || antes.A !== depois.A || antes.modulosDIN !== depois.modulosDIN || antes.trilhos !== depois.trilhos || antes.posicoesPorTrilho !== depois.posicoesPorTrilho;
  if (!mudou) return proximo;
  let next = proximo;
  if ((anterior.trilhosQuadro !== undefined || proximo.trilhosQuadro !== undefined) && next.trilhosQuadro === anterior.trilhosQuadro) {
    const { L, A, modulosDIN, trilhos, posicoesPorTrilho } = depois;
    next = { ...next, trilhosQuadro: trilhosDistribuidosDoQuadro({ L, A, modulosDIN, trilhos, posicoesPorTrilho }) };
  }
  if (Array.isArray(anterior.barramentosQuadro) && next.barramentosQuadro === anterior.barramentosQuadro) {
    // Padrão da caixa anterior: o de hoje ou o par na base que as versões anteriores criavam.
    const gravado = JSON.stringify(anterior.barramentosQuadro);
    const padroes = [...barramentosQueJaForamPadrao(antes), barramentosPadraoNovosDoQuadro({ L: antes.L, A: antes.A })];
    if (padroes.some((d) => gravado === JSON.stringify(d))) {
      next = { ...next, barramentosQuadro: barramentosPadraoNovosDoQuadro(depois) };
    }
  }
  return next;
}

/** Quadro novo: nasce com os trilhos distribuídos e 1 neutro + 1 terra na lista de barramentos (sem sobrescrever dados dados pelo chamador). */
export function inicializarInteriorDoQuadroNovo(p: Pick<Project, 'componentFamilies'>, c: Omit<Component, 'order'>): Omit<Component, 'order'> {
  const familia = p.componentFamilies?.[c.familyId];
  if (!familia?.parametros?.some((x) => x.id === 'modulosDIN')) return c;
  if (c.trilhosQuadro !== undefined && c.barramentosQuadro !== undefined) return c;
  const dim = dimensoesBasicasDoQuadro(p, c);
  return {
    ...c,
    ...(c.trilhosQuadro === undefined ? { trilhosQuadro: trilhosDistribuidosDoQuadro(dim) } : {}),
    ...(c.barramentosQuadro === undefined ? { barramentosQuadro: barramentosPadraoNovosDoQuadro(dim) } : {}),
  };
}
