/**
 * Nota arquitetônica de um projeto pronto: traduz a planta já resolvida pelo crítico (ambientes, portas, janelas,
 * separações e escadas) para o modelo de `notaArquitetonica`, a mesma conta que o gerador usa para escolher plantas.
 * Só vale para moradias: sem quarto nem sala não há programa residencial a conferir.
 */

import { unitsOf } from '../units.ts';
import { pointInPolygon } from '@hestia/geom';
import { levelRoomSeparators } from '../annotations.ts';
import { isStair, type Id, type Project } from '../types.ts';
import { notaArquitetonica, type AmbienteNota, type ModeloNota, type NotaArquitetonica, type RetNota } from './notaArquitetonica.ts';
import { normalizarTexto } from './uso.ts';
import type { PlantaAnalisavel } from './tipos.ts';

interface Ponto {
  readonly x: number;
  readonly y: number;
}

const unicos = (v: number[]): number[] => [...v].sort((a, b) => a - b).filter((n, i, t) => i === 0 || n - t[i - 1]! > 0.02);

/** Divide um contorno ortogonal em faixas retangulares; contorno inclinado vira uma aproximação em degraus. */
export function retangulosDoContorno(anel: readonly Ponto[]): RetNota[] {
  const ys = unicos(anel.map((p) => p.y));
  const rets: { x0: number; y0: number; x1: number; y1: number }[] = [];
  for (let j = 0; j + 1 < ys.length; j++) {
    const meio = (ys[j]! + ys[j + 1]!) / 2;
    const cortes: number[] = [];
    for (let i = 0; i < anel.length; i++) {
      const a = anel[i]!;
      const b = anel[(i + 1) % anel.length]!;
      if (a.y <= meio === b.y <= meio) continue;
      cortes.push(a.x + ((meio - a.y) / (b.y - a.y)) * (b.x - a.x));
    }
    cortes.sort((a, b) => a - b);
    for (let k = 0; k + 1 < cortes.length; k += 2) {
      const x0 = cortes[k]!;
      const x1 = cortes[k + 1]!;
      if (x1 - x0 < 0.02) continue;
      const abaixo = rets.find((r) => Math.abs(r.y1 - ys[j]!) < 0.02 && Math.abs(r.x0 - x0) < 0.02 && Math.abs(r.x1 - x1) < 0.02);
      if (abaixo) abaixo.y1 = ys[j + 1]!;
      else rets.push({ x0, y0: ys[j]!, x1, y1: ys[j + 1]! });
    }
  }
  return rets;
}

/** Retângulo ocupado por cada escada, a partir das linhas dos espelhos gravadas no elemento. */
function vaosDeEscada(p: Project, pavimentoDe: ReadonlyMap<Id, number>): NonNullable<ModeloNota['escadas']>[number][] {
  return Object.values(p.elements).filter(isStair).flatMap((s) => {
    const componentes = s.components as unknown as readonly { risers?: readonly { a: Ponto; b: Ponto }[] }[];
    const pts = componentes.flatMap((c) => (c.risers ?? []).flatMap((r) => [r.a, r.b]));
    if (pts.length === 0) return [];
    const ret = { x0: Math.min(...pts.map((q) => q.x)), y0: Math.min(...pts.map((q) => q.y)), x1: Math.max(...pts.map((q) => q.x)), y1: Math.max(...pts.map((q) => q.y)) };
    return [s.levelId, s.topLevelId].flatMap((id) => (id && pavimentoDe.has(id) ? [{ pavimento: pavimentoDe.get(id)!, ret }] : []));
  });
}

/**
 * Ocupação das escadas como o crítico a mede: o contorno inteiro, com o patamar. Sem a geometria da escada,
 * valem as linhas dos espelhos.
 */
function escadasDaNota(p: Project, planta: PlantaAnalisavel, pavimentoDe: ReadonlyMap<Id, number>): NonNullable<ModeloNota['escadas']>[number][] {
  const doContorno = planta.pavimentos
    .flatMap((pav) => pav.escadas)
    .filter((e) => e.tipo === 'escada')
    .flatMap((e) => {
      const pts = e.contorno.flat();
      if (pts.length === 0) return [];
      const ret = { x0: Math.min(...pts.map((q) => q.x)), y0: Math.min(...pts.map((q) => q.y)), x1: Math.max(...pts.map((q) => q.x)), y1: Math.max(...pts.map((q) => q.y)) };
      return [e.pavimentoBaseId, e.pavimentoTopoId].flatMap((id) => (id && pavimentoDe.has(id) ? [{ pavimento: pavimentoDe.get(id)!, ret }] : []));
    });
  return doContorno.length > 0 ? doContorno : vaosDeEscada(p, pavimentoDe);
}

