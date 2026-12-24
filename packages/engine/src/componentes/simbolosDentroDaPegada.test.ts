import {
  BIBLIOTECA_BASE,
  BIBLIOTECA_MEP,
  GERADORES_CORTINA,
  GERADORES_MOVEIS,
  tentar,
  type Env,
  type Familia,
  type Valor,
} from '@hestia/model';
import { describe, expect, it } from 'vitest';
import type { PrimitivoResolvido, SimboloResolvido } from './corposTipos.ts';
import { resolverSimbolos } from './simbolosResolvidos.ts';

/*
 * Todos os símbolos de planta de todas as famílias da biblioteca precisam caber na pegada das peças (com 2 cm de folga),
 * em todos os tipos, nos valores mínimo e máximo de cada parâmetro numérico, em rotação 0/90 e espelhados. Exceções só
 * entram em `EXCECOES`, uma linha por família/símbolo, com o motivo escrito.
 */

type Retangulo = { x0: number; y0: number; x1: number; y1: number };
type Ponto = [number, number];

const FOLGA = 0.02;
/** Exceções que saem da pegada de propósito (cada linha diz o motivo). */
const EXCECOES: Readonly<Record<string, string>> = {
  // (nenhuma família precisa de exceção até agora)
};

const TODAS: readonly Familia[] = (() => {
  const porId = new Map<string, Familia>();
  for (const f of [...BIBLIOTECA_BASE, ...BIBLIOTECA_MEP, ...GERADORES_MOVEIS, ...GERADORES_CORTINA]) {
    if (!porId.has(f.id)) porId.set(f.id, f);
  }
  return [...porId.values()];
})();

const COM_SIMBOLOS = TODAS.filter((f) => (f.simbolos ?? []).length > 0);

function numero(src: string, env: Env): number {
  const r = tentar(src, env);
  if (!r.ok || typeof r.valor !== 'number' || !Number.isFinite(r.valor)) throw new Error(`fórmula não numérica: ${src}`);
  return r.valor;
}

function ambiente(f: Familia, tipoId: string | null, overrides: Readonly<Record<string, Valor>> = {}): Env {
  const tipo = tipoId === null ? undefined : f.tipos.find((t) => t.id === tipoId);
  const env: Record<string, Valor> = {};
  for (const p of f.parametros) {
    if (overrides[p.id] !== undefined) env[p.id] = overrides[p.id]!;
    else env[p.id] = tipo?.valores[p.id] ?? p.padrao;
  }
  for (const p of f.parametros) {
    if (p.tipo === 'chapa') env[`${p.id}.esp`] = Number(/(\d+)$/.exec(String(env[p.id]))?.[1] ?? 18);
  }
  for (let rodada = 0; rodada <= f.parametros.length; rodada++) {
    for (const p of f.parametros) {
      if (p.formula === undefined) continue;
      const r = tentar(p.formula, env);
      if (r.ok) env[p.id] = r.valor;
    }
  }
  return env;
}

function dentroDoRetangulo(x: number, y: number, r: Retangulo): boolean {
  return x >= r.x0 - FOLGA && x <= r.x1 + FOLGA && y >= r.y0 - FOLGA && y <= r.y1 + FOLGA;
}

/** Retângulos da pegada das peças não vazias (caixa local no plano XY), no ambiente dado. */
function pegada(f: Familia, env: Env): Retangulo[] {
  const out: Retangulo[] = [];
  const avaliarPeca = (p: Familia['pecas'][number], e: Env): void => {
    if (p.quando !== undefined) {
      const q = tentar(p.quando, e);
      if (!q.ok ? false : typeof q.valor === 'string' ? q.valor === '' : !q.valor) return;
    }
    if (p.vazio === true) return;
    const ox = numero(p.origem[0], e) / 1000;
    const oy = numero(p.origem[1], e) / 1000;
    const a = numero(p.tamanho[0], e) / 1000;
    const b = numero(p.tamanho[1], e) / 1000;
    const esp = numero(p.espessura, e) / 1000;
    if (p.eixo === 'x') out.push({ x0: ox, y0: oy, x1: ox + esp, y1: oy + a });
    else if (p.eixo === 'y') out.push({ x0: ox, y0: oy, x1: ox + a, y1: oy + esp });
    else out.push({ x0: ox, y0: oy, x1: ox + a, y1: oy + b });
  };
  for (const p of f.pecas) {
    if (p.repetir === undefined) {
      avaliarPeca(p, env);
      continue;
    }
    const n = Math.max(0, Math.floor(numero(p.repetir, env)));
    for (let k = 1; k <= n; k++) avaliarPeca(p, { ...env, i: k, n });
  }
  return out;
}

