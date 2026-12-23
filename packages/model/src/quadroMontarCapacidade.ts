import type { Component, Project } from './types.ts';
import type { ModuloQuadro } from './quadroModulos.ts';
import type { PontoLigacaoQuadro } from './quadroLigacoes.ts';
import type { LigacaoInternaQuadro } from './quadroTipos.ts';
import { secaoSugeridaPorCorrenteA } from './quadroLigacoes.ts';
import { trilhosDoQuadro } from './quadroTrilhos.ts';
import { pentesDoQuadro } from './quadroTrilhosPosicoes.ts';
import { dimensoesMontagemDoQuadro, ocupacaoDosModulos } from './quadroMontagem.ts';

/*
 * Quantos condutores cada borne recebe. Saída de disjuntor de circuito, parafuso de barra e ponta solta levam um;
 * borne de alimentação (entrada de disjuntor, saída do geral ou do diferencial) aceita dois, em ponte. Os disjuntores
 * vizinhos alimentados pelo mesmo ponto usam o barramento pente: para o borne de origem, o pente é um condutor só.
 */

/** Proteções que alimentam outras peças (não têm condutor de circuito saindo para o eletroduto). */
export const PECAS_SEM_SAIDA_DE_CIRCUITO: ReadonlySet<string> = new Set(['DR2P', 'DR4P', 'GERAL', 'SECCIONADOR', 'DPS', 'CAIXA_MOLDADA']);
const TIPOS_NO_PENTE = new Set(['1P', '2P', '3P']);

export interface ContextoCapacidade {
  modulos: readonly ModuloQuadro[];
  /** Entradas que o pente do trilho alcança. */
  dentes: ReadonlySet<string>;
  /** Trecho de pente de cada peça: disjuntores seguidos no mesmo trilho, sem outra peça no meio. */
  blocos: ReadonlyMap<string, number>;
}

type ProjetoQuadro = Pick<Project, 'componentFamilies'>;

export function contextoDeCapacidade(p: ProjetoQuadro, c: Component, pontos: readonly PontoLigacaoQuadro[]): ContextoCapacidade {
  const modulos = c.modulos ?? [];
  const pentes = pentesDoQuadro(c, trilhosDoQuadro(p, c));
  // As medidas do quadro só leem a família do componente.
  const ocupacao = ocupacaoDosModulos(modulos, dimensoesMontagemDoQuadro(p as Project, c));
  const noPente = new Set(modulos.filter((m) => {
    const o = ocupacao.get(m.id);
    return !!o && TIPOS_NO_PENTE.has(m.tipo) && pentes.some((q) => q.trilho === o.trilho && o.slot >= q.inicio && o.slot < q.inicio + q.comprimento);
  }).map((m) => m.id));
  const dentes = new Set(pontos.filter((x) => x.categoria === 'modulo_entrada' && x.papel === 'fase' && x.moduloId !== undefined && noPente.has(x.moduloId)).map((x) => x.id));
  const blocos = new Map<string, number>();
  let bloco = 0;
  let trilho = 0;
  const emOrdem = modulos.flatMap((m) => { const o = ocupacao.get(m.id); return o ? [{ id: m.id, trilho: o.trilho, slot: o.slot }] : []; })
    .sort((a, b) => a.trilho - b.trilho || a.slot - b.slot);
  let aberto = false;
  for (const x of emOrdem) {
    if (!noPente.has(x.id)) { aberto = false; continue; }
    if (!aberto || x.trilho !== trilho) bloco += 1;
    aberto = true;
    trilho = x.trilho;
    blocos.set(x.id, bloco);
  }
  return { modulos, dentes, blocos };
}

/** Peça de um borne de entrada (`borne_entrada_<peça>` ou `..._p2`). */
export const moduloDoDente = (id: string): string => id.slice('borne_entrada_'.length).replace(/_p\d+$/, '');

const normalizar = (id: string): string => (id.startsWith('bar_') ? `bus_${id.slice(4)}` : id);

function moduloDe(ctx: ContextoCapacidade, pt: PontoLigacaoQuadro): ModuloQuadro | undefined {
  return pt.moduloId === undefined ? undefined : ctx.modulos.find((m) => m.id === pt.moduloId);
}

