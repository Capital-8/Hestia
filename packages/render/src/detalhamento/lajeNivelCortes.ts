import { faixaEstrutural, type Project, type Slab } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import type { ContextoLaje } from './laje.ts';
import { intervalosDaLinha, posicaoEmVigaParalela, type EixoCorte } from './lajeCorte.ts';
import { desenharCorte, type CorteLocal } from './lajeCorteDesenho.ts';
import { apoiosNoCorte } from './lajeCorteGeometria.ts';
import { pontoNoAnel } from './lajeNivelGeom.ts';
import type { DesenhoDetalhe } from './tipos.ts';

/** Quanto o corte local mostra para cada lado do apoio (m). */
const MEIA_JANELA_M = 0.7;

type Borda = readonly [Vec2, Vec2];
interface Situacao {
  chave: 'balanco' | 'espessura' | 'rebaixo';
  slab: Slab;
  /** Borda por onde o corte passa (coordenadas do projeto): o apoio do balanço ou a divisa com a vizinha. */
  borda: Borda;
}

const bordasDe = (s: Slab): Borda[] => s.boundary.map((q, i) => [q, s.boundary[(i + 1) % s.boundary.length]!] as const);
const comprimento = ([a, b]: Borda): number => Math.hypot(b.x - a.x, b.y - a.y);

function distanciaAoSegmento(q: Vec2, [a, b]: Borda): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 < 1e-18 ? 0 : Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / l2));
  return Math.hypot(q.x - (a.x + dx * t), q.y - (a.y + dy * t));
}

/** A maior borda de `s` encostada em `o` (o meio dela a no máximo 5 cm do contorno ou dentro da vizinha). */
function divisa(s: Slab, o: Slab): Borda | null {
  const encostadas = bordasDe(s).filter((borda) => {
    const meio = { x: (borda[0].x + borda[1].x) / 2, y: (borda[0].y + borda[1].y) / 2 };
    return pontoNoAnel(meio, o.boundary) || bordasDe(o).some((e) => distanciaAoSegmento(meio, e) <= 0.05);
  });
  return encostadas.sort((a, b) => comprimento(b) - comprimento(a))[0] ?? null;
}

const maisComum = (valores: readonly number[]): number => {
  const n = new Map<number, number>();
  for (const v of valores) n.set(Math.round(v * 1e6), (n.get(Math.round(v * 1e6)) ?? 0) + 1);
  return ([...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0) / 1e6;
};

function situacoes(project: Project, slabs: readonly Slab[]): Situacao[] {
  const out: Situacao[] = [];
  for (const slab of slabs.filter((s) => s.balanco === true)) {
    const apoiadas = (slab.apoiosBorda ?? []).filter((a) => a.tipo !== 'livre').map((a) => bordasDe(slab)[a.borda]).filter((b): b is Borda => !!b);
    const borda = apoiadas.sort((a, b) => comprimento(b) - comprimento(a))[0];
    if (borda) {
      out.push({ chave: 'balanco', slab, borda });
      break;
    }
  }
  const diferente = (chave: 'espessura' | 'rebaixo', valor: (s: Slab) => number): void => {
    const comum = maisComum(slabs.map(valor));
    for (const slab of slabs) {
      if (Math.abs(valor(slab) - comum) <= 1e-6) continue;
      for (const o of slabs) {
        if (o.id === slab.id || Math.abs(valor(o) - valor(slab)) <= 1e-6) continue;
        const borda = divisa(slab, o);
        if (!borda) continue;
        out.push({ chave, slab, borda });
        return;
      }
    }
  };
  diferente('espessura', (s) => {
    const tipo = project.slabTypes[s.typeId];
    return tipo ? faixaEstrutural(tipo).espessura : 0;
  });
  diferente('rebaixo', (s) => s.heightOffset ?? 0);
  return out;
}

/** Plano perpendicular à borda, recortado numa janela curta em volta dela; prefere uma posição que não pegue pilar. */
export function corteLocalNaBorda(c: ContextoLaje, borda: Borda): { eixo: EixoCorte; local: CorteLocal } | null {
  const a = c.local(borda[0]);
  const b = c.local(borda[1]);
  const eixo: EixoCorte = Math.abs(b.x - a.x) < Math.abs(b.y - a.y) ? 'u' : 'v';
  let reserva: { eixo: EixoCorte; local: CorteLocal } | null = null;
  for (const fr of [0.5, 0.35, 0.65, 0.22, 0.78]) {
    const meio = { x: a.x + (b.x - a.x) * fr, y: a.y + (b.y - a.y) * fr };
    const ao = eixo === 'u' ? meio.x : meio.y;
    const posicao = eixo === 'u' ? meio.y : meio.x;
    const inteiro = intervalosDaLinha(c, eixo, posicao).find(([lo, hi]) => ao >= lo - 0.3 && ao <= hi + 0.3);
    if (!inteiro) continue;
    const min = Math.max(inteiro[0], ao - MEIA_JANELA_M);
    const max = Math.min(inteiro[1], ao + MEIA_JANELA_M);
    if (!(max - min > 0.05) || posicaoEmVigaParalela(c, eixo, posicao, [[min, max]])) continue;
    const plano = { letra: eixo === 'u' ? ('A' as const) : ('B' as const), eixo, cruz: eixo === 'u' ? ('v' as const) : ('u' as const), posicao, intervalos: [[min, max] as [number, number]], min, max };
    const candidato = { eixo, local: { plano, cortado: [min > inteiro[0] + 1e-6, max < inteiro[1] - 1e-6] as const } };
    if (!apoiosNoCorte(c, plano).some((s) => s.tipo === 'pilar')) return candidato;
    reserva ??= candidato;
  }
  return reserva;
}

/** Um corte local por situação do pavimento; pavimento sem situação especial não tem corte. */
export function cortesDoPavimento(project: Project, slabs: readonly Slab[], contextos: readonly ContextoLaje[]): DesenhoDetalhe[] {
  const out: DesenhoDetalhe[] = [];
  for (const { slab, borda } of situacoes(project, slabs)) {
    const ctx = contextos.find((c) => c.slab.id === slab.id);
    const corte = ctx ? corteLocalNaBorda(ctx, borda) : null;
    if (ctx && corte) out.push({ ...desenharCorte(ctx, corte.eixo, corte.local), id: `nivel-corte-${out.length + 1}` });
  }
  return out;
}