type Transformacao = { rot: 0 | 90; espelho: boolean };
function transformar([x, y]: Ponto, t: Transformacao): Ponto {
  const sx = t.espelho ? -x : x;
  return t.rot === 90 ? [-y, sx] : [sx, y];
}
function transformarRetangulo(r: Retangulo, t: Transformacao): Retangulo {
  const cantos: Ponto[] = [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]].map((q) => transformar(q as Ponto, t));
  return {
    x0: Math.min(...cantos.map((q) => q[0])),
    x1: Math.max(...cantos.map((q) => q[0])),
    y0: Math.min(...cantos.map((q) => q[1])),
    y1: Math.max(...cantos.map((q) => q[1])),
  };
}

function amostraSegmento(a: Ponto, b: Ponto): Ponto[] {
  const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.max(1, Math.ceil(dist / 0.05));
  const out: Ponto[] = [];
  for (let i = 0; i <= n; i++) out.push([a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]);
  return out;
}

function pontosDoPrimitivo(prim: PrimitivoResolvido): Ponto[] {
  switch (prim.tipo) {
    case 'linha':
      return amostraSegmento(prim.de, prim.ate);
    case 'polilinha': {
      const pts: Ponto[] = [];
      const n = prim.pontos.length;
      const pares = prim.fechada ? n : n - 1;
      for (let i = 0; i < pares; i++) {
        const a = prim.pontos[i]!;
        const b = prim.pontos[(i + 1) % n]!;
        pts.push(...amostraSegmento(a, b));
      }
      return pts;
    }
    case 'circulo': {
      const pts: Ponto[] = [];
      const passos = 64;
      for (let i = 0; i < passos; i++) {
        const a = (2 * Math.PI * i) / passos;
        pts.push([prim.centro[0] + prim.raio * Math.cos(a), prim.centro[1] + prim.raio * Math.sin(a)]);
      }
      return pts;
    }
    case 'arco': {
      const pts: Ponto[] = [];
      const varrido = Math.abs(prim.fimRad - prim.inicioRad);
      const passos = Math.max(2, Math.ceil((varrido / (Math.PI / 18)) * 4));
      for (let i = 0; i <= passos; i++) {
        const a = prim.inicioRad + ((prim.fimRad - prim.inicioRad) * i) / passos;
        pts.push([prim.centro[0] + prim.raio * Math.cos(a), prim.centro[1] + prim.raio * Math.sin(a)]);
      }
      return pts;
    }
    case 'mascara': {
      if (!prim.borda) return [];
      const pts: Ponto[] = [];
      const n = prim.pontos.length;
      for (let i = 0; i < n; i++) {
        const a = prim.pontos[i]!;
        const b = prim.pontos[(i + 1) % n]!;
        pts.push(...amostraSegmento(a, b));
      }
      return pts;
    }
    case 'texto':
      return [];
  }
}

function variacoes(f: Familia, tipoId: string | null): Array<{ nome: string; valores: Record<string, Valor> }> {
  const out: Array<{ nome: string; valores: Record<string, Valor> }> = [{ nome: 'padrão', valores: {} }];
  for (const p of f.parametros) {
    if (p.formula !== undefined) continue;
    if (p.tipo !== 'comprimento' && p.tipo !== 'numero' && p.tipo !== 'inteiro' && p.tipo !== 'angulo') continue;
    if (typeof p.min !== 'number' || typeof p.max !== 'number') continue;
    out.push({ nome: `${p.id}=min(${p.min})`, valores: { [p.id]: p.min } });
    out.push({ nome: `${p.id}=max(${p.max})`, valores: { [p.id]: p.max } });
  }
  void tipoId;
  return out;
}

function simbolosDePlanta(f: Familia, env: Env): SimboloResolvido[] {
  const r = resolverSimbolos(f, env);
  return r.simbolos.filter((s) => s.vistas.includes('planta'));
}

