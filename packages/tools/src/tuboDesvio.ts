import { resolverDesvio, tipoDaFamiliaDeTubo, trechoMinimoDe, type ModoDeDesvio } from '@hestia/engine';
import { familiaDaBiblioteca, type Familia, type Project } from '@hestia/model';
import type { PontoTubo } from './tuboGeometria.ts';
import type { BloqueioRota, EntradaRota } from './tuboRota.ts';

/*
 * Desvio entre dois eixos paralelos e deslocados (ficha F6b): a ponta de um tubo e a ponta de outro, de saídas opostas e eixos distintos, se
 * ligam por DUAS CURVAS (de 45° quando o tipo tem curva45 e o desvio cabe, senão de 90°) com tubo curto da F1 entre elas. A decisão e o
 * mínimo viável são do resolvedor (`desvioNo.ts` do motor); aqui só entram as famílias do projeto, o tubo mínimo do tipo e a cadeia de pontos.
 */

export interface DesvioPlanejado {
  pontos: PontoTubo[];
  modo: ModoDeDesvio;
}

/** Famílias das regras do tipo (projeto ou biblioteca) para o resolvedor devolver os recuos reais das curvas. */
function familiasDoTipo(p: Project, ids: readonly string[]): Record<string, Familia> {
  const fams: Record<string, Familia> = {};
  for (const id of ids) {
    const f = id !== '' ? (p.componentFamilies?.[id] ?? familiaDaBiblioteca(id)) : undefined;
    if (f) fams[id] = f;
  }
  return fams;
}

/**
 * Desvio de `a` até `b` (as duas com `saidaDeTubo`): os pontos intermediários, o bloqueio com motivo e sugestão, ou `null` quando não se aplica
 * (pontas sem saída de tubo, eixos no mesmo eixo, não paralelos: o caminho de sempre cuida).
 */
export function desvioEntrePontas(e: EntradaRota, a: PontoTubo, b: PontoTubo): DesvioPlanejado | BloqueioRota | null {
  if (!a.saidaDeTubo || !b.saidaDeTubo || !e.regras) return null;
  const tipo = tipoDaFamiliaDeTubo(e.ctx.familia.id);
  if (!tipo || tipo.semConexoes) return null;
  const s = resolverDesvio({ tipo, dn: e.dn, a: { xyz: a.xyz, saida: a.saidaDeTubo }, b: { xyz: b.xyz, saida: b.saidaDeTubo }, minimoTubo: trechoMinimoDe(tipo) / 1000, familias: familiasDoTipo(e.projeto, Object.values(e.regras)) });
  if (s.status === 'nenhum') return null;
  if (s.status === 'bloqueado') return { motivo: s.motivo, sugestao: s.sugestao, naFala: true };
  return { modo: s.modo, pontos: s.pontos.map((xyz): PontoTubo => ({ xyz, alvo: null })) };
}
