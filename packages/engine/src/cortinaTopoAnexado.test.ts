// Parede cortina com o topo ANEXADO (telhado de uma água, de duas águas, lajes) e esquadrias: com o kernel wasm (CPU) mede a altura e a largura do vão,
// a cobertura da elevação (painéis, montantes e vãos dentro do contorno sob o topo, sem furo nem sobreposição), a recusa quando a porta não cabe sob o
// topo e a coerência depois de mover o telhado. Pergunta do dono: "a altura da porta na cortina se mantém mesmo com a parede anexada ao telhado? e a
// estrutura da cortina fica certa?".
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GerenciadorKernelV2 } from '@hestia/geom';
import {
  ErroEsquadriaCelula,
  ProjectStore,
  createEmptyProject,
  curtainOpeningIssues,
  makeRoof,
  makeSlab,
  makeWall,
  resolverParede,
  type Command,
  type GridAxisSpec,
  type Project,
  type Wall,
} from '@hestia/model';
import { instalarDespachoKernel, removerDespachoKernel } from './kernelDespacho.ts';
import { definirGerenciadorDaCortina, servicoCortina } from './kernelCortinaServico.ts';
import { FLAGS_ESQUADRIA } from './kernelCortinaTabelas.ts';
import { esquadriasDaCortina } from './cortinaEsquadrias.ts';
import { zDaCortina } from './cortinaProjeto.ts';
import { cobertura, mapaDaCobertura, topoDaElevacao, topoNoIntervalo, triangulosDaMalha } from './cortinaTopoMedida.ts';
import { especCortinaTeste, tipoCortinaTeste } from './fixtureCortina.ts';

const TOL = 0.001;
/** Furo (cm2) abaixo do qual a medida é só ruído de amostragem. */
const RUIDO_FURO = 40;
const L = 6;

beforeAll(async () => {
  const ger = await GerenciadorKernelV2.dosBytes(readFileSync(new URL('../../geom/assets/geom_wasm.wasm', import.meta.url)));
  instalarDespachoKernel({ gerenciador: () => ger, config: () => ({ fatiaA: true, fatiaB: true, sombra: false }) });
  definirGerenciadorDaCortina(() => ger);
});
afterAll(() => {
  definirGerenciadorDaCortina(() => null);
  removerDespachoKernel();
});

const rect = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

/** Como o topo da parede é anexado. */
type Cobertura =
  /** Telhado de uma água subindo ao longo da parede (30 %); `off` = cota do beiral baixo (x = -1). Topo da parede: off + 0,205 + 0,3 x. */
  | { tipo: 'shed'; off: number }
  /** Duas águas com a cumeeira no meio da parede (x = 3, perpendicular a ela): o topo sobe até a cumeeira e desce. Topo: off + 0,205 + 0,3 x até x = 3. */
  | { tipo: 'gable'; off: number }
  /** Duas lajes no nível de cima, em degrau (esquerda e direita de x = 3), topo anexado ao piso do nível de cima. */
  | { tipo: 'lajes'; esq: number; dir: number }
  /** Uma laje inclinada (20 %) no nível de cima: o topo é reto na cota do ponto médio. */
  | { tipo: 'laje'; percent: number }
  /** Controle: topo reto na altura da parede (3 m), sem anexo. */
  | { tipo: 'reta' };

interface Cena {
  cob: Cobertura;
  /** Colunas da grade (U). */
  colunas?: number;
  /** Eixo vertical: uma linha manual em 2,4 m, ou três fileiras iguais (a posição depende da altura real). */
  v?: 'm24' | 'tres';
}

const GRADE_V: Record<NonNullable<Cena['v']>, GridAxisSpec> = {
  m24: { mode: 'manual', positions: [2.4], anchor: 'start' },
  tres: { mode: 'fixedNumber', count: 3 },
};

