import { describe, expect, it } from 'vitest';
import {
  BIBLIOTECA_MEP,
  ILUMINACAO,
  ProjectStore,
  createEmptyProject,
  makeWall,
  wallThicknessOf,
  wallType,
  type Component,
  type Familia,
  type Project,
} from '@hestia/model';
import { caixaLocalDoComponente } from './encaixeProjeto.ts';
import { caixaDoComponente, resolverComponente } from './instancia.ts';

/*
 * Regressão de posição e encaixe das peças elétricas de parede: a peça é resolvida no modelo (sem GPU) e a caixa
 * envolvente é medida contra a face do acabamento, em coordenadas locais e no mundo, nos dois lados de uma parede reta.
 * Face da parede em y = 0; o ambiente fica em y < 0. Caixas de embutir puras ficam no lado da parede (y = 0..P); as placas
 * com caixa traseira embutida podem entrar na parede depois da frente; as demais peças avançam para o ambiente sem entrar
 * na parede.
 */

function familiasParede(): Familia[] {
  const vistos = new Set<string>();
  const out: Familia[] = [];
  for (const f of [...BIBLIOTECA_MEP, ...ILUMINACAO]) {
    if (f.hospedagem !== 'parede' || f.disciplina !== 'eletrico' || vistos.has(f.id)) continue;
    vistos.add(f.id);
    out.push(f);
  }
  return out;
}

const PAREDE = familiasParede();

/** Caixas de embutir puras: a face aberta fica no plano do acabamento (y = 0) e o corpo entra na parede (y > 0). */
const EMBUTIDAS = new Set([
  'fam_caixa_4x2',
  'fam_caixa_4x4',
  'fam_caixa_octogonal',
  'fam_eletrica_caixa_4x2',
  'fam_eletrica_caixa_4x4_flexivel',
  'fam_eletrica_caixa_4x4',
  'fam_eletrica_caixa_octogonal',
]);

/** Peças que podem ter caixa traseira ou corpo embutido depois da frente visível no ambiente. */
const RECESSADAS = new Set([
  ...EMBUTIDAS,
  'fam_quadro_distribuicao_eletrico',
  'fam_caixa_inspecao_aterramento',
  'fam_tomada_2p_t',
  'fam_interruptor_simples',
  'fam_tomada_dupla',
  'fam_tomada_especifica',
  'fam_interruptor_paralelo',
  'fam_ponto_tv',
  'fam_ponto_dados',
  'fam_ponto_telefone',
  'fam_sensor_presenca',
  'fam_interruptor_tomada',
  'fam_tomada_tv',
  'fam_tomada_dados',
  'fam_tomada_telefone',
  'fam_tomada_cabo',
  'fam_tomada_cego',
  'fam_tomada_campainha',
  'fam_interruptor_dimmer',
  'fam_interruptor_bipolar',
  'fam_interruptor_pulsador',
  'fam_sensor_presenca_placa',
  'fam_placa_modular',
  'fam_interruptor_duplo',
  'fam_interruptor_triplo',
  'fam_tomada_dupla_4x2',
  'fam_tomada_tripla_4x2',
  'fam_interruptor_1_tomada_4x2',
  'fam_interruptor_2_tomadas_4x2',
]);

type Caixa = { min: [number, number, number]; max: [number, number, number] };

function componente(f: Familia, id: string, tipoId: string | null, levelId: string): Component {
  return {
    id, kind: 'component', familyId: f.id, typeId: tipoId, levelId, order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: id,
  };
}

function caixaLocal(f: Familia, tipoId: string | null): Caixa | null {
  const p: Project = createEmptyProject('posicao-parede');
  p.componentFamilies = { [f.id]: structuredClone(f) };
  const c = componente(f, 'c', tipoId, p.levels[0]!.id);
  p.elements.c = c;
  const b = caixaLocalDoComponente(p, c);
  return b ? { min: [b.min[0], b.min[1], b.min[2]], max: [b.max[0], b.max[1], b.max[2]] } : null;
}

function pontosDoSimbolo(pr: NonNullable<ReturnType<typeof resolverComponente>['simbolos']>[number]['primitivos'][number]): Array<[number, number]> {
  switch (pr.tipo) {
    case 'linha': return [pr.de, pr.ate];
    case 'polilinha':
    case 'mascara': return pr.pontos;
    case 'circulo':
    case 'arco': return [[pr.centro[0] - pr.raio, pr.centro[1] - pr.raio], [pr.centro[0] + pr.raio, pr.centro[1] + pr.raio]];
    case 'texto': return [pr.posicao];
  }
}

function caixaDosSimbolos(res: ReturnType<typeof resolverComponente>): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (const s of res.simbolos ?? []) {
    if (!s.vistas.includes('planta') || s.plano !== 'xy') continue;
    for (const pr of s.primitivos) {
      for (const [x, y] of pontosDoSimbolo(pr)) {
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
      }
    }
  }
  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
}