/** Saída de um disjuntor de circuito (um condutor: outro circuito pede outro disjuntor). */
export function ehSaidaDeCircuito(ctx: ContextoCapacidade, pt: PontoLigacaoQuadro): boolean {
  if (pt.categoria !== 'modulo_saida') return false;
  const m = moduloDe(ctx, pt);
  return m?.circuitoId !== undefined && !PECAS_SEM_SAIDA_DE_CIRCUITO.has(m.tipo);
}

export function capacidadeDoBorne(ctx: ContextoCapacidade, pt: PontoLigacaoQuadro): 1 | 2 {
  if (pt.categoria === 'terra_carcaca') return 2;
  if (pt.categoria === 'circuito' || pt.categoria === 'barramento' || pt.categoria === 'barramento_entrada' || pt.categoria === 'entrada_geral') return 1;
  // Neutro e terra de circuito fora do corpo da peça: é a ponta do próprio fio.
  if (pt.funcaoBorne === 'neutro' || pt.funcaoBorne === 'terra') return 1;
  return ehSaidaDeCircuito(ctx, pt) ? 1 : 2;
}

/** Condutores que de fato chegam ao borne; cada trecho de pente conta como um na ponta que o alimenta. */
export function condutoresNoBorne(ctx: ContextoCapacidade, pt: PontoLigacaoQuadro, ligacoes: readonly Pick<LigacaoInternaQuadro, 'origem' | 'destino'>[]): number {
  const fonte = !ctx.dentes.has(pt.id) && pt.categoria !== 'circuito' && !ehSaidaDeCircuito(ctx, pt);
  let soltos = 0;
  const pentes = new Set<number>();
  const proprio = pt.moduloId !== undefined && ctx.dentes.has(pt.id) ? ctx.blocos.get(pt.moduloId) : undefined;
  for (const l of ligacoes) {
    const a = normalizar(l.origem);
    const b = normalizar(l.destino);
    const outro = a === pt.id ? b : b === pt.id ? a : null;
    if (outro === null) continue;
    const bloco = pt.papel === 'fase' && ctx.dentes.has(outro) ? ctx.blocos.get(moduloDoDente(outro)) : undefined;
    if (bloco !== undefined && (fonte || (proprio !== undefined && bloco !== proprio))) pentes.add(bloco);
    else soltos += 1;
  }
  return soltos + pentes.size;
}

/**
 * Uma alimentação que serve trechos de pente separados (outro trilho, ou outra peça no meio) sai uma vez da fonte: o
 * trecho seguinte é alimentado a partir de um borne do trecho anterior.
 */
function encadearPentes(ctx: ContextoCapacidade, pontos: ReadonlyMap<string, PontoLigacaoQuadro>, ligacoes: LigacaoInternaQuadro[]): void {
  const porOrigem = new Map<string, Map<number, LigacaoInternaQuadro[]>>();
  for (const l of ligacoes) {
    if (ctx.dentes.has(l.origem) || !ctx.dentes.has(l.destino)) continue;
    const bloco = ctx.blocos.get(moduloDoDente(l.destino));
    if (bloco === undefined) continue;
    const blocos = porOrigem.get(l.origem) ?? new Map<number, LigacaoInternaQuadro[]>();
    blocos.set(bloco, [...(blocos.get(bloco) ?? []), l]);
    porOrigem.set(l.origem, blocos);
  }
  const x = (id: string): number => pontos.get(id)?.posicao[0] ?? 0;
  for (const blocos of porOrigem.values()) {
    const emOrdem = [...blocos].sort((a, b) => a[0] - b[0]).map(([, ls]) => ls.sort((a, b) => x(a.destino) - x(b.destino)));
    for (let i = 1; i < emOrdem.length; i += 1) {
      const primeiro = emOrdem[i]![0]!.destino;
      const perto = emOrdem[i - 1]!.map((l) => l.destino).sort((a, b) => Math.abs(x(a) - x(primeiro)) - Math.abs(x(b) - x(primeiro)))[0]!;
      for (const l of emOrdem[i]!) l.origem = perto;
    }
  }
}