function cena(c: Cena): ProjectStore {
  const s = new ProjectStore(createEmptyProject());
  s.exec({ type: 'upsertWallType', wallType: tipoCortinaTeste(especCortinaTeste({ u: { mode: 'fixedNumber', count: c.colunas ?? 4 }, v: GRADE_V[c.v ?? 'm24'] })) });
  const o = c.cob;
  let anexo: Partial<Wall> = { attachTopToRoof: true };
  if (o.tipo === 'reta') {
    anexo = {};
  } else if (o.tipo === 'shed' || o.tipo === 'gable') {
    s.exec({ type: 'addRoof', roof: makeRoof({ id: 'r1', typeId: 'rt_ceramica', levelId: 'lv_0', boundary: rect(-1, -1, 7, 1), shape: o.tipo, slopePercent: 30, dir: { x: 1, y: 0 }, heightOffset: o.off }) });
  } else {
    anexo = { attachTopToFloor: true, topLevelId: 'lv_1' };
    if (o.tipo === 'lajes') {
      s.exec({ type: 'addSlab', slab: makeSlab({ id: 'lj1', typeId: 'ls_mac12', levelId: 'lv_1', boundary: rect(-1, -1, 3, 1), heightOffset: o.esq }) });
      s.exec({ type: 'addSlab', slab: makeSlab({ id: 'lj2', typeId: 'ls_mac12', levelId: 'lv_1', boundary: rect(3, -1, 7, 1), heightOffset: o.dir }) });
    } else {
      s.exec({ type: 'addSlab', slab: makeSlab({ id: 'lj1', typeId: 'ls_mac12', levelId: 'lv_1', boundary: rect(-1, -1, 7, 1), slope: { origin: { x: 0, y: 0 }, dir: { x: 1, y: 0 }, percent: o.percent } }) });
    }
  }
  s.exec({ type: 'addWall', wall: makeWall({ id: 'ct1', typeId: 'wt_ct', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: L, y: 0 }, height: 3, ...anexo }) });
  return s;
}

type Modo = 'grid' | 'cell';

function colocar(s: ProjectStore, openingTypeId: string, i: number, fit: Modo, j = 0): void {
  s.exec({ type: 'setCellOpening', wallId: 'ct1', i, j, openingTypeId, flipHand: false, flipFacing: false, mark: 'T', fit, align: 'center', fundir: true } as Command);
}

/** Medidas da cortina: topo real, vãos das esquadrias e cobertura da elevação. */
function medir(p: Project) {
  const w = p.elements.ct1 as Wall;
  const z = zDaCortina(p, w)!;
  const g = servicoCortina().grade(p, 'lv_0')?.get('ct1');
  const portas = esquadriasDaCortina(p).map((e) => e.porta);
  const tris = triangulosDaMalha(servicoCortina().malha(p)!, 'ct1');
  const topo = (s: number): number => topoDaElevacao(z.profile, z.height, s);
  const cob = cobertura(tris, L, z.height, topo, portas.map((q) => [q.s0, q.s1, q.z0, q.z1] as [number, number, number, number]));
  if (process.env.TOPO_MAPA) {
    // Depuração: `TOPO_MAPA=1` imprime a elevação (uma letra por 5 cm) de cada cena medida.
    console.log(`${expect.getState().currentTestName}\n${mapaDaCobertura(tris, L, z.height, topo, portas.map((q) => [q.s0, q.s1, q.z0, q.z1] as [number, number, number, number]), Number(process.env.TOPO_MAPA) || 5)}`);
  }
  const res = resolverParede(p, w)!;
  const linhasK = g ? new Set(g.celulas.map((c) => c.j)).size : 0;
  return { z, g, portas, cob, res, fileirasKernel: linhasK, avisos: (servicoCortina().avisos(p) ?? []).map((a) => a.codigo), topoMin: (a: number, b: number) => topoNoIntervalo(z.profile, z.height, a, b).min };
}

