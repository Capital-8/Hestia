import { describe, expect, it } from 'vitest';
import {
  createEmptyProject, familiaDaBiblioteca, makeBeam, makeColumn, makeLevel, makeSlab, ProjectStore,
  type Beam, type Column, type Component, type Id, type Project,
} from '@hestia/model';
import { cruzamentosComEstrutura, estatisticasCruzamentos, reiniciarEstatisticasCruzamentos } from './diagnosticoEstrutura.ts';
import type { LigacaoNoMundo } from './ligacoesEncaixe.ts';

/* Aviso de eletroduto por dentro de pilar ou viga com a geometria do modelo (curva, justificação, contorno real do pilar). */

type P3 = [number, number, number];
const DUTO = 'fam_eletroduto_corrugado_amarelo';

function loja(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('t') as Project);
  s.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 }) });
  s.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca(DUTO)!) });
  return s;
}

/** Trechos soltos (sem emenda) entre dois pontos, sem passar pela família paramétrica. */
function trechos(lista: [P3, P3][]) {
  const instancias: Component[] = [];
  const noMundo = new Map<Id, LigacaoNoMundo[]>();
  lista.forEach(([a, b], i) => {
    const id = `t${i}`;
    instancias.push({ id, kind: 'component', familyId: DUTO, levelId: 'lv_0', ligacoes: {} } as unknown as Component);
    noMundo.set(id, [a, b].map((q) => ({ dominio: 'eletroduto', posicaoMundo: q, diametro: 0.025 }) as unknown as LigacaoNoMundo));
  });
  return { instancias, noMundo };
}

const avisos = (s: ProjectStore, a: P3, b: P3): string[] => {
  const t = trechos([[a, b]]);
  return cruzamentosComEstrutura(s.project, t.instancias, t.noMundo).map((c) => `${c.codigo} ${c.outroId}`);
};

const viga = (s: ProjectStore, extra: Partial<Beam>) =>
  s.exec({ type: 'addBeam', beam: makeBeam({ id: 'v', typeId: 'bt_conc_15x40', levelId: 'lv_0', zOffset: 3, a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, ...extra }) });
const pilar = (s: ProjectStore, extra: Partial<Column> & { typeId: Id }) =>
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'p', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3, ...extra }) });

describe('cruzamento com a geometria do modelo', () => {
  it('viga curva: avisa sobre o arco e não sobre a corda', () => {
    const s = loja();
    viga(s, { sag: 1 });
    // O ápice do arco fica a 1 m da corda; o lado depende do sinal da flecha.
    const lados = [1, -1].map((y) => avisos(s, [2, y, 2.5], [2, y, 3.5]));
    expect(lados.filter((l) => l.length > 0)).toEqual([['cruza_viga v']]);
    expect(avisos(s, [2, 0, 2.5], [2, 0, 3.5])).toEqual([]);
  });

  it.each(['left', 'right'] as const)('viga justificada %s: o corpo fica só de um lado do eixo', (justify) => {
    const s = loja();
    viga(s, { justify });
    const lado = justify === 'left' ? 1 : -1;
    expect(avisos(s, [2, 0.12 * lado, 2.5], [2, 0.12 * lado, 3.5])).toEqual(['cruza_viga v']);
    expect(avisos(s, [2, -0.05 * lado, 2.5], [2, -0.05 * lado, 3.5])).toEqual([]);
  });

  it('pilar redondo: a quina do quadrado envolvente está livre', () => {
    const s = loja();
    pilar(s, { typeId: 'ct_round_30' });
    expect(avisos(s, [0.135, 0.135, 0], [0.135, 0.135, 2])).toEqual([]);
    expect(avisos(s, [0, 0, 0], [0, 0, 2])).toEqual(['cruza_pilar p']);
  });

  it('pilar em perfil I: o vão entre as mesas está livre', () => {
    const s = loja();
    pilar(s, { typeId: 'ct_steel_w250' });
    expect(avisos(s, [0.045, 0, 0], [0.045, 0, 2])).toEqual([]);
    expect(avisos(s, [0, 0, 0], [0, 0, 2])).toEqual(['cruza_pilar p']);
  });

  it('pilar rodado de 90 graus', () => {
    const s = loja();
    pilar(s, { typeId: 'ct_conc_20x40', rotation: Math.PI / 2 });
    expect(avisos(s, [0.17, 0, 0], [0.17, 0, 2])).toEqual(['cruza_pilar p']);
    expect(avisos(s, [0, 0.17, 0], [0, 0.17, 2])).toEqual([]);
  });
});

describe('custo em rede grande', () => {
  it('confere cada trecho uma vez e, depois de uma edição, só o que mudou', () => {
    const s = loja();
    for (let i = 0; i < 40; i++) viga(s, { id: `v${i}`, a: { x: 0, y: i }, b: { x: 30, y: i }, sag: i % 4 === 0 ? 0.3 : 0 });
    for (let i = 0; i < 40; i++) pilar(s, { id: `p${i}`, typeId: i % 2 ? 'ct_round_30' : 'ct_conc_20x40', at: { x: (i % 8) * 4, y: Math.floor(i / 8) * 9 } });
    for (let i = 0; i < 12; i++) {
      const y = i * 3.4;
      s.exec({ type: 'addSlab', slab: makeSlab({ id: `l${i}`, typeId: Object.keys(s.project.slabTypes)[0]!, levelId: 'lv_0', heightOffset: 3, boundary: [{ x: 0, y }, { x: 30, y }, { x: 30, y: y + 3.4 }, { x: 0, y: y + 3.4 }] }) });
    }
    const lista: [P3, P3][] = Array.from({ length: 600 }, (_, i) => [[(i % 30) + 0.5, (i % 39) + 0.2, 2.7], [(i % 30) + 0.5, (i % 39) + 1.2, 2.7]]);
    const t = trechos(lista);
    const medir = () => {
      reiniciarEstatisticasCruzamentos();
      const de = performance.now();
      const n = cruzamentosComEstrutura(s.project, t.instancias, t.noMundo).length;
      return { n, ms: +(performance.now() - de).toFixed(1), ...estatisticasCruzamentos() };
    };
    const primeira = medir();
    const repetida = medir();
    t.noMundo.set('t0', [...t.noMundo.get('t0')!]);
    const umTrecho = medir();
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'novo', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 29, y: 38 }, height: 3 }) });
    const estruturaMudou = medir();
    console.log(JSON.stringify({ primeira, repetida, umTrecho, estruturaMudou }));
    expect(primeira.n).toBeGreaterThan(0);
    expect(primeira.trechos).toBe(600);
    expect(primeira.pares).toBeLessThanOrEqual(600 * 80);
    expect(repetida).toMatchObject({ trechos: 0, pares: 0, amostras: 0, n: primeira.n });
    expect(umTrecho.trechos).toBe(1);
    expect(estruturaMudou.trechos).toBe(600);
  });
});
