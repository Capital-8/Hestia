import { describe, expect, it } from 'vitest';
import {
  FAMILIA_QUADRO_ELETRICO,
  ID_QUADRO_ELETRICO,
  corEfetivaDoFio,
  corposDaFiacaoDoQuadro,
  createEmptyProject,
  dimensoesBasicasDoQuadro,
  inicializarInteriorDoQuadroNovo,
  ligarAutomaticamenteQuadro,
  materialDoIsolamentoDoFio,
  resultadoFiacaoDoQuadro,
  type CircuitoEletrico,
  type Component,
  type ModuloQuadro,
  type Project,
} from './index.ts';

/*
 * Um condutor tem uma cor do borne à outra ponta: dois de cores diferentes não se interpenetram em lugar nenhum (bornes,
 * barras, bocas e meio do caminho) e as ponteiras têm a cor do próprio condutor.
 */

function lotado(din: number): { p: Project; c: Component } {
  const p = createEmptyProject(`separacao-${din}`);
  const fam = structuredClone(FAMILIA_QUADRO_ELETRICO);
  p.componentFamilies = { [fam.id]: fam };
  const grande = din > 8;
  const modulos = [
    { id: 'g', tipo: 'GERAL', polos: grande ? 3 : 1, corrente: 63 },
    { id: 'dps', tipo: 'DPS', polos: grande ? 3 : 1, corrente: 20 },
    { id: 'dr', tipo: 'DR2P', polos: 2, corrente: 40, circuitoId: 'c1', circuitosIds: ['c2'] },
  ] as ModuloQuadro[];
  const circuitos: Record<string, CircuitoEletrico> = {};
  let usados = modulos.reduce((s, m) => s + m.polos, 0);
  for (let n = 1; usados < din; n++) {
    const polos = n % 7 === 0 && usados + 2 <= din ? 2 : 1;
    const cid = `c${n}`;
    modulos.push({ id: `m${n}`, tipo: polos === 2 ? '2P' : '1P', polos, corrente: n % 5 === 0 ? 32 : 16, circuitoId: cid } as ModuloQuadro);
    circuitos[cid] = { id: cid, nome: `Circuito ${n}`, tipo: 'tomadas_uso_geral', quadroId: 'qd', tensao: 127, cor: '#1c7ed6', pontos: [] };
    usados += polos;
  }
  p.circuitosEletricos = circuitos;
  const base: Component = { id: 'qd', kind: 'component', familyId: ID_QUADRO_ELETRICO, typeId: 'dn20', levelId: 'lv_0', order: 1, x: 0, y: 0, z: 1.2, rotation: 0, mirrored: false, mark: 'QD1', values: { modulosDIN: din, mostrarInterior: true }, modulos };
  const dim = dimensoesBasicasDoQuadro(p, base);
  base.values = { ...base.values, L: dim.L, A: dim.A, P: dim.P };
  p.elements.qd = base;
  const com = inicializarInteriorDoQuadroNovo(p, base) as Component;
  const lig = ligarAutomaticamenteQuadro(p, com);
  const c: Component = { ...com, barramentosQuadro: lig.barramentos, ligacoesQuadro: lig.ligacoes };
  p.elements.qd = c;
  return { p, c };
}

type P3 = readonly [number, number, number];

/** Menor distância entre dois segmentos (amostrada a cada 0,25 mm no primeiro, exata no segundo). */
function distancia(a: P3, b: P3, c: P3, d: P3): number {
  const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 0.25));
  const v = [d[0] - c[0], d[1] - c[1], d[2] - c[2]] as const;
  const vv = v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
  let menor = Infinity;
  for (let k = 0; k <= n; k++) {
    const q = [0, 1, 2].map((i) => a[i]! + ((b[i]! - a[i]!) * k) / n);
    const t = vv < 1e-12 ? 0 : Math.min(1, Math.max(0, ((q[0]! - c[0]) * v[0] + (q[1]! - c[1]) * v[1] + (q[2]! - c[2]) * v[2]) / vv));
    menor = Math.min(menor, Math.hypot(q[0]! - c[0] - v[0] * t, q[1]! - c[1] - v[1] * t, q[2]! - c[2] - v[2] * t));
  }
  return menor;
}

/** Quanto um condutor pode encostar no outro (mm): menos que a espessura de uma face do tubo desenhado. */
const TOLERANCIA_MM = 0.2;
/**
 * Exceção só para neutro (azul) com terra: entre a barra de um e a do outro (vão de 6 mm, bornes a 8 mm) os dois têm de
 * se cruzar em profundidade, já que nenhum passa mais por dentro da barra alheia. Ficam até 0,7 mm um dentro do outro.
 */
const TOLERANCIA_NEUTRO_TERRA_MM = 0.75;

describe('condutores de cores diferentes não se misturam', () => {
  for (const din of [8, 12, 24, 54]) {
    it(`${din} posições lotadas: nenhum par de cores diferentes se interpenetra`, () => {
      const { p, c } = lotado(din);
      const res = resultadoFiacaoDoQuadro(p, c);
      const fios = res.fios.map((f) => {
        const rota = res.rotas.get(f.id)!;
        const caixa = [0, 1, 2].map((i) => [Math.min(...rota.pontos.map((q) => q[i]!)), Math.max(...rota.pontos.map((q) => q[i]!))] as const);
        return { f, cor: corEfetivaDoFio(f, res.config), pontos: rota.pontos, d: rota.diametroMm, caixa };
      });
      const erros: string[] = [];
      for (let i = 0; i < fios.length; i++) {
        const a = fios[i]!;
        for (const b of fios.slice(i + 1)) {
          if (a.cor === b.cor) continue;
          const neutroTerra = [a.cor, b.cor].sort().join() === 'azul,verdeAmarelo';
          const lim = (a.d + b.d) / 2 - (neutroTerra ? TOLERANCIA_NEUTRO_TERRA_MM : TOLERANCIA_MM);
          if (a.caixa.some(([min, max], e) => min - b.caixa[e]![1] >= lim || b.caixa[e]![0] - max >= lim)) continue;
          let menor = Infinity;
          for (let k = 1; k < a.pontos.length && menor >= lim; k++) {
            const [u, v] = [a.pontos[k - 1]!, a.pontos[k]!];
            for (let l = 1; l < b.pontos.length && menor >= lim; l++) {
              const [w, x] = [b.pontos[l - 1]!, b.pontos[l]!];
              if ([0, 1, 2].some((e) => Math.min(u[e]!, v[e]!) - Math.max(w[e]!, x[e]!) >= lim || Math.min(w[e]!, x[e]!) - Math.max(u[e]!, v[e]!) >= lim)) continue;
              menor = Math.min(menor, distancia(u, v, w, x));
            }
          }
          if (menor < lim) erros.push(`${a.cor} ${a.f.de}>${a.f.para} × ${b.cor} ${b.f.de}>${b.f.para}: ${menor.toFixed(2)} < ${lim.toFixed(2)}`);
        }
      }
      expect(erros).toEqual([]);
    });
  }

  it('cada ponteira desenhada tem a cor do isolamento do próprio condutor', () => {
    const { p, c } = lotado(54);
    const res = resultadoFiacaoDoQuadro(p, c);
    const isolamentos = new Set(res.fios.map((f) => materialDoIsolamentoDoFio(corEfetivaDoFio(f, res.config))));
    const corpos = corposDaFiacaoDoQuadro(p, c);
    const ponteiras = corpos.filter((k) => k.id.startsWith('qint_ponteiras_'));
    expect(new Set(ponteiras.map((k) => k.material))).toEqual(isolamentos);
  });
});