/** Vão esperado de cada tipo de esquadria: largura, altura e peitoril (m). Porta = folha + 0,08 x 0,05; janela = o próprio tipo. */
const TIPOS = {
  p15: { id: 'ot_pgiro90', largura: 0.98, altura: 2.15, peitoril: 0 },
  correr: { id: 'ot_pcorrer_160_alu', largura: 1.68, altura: 2.15, peitoril: 0 },
  j22: { id: 'ot_jm_80x60', largura: 0.8, altura: 0.6, peitoril: 1.5 },
} as const;
type Tipo = (typeof TIPOS)[keyof typeof TIPOS];

/** Confere (a) o vão = tipo e (b) a estrutura; devolve as falhas em texto para a mensagem do teste. */
function falhas(p: Project, t: Tipo, quer: { vaos?: number } = {}): string[] {
  const m = medir(p);
  const f: string[] = [];
  if (m.portas.length !== (quer.vaos ?? 1)) f.push(`esquadrias: ${m.portas.length}`);
  for (const q of m.portas) {
    const l = q.s1 - q.s0;
    const a = q.z1 - q.z0;
    if (Math.abs(l - t.largura) > TOL) f.push(`largura ${l.toFixed(4)} != ${t.largura}`);
    if (Math.abs(a - t.altura) > TOL) f.push(`altura ${a.toFixed(4)} != ${t.altura}`);
    if (Math.abs(q.z0 - t.peitoril) > TOL) f.push(`base ${q.z0.toFixed(4)} != ${t.peitoril}`);
    const lim = m.topoMin(q.s0, q.s1);
    if (q.z1 > lim + TOL) f.push(`vão passa do topo: ${q.z1.toFixed(3)} > ${lim.toFixed(3)}`);
    if (q.flags & FLAGS_ESQUADRIA.limitada) f.push('vão limitado (cortado)');
  }
  // Faixas de 1 pixel no encontro de montantes (alguns cm2) são ruído do raster; a partir daí é furo de verdade.
  if (m.cob.furos > RUIDO_FURO) f.push(`furos: ${m.cob.furos} cm2 em ${JSON.stringify(m.cob.exemplosFuros)}`);
  if (m.cob.sobrepostos > 0) f.push(`sobrepostos: ${m.cob.sobrepostos} cm2`);
  if (m.cob.forasDoContorno > 0) f.push(`fora do contorno: ${m.cob.forasDoContorno} cm2 em ${JSON.stringify(m.cob.exemplosFora)}`);
  if (m.res.nv !== m.fileirasKernel) f.push(`fileiras do modelo ${m.res.nv} != do kernel ${m.fileirasKernel}`);
  if (Math.abs(m.res.H - m.z.height) > TOL) f.push(`altura da grade do modelo ${m.res.H.toFixed(3)} != do kernel ${m.z.height.toFixed(3)}`);
  return f;
}

const COBERTURAS: Array<[string, Cena, number[]]> = [
  // [nome, cena, colunas onde a porta é testada (de menor a maior topo)]
  ['controle: topo reto sem anexo', { cob: { tipo: 'reta' } }, [0, 2]],
  ['uma água (topo de 2,3 m a 4,1 m)', { cob: { tipo: 'shed', off: 2.1 } }, [0, 1, 3]],
  ['duas águas, cumeeira em x = 3 (linha da grade)', { cob: { tipo: 'gable', off: 2.1 } }, [0, 1, 2]],
  ['duas águas, cumeeira no meio de uma coluna (5 colunas)', { cob: { tipo: 'gable', off: 2.1 }, colunas: 5 }, [0, 2, 4]],
  ['duas lajes em degrau (2,88 m e 3,48 m)', { cob: { tipo: 'lajes', esq: 0, dir: 0.6 } }, [1, 2]],
  ['laje inclinada (topo reto na cota do ponto médio)', { cob: { tipo: 'laje', percent: 20 } }, [0, 2]],
];