export function modeloDeNotaDaPlanta(p: Project, planta: PlantaAnalisavel): ModeloNota {
  const pavimentos = planta.pavimentos.filter((pav) => pav.ambientes.length > 0);
  const conexoes = pavimentos.flatMap((pav) => pav.conexoes);
  const todos = pavimentos.flatMap((pav) => pav.ambientes);
  const uso = new Map(todos.map((a) => [a.id, a.uso] as const));
  // Banheiro ou closet de suíte: pelo nome, ou porque a única porta dá num quarto.
  const vizinhos = (id: Id): Id[] => conexoes.flatMap((c) => (c.a === id ? [c.b] : c.b === id ? [c.a] : []));
  const daSuite = new Set(
    todos
      .filter((a) => a.uso === 'banho' || a.uso === 'closet')
      .filter((a) => /suite|master/.test(normalizarTexto(a.nome)) || (vizinhos(a.id).length > 0 && vizinhos(a.id).every((v) => uso.get(v) === 'quarto' || uso.get(v) === 'closet')))
      .map((a) => a.id),
  );
  const ambientes: AmbienteNota[] = pavimentos.flatMap((pav, i) =>
    pav.ambientes.map((a) => ({
      id: a.id,
      nome: a.nome,
      uso: a.uso,
      pavimento: i,
      rets: retangulosDoContorno(a.poligono[0]!),
      suite: daSuite.has(a.id) || (a.uso === 'quarto' && (a.suite || vizinhos(a.id).some((v) => daSuite.has(v)))),
    })),
  );
  const ligacoes: ModeloNota['ligacoes'][number][] = conexoes.map((c) => ({ a: c.a, b: c.b, tipo: c.via }));
  // Linha de separação: os dois lados são o mesmo espaço (a divisa por contorno nem sempre a enxerga).
  for (const pav of pavimentos) {
    for (const s of levelRoomSeparators(p, pav.id)) {
      const L = Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y) || 1;
      const n = { x: -(s.b.y - s.a.y) / L, y: (s.b.x - s.a.x) / L };
      for (const t of [0.15, 0.5, 0.85]) {
        const meio = { x: s.a.x + (s.b.x - s.a.x) * t, y: s.a.y + (s.b.y - s.a.y) * t };
        const em = (d: number) => pav.ambientes.find((a) => pointInPolygon({ x: meio.x + n.x * d, y: meio.y + n.y * d }, a.poligono));
        const a = em(0.08);
        const b = em(-0.08);
        if (a && b && a.id !== b.id) ligacoes.push({ a: a.id, b: b.id, tipo: 'aberta' });
      }
    }
  }
  // Varanda e garagem sem parede dão para fora por natureza.
  for (const a of pavimentos[0]?.ambientes ?? []) if (a.uso === 'varanda' || a.uso === 'garagem') ligacoes.push({ a: a.id, b: 'exterior', tipo: 'aberta' });
  for (const l of planta.ligacoes) if (l.ambienteDe && l.ambientePara) ligacoes.push({ a: l.ambienteDe, b: l.ambientePara, tipo: 'escada' });
  return {
    ambientes,
    ligacoes,
    janelas: todos.filter((a) => a.areaJanelas > 0).map((a) => ({ ambienteId: a.id, area: a.areaJanelas })),
    escadas: escadasDaNota(p, planta, new Map(pavimentos.map((pav, i) => [pav.id, i] as const))),
    pilares: pavimentos.flatMap((pav, i) => (pav.pilares ?? []).map((c) => ({ pavimento: i, x: c.at.x, y: c.at.y }))),
    medidasUteis: true,
  };
}

/** `null` quando o projeto não é uma moradia (ou não tem ambientes): aí não há nota a dar. */
export function notaArquitetonicaDoProjeto(p: Project, planta: PlantaAnalisavel): NotaArquitetonica | null {
  const modelo = modeloDeNotaDaPlanta(p, planta);
  const usos = new Set(modelo.ambientes.map((a) => a.uso));
  if (!usos.has('quarto') && !(usos.has('sala') && usos.has('cozinha'))) return null;
  return notaArquitetonica({ ...modelo, unidades: unitsOf(p) });
}
