import { isComponent, type Id, type Project } from '@hestia/model';
import { resolverComponente } from '../componentes/instancia.ts';
import { ligacaoNoMundo } from '../componentes/ligacoesEncaixe.ts';
import { tipoDoNoEletrico } from './redeEletrica.ts';

/*
 * Em planta, dois eletrodutos um sobre o outro viram um só, e um eletroduto que passa rente a uma caixa do teto sem entrar
 * nela parece ligado. A escolha da rota paga por isso, e só o faz quando não há outra.
 */

type Ponto = readonly [number, number, number];
export type Tracado = readonly [Ponto, Ponto];

/** Peso (m de rota) por metro sobreposto e por caixa atravessada sem ligação. */
const PESO_DA_SOBREPOSICAO = 3;
const PESO_DA_CAIXA = 4;
const MESMA_LINHA_M = 0.15;
const RENTE_DA_CAIXA_M = 0.18;
const ALTURA_DE_TETO_M = 2.4;

const horizontal = (a: Ponto, b: Ponto): 0 | 1 | null => {
  const [dx, dy] = [Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])];
  if (Math.min(dx, dy) > 0.02 || Math.max(dx, dy) < 0.1) return null;
  return dx >= dy ? 0 : 1;
};

export const tracadosDe = (pontos: readonly Ponto[]): Tracado[] => pontos.slice(1).map((b, i) => [pontos[i]!, b] as const);

/** Trechos retos dos eletrodutos que o projeto já tem no pavimento. */
export function tracadosExistentes(p: Project, levelId: Id): Tracado[] {
  const out: Tracado[] = [];
  for (const c of Object.values(p.elements)) {
    if (!isComponent(c) || c.levelId !== levelId || tipoDoNoEletrico(p, c) !== 'eletroduto') continue;
    const res = resolverComponente(p, c);
    const pontas = (res.ligacoes ?? []).filter((l) => l.dominio === 'eletroduto').map((l) => ligacaoNoMundo(l, c).posicaoMundo);
    if (pontas.length === 2) out.push([[pontas[0]![0]!, pontas[0]![1]!, pontas[0]![2]!], [pontas[1]![0]!, pontas[1]![1]!, pontas[1]![2]!]]);
  }
  return out;
}

export function penalidadeDeSobreposicao(p: Project, levelId: Id, pontos: readonly Ponto[], existentes: readonly Tracado[], ligados: readonly Id[]): number {
  let nota = 0;
  const caixas = Object.values(p.elements).filter(isComponent).filter((c) => c.levelId === levelId && !ligados.includes(c.id) && /octogonal/.test(c.familyId));
  for (const [a, b] of tracadosDe(pontos)) {
    const eixo = horizontal(a, b);
    if (eixo === null) continue;
    const outro = eixo === 0 ? 1 : 0;
    const [u0, u1] = [Math.min(a[eixo], b[eixo]), Math.max(a[eixo], b[eixo])];
    for (const [c, d] of existentes) {
      if (horizontal(c, d) !== eixo || Math.abs((c[outro] + d[outro]) / 2 - a[outro]) > MESMA_LINHA_M) continue;
      const comum = Math.min(u1, Math.max(c[eixo], d[eixo])) - Math.max(u0, Math.min(c[eixo], d[eixo]));
      if (comum > 0.1) nota += PESO_DA_SOBREPOSICAO * comum;
    }
    if (a[2] < ALTURA_DE_TETO_M) continue;
    for (const c of caixas) {
      const [u, v] = eixo === 0 ? [c.x, c.y] : [c.y, c.x];
      if (u > u0 + 0.2 && u < u1 - 0.2 && Math.abs(v - a[outro]) < RENTE_DA_CAIXA_M) nota += PESO_DA_CAIXA;
    }
  }
  return nota;
}