describe('o topo anexado muda a altura da grade: o modelo e o kernel enxergam a mesma', () => {
  for (const [nome, c] of COBERTURAS) {
    it(`${nome}: altura e fileiras do modelo = do kernel (grade de 3 fileiras iguais)`, () => {
      const p = cena({ ...c, v: 'tres' }).project;
      const m = medir(p);
      expect(Math.abs(m.res.H - m.z.height), 'altura da grade').toBeLessThan(TOL);
      expect(m.res.nv, 'fileiras').toBe(m.fileirasKernel);
      expect(m.res.nv).toBe(3);
    });
  }
});

for (const modo of ['grid', 'cell'] as const) {
  describe(`esquadria sob topo anexado, modo ${modo === 'grid' ? 'ajustar grade' : 'preencher célula'}`, () => {
    for (const [nome, c, colunas] of COBERTURAS) {
      for (const col of colunas) {
        it(`${nome}: P-15 na coluna ${col}: vão do tipo e estrutura inteira`, () => {
          const s = cena(c);
          colocar(s, TIPOS.p15.id, col, modo);
          expect(falhas(s.project, TIPOS.p15)).toEqual([]);
        });
      }
    }

    it('uma água: porta de correr de 2 folhas (1,68 x 2,15) funde 2 colunas na parte baixa e na alta', () => {
      for (const col of [0, 2]) {
        const s = cena({ cob: { tipo: 'shed', off: 2.1 } });
        colocar(s, TIPOS.correr.id, col, modo);
        expect(falhas(s.project, TIPOS.correr), `coluna ${col}`).toEqual([]);
      }
    });

    it('uma água: janela de 80 x 60 com peitoril de 1,5 m, painel embaixo e linha de base só sobre o vão, na parte baixa e na alta', () => {
      for (const col of [0, 3]) {
        const s = cena({ cob: { tipo: 'shed', off: 2.1 } });
        colocar(s, TIPOS.j22.id, col, modo);
        expect(falhas(s.project, TIPOS.j22), `coluna ${col}`).toEqual([]);
        const m = medir(s.project);
        const q = m.portas[0]!;
        const sob = (m.g?.celulas ?? []).filter((x) => x.s0 - TOL <= (q.s0 + q.s1) / 2 && (q.s0 + q.s1) / 2 <= x.s1 + TOL && x.z0 <= 0.5 && 0.5 <= x.z1 + TOL);
        expect(sob.length, 'célula sob a janela').toBe(1);
      }
    });
  });
}

describe('porta que não cabe sob o topo inclinado: recusa, nunca corta em silêncio', () => {
  // Beiral em 1,8: o topo da parede vale 2,005 m em x = 0 e sobe 0,3 m por metro. A P-15 pede 2,15 m de vão.
  const baixo: Cena = { cob: { tipo: 'shed', off: 1.8 } };
  for (const modo of ['grid', 'cell'] as const) {
    it(`modo ${modo}: na coluna baixa o comando recusa e não grava nada`, () => {
      const s = cena(baixo);
      const antes = JSON.stringify((s.project.elements.ct1 as Wall).curtain ?? null);
      let erro: unknown = null;
      try {
        colocar(s, TIPOS.p15.id, 0, modo);
      } catch (e) {
        erro = e;
      }
      expect(erro, 'o comando recusou').toBeInstanceOf(ErroEsquadriaCelula);
      expect((erro as ErroEsquadriaCelula).chave).toBe('md_ct_opening_under_top');
      expect(JSON.stringify((s.project.elements.ct1 as Wall).curtain ?? null), 'nada gravado').toBe(antes);
    });

    it(`modo ${modo}: na coluna ao lado, onde o topo é mais alto, a mesma porta cabe inteira`, () => {
      const s = cena(baixo);
      colocar(s, TIPOS.p15.id, 1, modo);
      expect(falhas(s.project, TIPOS.p15)).toEqual([]);
    });
  }

  it('baixar o telhado depois de inserir a porta: o vão é limitado pelo kernel e o projeto avisa (nunca fura o telhado)', () => {
    const s = cena({ cob: { tipo: 'shed', off: 2.1 } });
    colocar(s, TIPOS.p15.id, 0, 'grid');
    expect(falhas(s.project, TIPOS.p15)).toEqual([]);
    s.exec({ type: 'updateElements', ids: ['r1'], patch: { heightOffset: 1.8 } });
    const m = medir(s.project);
    expect(m.portas).toHaveLength(1);
    const q = m.portas[0]!;
    expect(q.z1, 'o vão não passa do topo').toBeLessThanOrEqual(m.topoMin(q.s0, q.s1) + TOL);
    expect(m.cob.forasDoContorno, 'nada fora do contorno').toBe(0);
    const avisos = curtainOpeningIssues(s.project).filter((i) => i.code === 'cortina-porta-sob-topo');
    expect(avisos, 'aviso do projeto: a porta não cabe sob o topo').toHaveLength(1);
  });
});