/**
 * Nas ligações sugeridas, um ponto de origem com mais condutores do que aceita cede o excedente: o DPS passa para o
 * borne de linha da mesma peça e as demais passam a uma ponte, de borne de entrada em borne de entrada.
 */
export function distribuirEmPontes(ctx: ContextoCapacidade, pontos: ReadonlyMap<string, PontoLigacaoQuadro>, ligacoes: LigacaoInternaQuadro[]): LigacaoInternaQuadro[] {
  const out = ligacoes.map((l) => ({ ...l }));
  encadearPentes(ctx, pontos, out);
  const porOrigem = new Map<string, LigacaoInternaQuadro[]>();
  for (const l of out) porOrigem.set(l.origem, [...(porOrigem.get(l.origem) ?? []), l]);
  const tipoDe = (id: string): string | undefined => {
    const pt = pontos.get(id);
    return pt ? moduloDe(ctx, pt)?.tipo : undefined;
  };
  /** Borne de linha da mesma peça e do mesmo polo que a saída dada. */
  const linhaDe = (saida: PontoLigacaoQuadro): PontoLigacaoQuadro | undefined =>
    [...pontos.values()].find((x) => x.categoria === 'modulo_entrada' && x.moduloId === saida.moduloId && x.funcao === saida.funcao && x.papel === saida.papel);
  const corrente = (pt: PontoLigacaoQuadro | undefined): number => (pt ? moduloDe(ctx, pt)?.corrente ?? 0 : 0);
  /** A ponte leva a corrente de quem alimenta o trecho: a seção nunca fica abaixo dela. */
  const mudarOrigem = (l: LigacaoInternaQuadro, origem: string, correnteA: number): void => {
    l.origem = origem;
    const a = Math.max(correnteA, corrente(pontos.get(origem)), corrente(pontos.get(l.destino)));
    if (a > 0) l.secaoMm2 = Math.max(l.secaoMm2, secaoSugeridaPorCorrenteA(a));
  };
  for (const [origem, saem] of porOrigem) {
    const fonte = pontos.get(origem);
    if (!fonte || (fonte.categoria !== 'entrada_geral' && (fonte.categoria !== 'modulo_saida' || ehSaidaDeCircuito(ctx, fonte)))) continue;
    let sobra = condutoresNoBorne(ctx, fonte, out) - capacidadeDoBorne(ctx, fonte);
    if (sobra <= 0) continue;
    // Movem-se só fios avulsos para entradas de peças; o pente e as barras ficam na origem.
    let avulsos = saem.filter((l) => pontos.get(l.destino)?.categoria === 'modulo_entrada' && !(fonte.papel === 'fase' && ctx.dentes.has(l.destino)));
    for (const l of avulsos.filter((q) => tipoDe(q.destino) === 'DPS')) {
      if (sobra <= 0) break;
      const destino = pontos.get(l.destino)!;
      // Todos os polos do mesmo DPS saem do mesmo lado: os que já dividiam esta peça vão junto para a linha.
      for (const q of out) {
        const a = pontos.get(q.origem);
        if (a?.categoria !== 'modulo_saida' || a.moduloId !== fonte.moduloId || pontos.get(q.destino)?.moduloId !== destino.moduloId) continue;
        const linha = linhaDe(a);
        if (!linha || condutoresNoBorne(ctx, linha, out) >= capacidadeDoBorne(ctx, linha)) continue;
        mudarOrigem(q, linha.id, corrente(a));
        if (a.id === fonte.id) sobra -= 1;
      }
      avulsos = avulsos.filter((q) => q.origem === fonte.id);
    }
    // O DPS nunca serve de passagem para alimentar outra peça.
    const passagem = avulsos.filter((l) => tipoDe(l.destino) !== 'DPS');
    const pente = saem.find((l) => fonte.papel === 'fase' && ctx.dentes.has(l.destino))?.destino;
    const mover = passagem.slice(Math.max(pente === undefined ? 1 : 0, passagem.length - sobra));
    let anterior = passagem[passagem.length - mover.length - 1]?.destino ?? pente;
    for (const l of mover) {
      if (sobra <= 0 || anterior === undefined) break;
      mudarOrigem(l, anterior, corrente(fonte));
      anterior = l.destino;
      sobra -= 1;
    }
  }
  return out;
}