describe('posição das peças elétricas de parede contra a face do acabamento (sem GPU)', () => {
  it('a varredura cobre as famílias elétricas de parede da biblioteca', () => {
    expect(PAREDE.length).toBeGreaterThanOrEqual(45);
    for (const id of [
      'fam_luminaria_arandela',
      'fam_luminaria_arandela_externa',
      'fam_luminaria_refletor_led_externo',
      'fam_luz_arandela',
      'fam_interruptor_simples',
      'fam_tomada_2p_t',
      'fam_caixa_4x4',
      'fam_caixa_passagem',
      'fam_medidor',
      'fam_quadro_geral',
      'fam_disjuntor_entrada',
      'fam_campainha',
    ]) expect(PAREDE.some((f) => f.id === id), id).toBe(true);
  });

  for (const f of PAREDE) {
    for (const tipo of f.tipos.length > 0 ? f.tipos : [null]) {
      const rotulo = `${f.id}${tipo ? `/${tipo.id}` : ''}`;
      it(`${rotulo}: caixa envolvente local contra a face (y = 0)`, () => {
        const b = caixaLocal(f, tipo ? tipo.id : null);
        expect(b, rotulo).not.toBeNull();
        const tol = 0.002; // mm convertidos para m; cobre o arredondamento de 1 µm do motor
        if (EMBUTIDAS.has(f.id)) {
          expect(Math.abs(b!.min[1]), `${rotulo}: face aberta no acabamento`).toBeLessThanOrEqual(tol);
          expect(b!.max[1], `${rotulo}: corpo dentro da parede`).toBeGreaterThan(0.01);
        } else {
          expect(b!.min[1], `${rotulo}: avança para o ambiente (y < 0)`).toBeLessThan(-0.001);
          if (!RECESSADAS.has(f.id)) {
            expect(b!.max[1], `${rotulo}: não entra na parede (y <= 0)`).toBeLessThanOrEqual(0.003);
          }
        }
      });
    }
  }

  it('arandela de parede: projeta para o ambiente, mantém hInst 1,90 m e símbolo 2D do lado da sala', () => {
    const f = PAREDE.find((x) => x.id === 'fam_luminaria_arandela')!;
    const p: Project = createEmptyProject('arandela');
    p.componentFamilies = { [f.id]: structuredClone(f) };
    const c = componente(f, 'c', f.tipoPadrao ?? null, p.levels[0]!.id);
    p.elements.c = c;
    const b = caixaLocal(f, f.tipoPadrao ?? null)!;
    expect(b.min[1]).toBeCloseTo(-0.1, 6);
    expect(b.max[1]).toBeCloseTo(0, 6);
    expect(b.min[2]).toBeCloseTo(1.9, 6);
    expect(b.max[2]).toBeCloseTo(2.08, 6);
    const res = resolverComponente(p, c);
    expect(res.erros).toEqual([]);
    const s = caixaDosSimbolos(res);
    expect(s).not.toBeNull();
    expect(s!.maxY, 'símbolo não entra na parede').toBeLessThanOrEqual(0.002);
    expect(s!.minY, 'símbolo no lado da sala').toBeGreaterThanOrEqual(-0.102);
    expect(Math.min(s!.maxY, b.max[1]) - Math.max(s!.minY, b.min[1]), 'símbolo sobre o corpo').toBeGreaterThan(0.001);
  });

  it('hospedagem nos dois lados da parede: corpo sempre do lado da sala e encostado na face', () => {
    const store = new ProjectStore(createEmptyProject('posicao-parede-mundo'));
    store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 2 }, b: { x: 20, y: 2 } }) });
    const meia = wallThicknessOf(wallType(store.project, store.project.elements.w1 as never)) / 2;
    const yEsq = 2 + meia;
    const yDir = 2 - meia;
    let i = 0;
    const alvos: Array<{ f: Familia; c: Component; lado: 'esquerda' | 'direita' }> = [];
    for (const f of PAREDE) {
      store.exec({ type: 'upsertFamily', family: structuredClone(f) });
      for (const lado of ['esquerda', 'direita'] as const) {
        const id = `p${i++}`;
        const c = { ...componente(f, id, f.tipoPadrao ?? f.tipos[0]?.id ?? null, 'lv_0'), hospedeiro: { tipo: 'parede' as const, id: 'w1', lado, aoLongo: 1 + (i % 18), profundidadeMm: 0 } };
        store.exec({ type: 'addComponent', component: c });
        const atual = store.project.elements[id] as Component;
        alvos.push({ f, c: atual, lado });
      }
    }
    for (const { f, c, lado } of alvos) {
      const rotulo = `${f.id}/${lado}`;
      const r = resolverComponente(store.project, c);
      expect(r.erros, rotulo).toEqual([]);
      const box = caixaDoComponente(store.project, c, r);
      expect(box, rotulo).not.toBeNull();
      const face = lado === 'esquerda' ? yEsq : yDir;
      const avanca = lado === 'esquerda' ? box!.max[1] - face : face - box!.min[1];
      if (EMBUTIDAS.has(f.id)) {
        expect(avanca, `${rotulo}: caixa de embutir não sai da parede`).toBeLessThanOrEqual(0.002);
        const entra = lado === 'esquerda' ? face - box!.min[1] : box!.max[1] - face;
        expect(entra, `${rotulo}: corpo embutido na parede`).toBeGreaterThan(0.01);
      } else {
        expect(avanca, `${rotulo}: corpo avança para o ambiente`).toBeGreaterThan(0.001);
        if (!RECESSADAS.has(f.id)) {
          const penetra = lado === 'esquerda' ? box!.min[1] - face : face - box!.max[1];
          expect(penetra, `${rotulo}: corpo não entra na parede`).toBeLessThanOrEqual(0.002);
        }
      }
    }
  }, 60_000);
});