describe('mover o telhado depois de inserir a esquadria mantém tudo coerente', () => {
  it('subir o beiral e mudar a inclinação: a porta, a travessa só no vão e a estrutura seguem certas', () => {
    for (const modo of ['grid', 'cell'] as const) {
      const s = cena({ cob: { tipo: 'shed', off: 2.1 } });
      colocar(s, TIPOS.p15.id, 3, modo);
      const antes = medir(s.project).portas[0]!;
      s.exec({ type: 'updateElements', ids: ['r1'], patch: { heightOffset: 2.6, slopePercent: 20 } });
      expect(falhas(s.project, TIPOS.p15), `${modo}: depois de subir o telhado`).toEqual([]);
      const depois = medir(s.project).portas[0]!;
      expect(Math.abs(depois.s0 - antes.s0), `${modo}: início do vão`).toBeLessThan(TOL);
      expect(Math.abs(depois.s1 - antes.s1), `${modo}: fim do vão`).toBeLessThan(TOL);
      s.exec({ type: 'updateElements', ids: ['r1'], patch: { heightOffset: 2.0, slopePercent: 40 } });
      expect(falhas(s.project, TIPOS.p15), `${modo}: depois de baixar e inclinar mais`).toEqual([]);
    }
  });

  it('janela com peitoril: subir e descer o telhado mantém o vão e a linha de base', () => {
    const s = cena({ cob: { tipo: 'shed', off: 2.1 } });
    colocar(s, TIPOS.j22.id, 1, 'grid');
    for (const off of [2.5, 2.0, 2.9]) {
      s.exec({ type: 'updateElements', ids: ['r1'], patch: { heightOffset: off } });
      expect(falhas(s.project, TIPOS.j22), `beiral em ${off}`).toEqual([]);
    }
  });

  it('o ajuste de grade só tem travessa sobre o vão (o resto da parede não ganha linha), com o topo inclinado', () => {
    const s = cena({ cob: { tipo: 'shed', off: 2.1 } });
    colocar(s, TIPOS.p15.id, 3, 'grid');
    const g = servicoCortina().grade(s.project, 'lv_0')?.get('ct1');
    expect(g).toBeTruthy();
    const nu = g!.linhas.filter((l) => l.eixo === 'u').length + 1;
    const topo = g!.linhas.find((l) => l.eixo === 'v' && Math.abs(l.pos - 2.175) < TOL);
    expect(topo, 'linha da cabeça da porta em 2,175 m').toBeTruthy();
    const visiveis = g!.segmentos.filter((sg) => sg.linha === nu + 1 + topo!.indice && !sg.removido);
    expect(visiveis, 'um só trecho visível').toHaveLength(1);
    expect(visiveis[0]!.de).toBeGreaterThan(4.5);
    expect(visiveis[0]!.ate).toBeLessThan(6.0);
  });
});