const TRANSFORMACOES: readonly Transformacao[] = [
  { rot: 0, espelho: false },
  { rot: 90, espelho: false },
  { rot: 0, espelho: true },
];

describe.each(COM_SIMBOLOS.map((f) => [f.id, f] as const))('%s — símbolo de planta dentro da pegada', (id, f) => {
  it('todos os tipos, mínimos/máximos dos parâmetros, rotação 0/90 e espelhado', () => {
    const tipos: Array<string | null> = f.tipos.length === 0 ? [null] : f.tipos.map((t) => t.id);
    const erros: string[] = [];
    for (const tipoId of tipos) {
      for (const v of variacoes(f, tipoId)) {
        if (EXCECOES[id] !== undefined) continue;
        const env = ambiente(f, tipoId, v.valores);
        const rets = pegada(f, env);
        // Famílias sem peças (só corpos) não têm pegada de peça: a checagem de contorno é das peças.
        if (rets.length === 0) continue;
        for (const simb of simbolosDePlanta(f, env)) {
          for (const tr of TRANSFORMACOES) {
            const retsT = rets.map((r) => transformarRetangulo(r, tr));
            for (const prim of simb.primitivos) {
              for (const pt of pontosDoPrimitivo(prim)) {
                const [x, y] = transformar(pt, tr);
                if (retsT.some((r) => dentroDoRetangulo(x, y, r))) continue;
                erros.push(
                  `${id}/${tipoId ?? 'sem-tipo'} ${v.nome} ${simb.id} rot=${tr.rot} espelho=${tr.espelho} ${prim.tipo} pt=(${x.toFixed(3)},${y.toFixed(3)}) fora da pegada`,
                );
                break;
              }
            }
          }
        }
      }
    }
    expect(erros.slice(0, 40)).toEqual([]);
  });
});


describe('banheira oval de apoio: símbolo elíptico alongado com borda externa, interna e ralo', () => {
  const f = COM_SIMBOLOS.find((x) => x.id === 'fam_banheira_apoio')!;

  it('contorno externo e interno cabem em L × P e têm o eixo maior em P (não dois círculos cruzados)', () => {
    for (const t of f.tipos) {
      const env = ambiente(f, t.id);
      const L = numero('L', env) / 1000;
      const P = numero('P', env) / 1000;
      const simb = simbolosDePlanta(f, env)[0]!;
      const mascara = simb.primitivos.find((p): p is Extract<typeof p, { tipo: 'mascara' }> => p.tipo === 'mascara')!;
      const xs = mascara.pontos.map((p) => p[0]);
      const ys = mascara.pontos.map((p) => p[1]);
      expect(Math.min(...xs)).toBeCloseTo(0, 6);
      expect(Math.max(...xs)).toBeCloseTo(L, 6);
      expect(Math.min(...ys)).toBeCloseTo(0, 6);
      expect(Math.max(...ys)).toBeCloseTo(P, 6);
      expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(Math.max(...ys) - Math.min(...ys));
      expect(P).toBeGreaterThan(L);
    }
  });

  it('tem borda interna fechada e ralo circular no centro', () => {
    const env = ambiente(f, 'padrao');
    const L = numero('L', env) / 1000;
    const P = numero('P', env) / 1000;
    const simb = simbolosDePlanta(f, env)[0]!;
    const polilinha = simb.primitivos.find((p): p is Extract<typeof p, { tipo: 'polilinha' }> => p.tipo === 'polilinha')!;
    expect(polilinha.fechada).toBe(true);
    const px = polilinha.pontos.map((p) => p[0]);
    const py = polilinha.pontos.map((p) => p[1]);
    expect(Math.min(...px)).toBeGreaterThan(0);
    expect(Math.max(...px)).toBeLessThan(L);
    expect(Math.min(...py)).toBeGreaterThan(0);
    expect(Math.max(...py)).toBeLessThan(P);
    const ralo = simb.primitivos.find((p): p is Extract<typeof p, { tipo: 'circulo' }> => p.tipo === 'circulo')!;
    expect(ralo.centro[0]).toBeCloseTo(L / 2, 6);
    expect(ralo.centro[1]).toBeCloseTo(P / 2, 6);
    expect(ralo.raio).toBeCloseTo(0.03, 6);
  });
});
