import { describe, expect, it } from 'vitest';
import type { Polygon } from '@hestia/geom';
import type { Command } from '../commands.ts';
import { createEmptyProject } from '../defaults.ts';
import { ProjectStore } from '../history.ts';
import { makeRoom } from '../room.ts';
import { makeStair } from '../stair.ts';
import { makeWall } from '../wall.ts';
import type { Opening } from '../types.ts';
import { plantaAnalisavel, type EntradaGeometria } from './plantaAnalisavel.ts';
import { categoriaDoMovel, usoDoAmbiente, zonaDoUso } from './uso.ts';
import { medirPoligono } from './geometria.ts';

const rect = (x0: number, y0: number, x1: number, y1: number): Polygon => [[{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]];
const wall = (id: string, a: [number, number], b: [number, number], t = 'wt_alv9', lv = 'lv_0'): Command => ({ type: 'addWall', wall: makeWall({ id, typeId: t, levelId: lv, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] } }) });
const op = (id: string, kind: 'door' | 'window', host: string, typeId: string, offset: number, extra: Partial<Opening> = {}): Command => ({
  type: 'addOpening',
  opening: { id, kind, typeId, hostId: host, offset, flipHand: false, flipFacing: false, sillOverride: null, mark: '', ...extra },
});
const room = (id: string, nome: string, x: number, y: number, lv = 'lv_0'): Command => ({ type: 'addRoom', room: makeRoom({ id, levelId: lv, name: nome, number: '', point: { x, y } }) });

/** Duas peças de 4 × 4 m lado a lado (8 × 4), porta na divisória, janela no quarto e entrada na sala (fachada sul, que corre de x = 8 a 0). */
function duasPecas(extra: Command[] = [], norte?: number) {
  const store = new ProjectStore(createEmptyProject('t'));
  const cmds: Command[] = [
    wall('S', [8, 0], [0, 0], 'wt_ext19'),
    wall('O', [0, 0], [0, 4], 'wt_ext19'),
    wall('N', [0, 4], [8, 4], 'wt_ext19'),
    wall('L', [8, 4], [8, 0], 'wt_ext19'),
    wall('D', [4, 0], [4, 4]),
    op('porta', 'door', 'D', 'ot_p80', 2, { flipFacing: true }),
    op('jan', 'window', 'S', 'ot_j120', 2),
    op('entrada', 'door', 'S', 'ot_p90', 6),
    room('a', 'Sala de estar', 2, 2),
    room('b', 'Quarto', 6, 2),
    ...extra,
  ];
  for (const c of cmds) store.exec(c);
  const p = norte === undefined ? store.project : { ...store.project, localizacao: { origemE: 0, origemN: 0, cotaZero: 0, norteVerdadeiro: norte } };
  const geo: EntradaGeometria = { poligonos: { a: rect(0.1, 0.1, 3.95, 3.9), b: rect(4.05, 0.1, 7.9, 3.9) }, regioesFechadas: { lv_0: [rect(0.1, 0.1, 3.95, 3.9), rect(4.05, 0.1, 7.9, 3.9)] } };
  return plantaAnalisavel(p, geo);
}

describe('plantaAnalisavel', () => {
  it('lê ambientes com uso, zona, área e dimensões', () => {
    const pav = duasPecas().pavimentos[0]!;
    const a = pav.ambientes.find((x) => x.id === 'a')!;
    expect(a.uso).toBe('sala');
    expect(a.zona).toBe('social');
    expect(a.area).toBeCloseTo(3.85 * 3.8, 3);
    expect(a.larguraUtil).toBeCloseTo(3.8, 2);
    expect(a.comprimento).toBeCloseTo(3.85, 2);
    expect(pav.ambientes.find((x) => x.id === 'b')!.uso).toBe('quarto');
    expect(pav.ambientes.find((x) => x.id === 'b')!.zona).toBe('intima');
  });

  it('liga a porta da divisória aos dois ambientes e a de fachada ao exterior', () => {
    const pav = duasPecas().pavimentos[0]!;
    const ab = pav.aberturas.find((x) => x.id === 'porta')!;
    const lados = [ab.esquerda, ab.direita].map((l) => l.ambienteId).sort();
    expect(lados).toEqual(['a', 'b']);
    expect(ab.paraExterior).toBe(false);
    expect(pav.conexoes.some((c) => c.via === 'porta' && [c.a, c.b].sort().join() === 'a,b')).toBe(true);
    const en = pav.aberturas.find((x) => x.id === 'entrada')!;
    expect(en.paraExterior).toBe(true);
    expect(en.ambienteInterno).toBe('a');
    expect(pav.conexoes.some((c) => c.b === 'exterior' && c.a === 'a')).toBe(true);
  });

  it('janela exterior conta área e liga o ambiente à luz; ambiente sem janela não', () => {
    const pav = duasPecas().pavimentos[0]!;
    const b = pav.ambientes.find((x) => x.id === 'b')!;
    const a = pav.ambientes.find((x) => x.id === 'a')!;
    expect(b.temJanelaExterior).toBe(true);
    expect(b.areaJanelas).toBeCloseTo(1.2 * 1.2, 3);
    expect(a.temJanelaExterior).toBe(false);
  });

  it('entrada principal é a porta exterior, e o lado de giro da porta vem de flipFacing', () => {
    const pl = duasPecas();
    expect(pl.entradaPrincipal?.aberturaId).toBe('entrada');
    const ab = pl.pavimentos[0]!.aberturas.find((x) => x.id === 'porta')!;
    expect(ab.giraPara).toBe('direita');
    expect(ab.varredura).toHaveLength(1);
    expect(ab.dobradica).toBe('a');
    expect(pl.pavimentos[0]!.aberturas.find((x) => x.id === 'jan')!.giraPara).toBeNull();
  });

  it('orientação da janela segue o norte verdadeiro', () => {
    const jan = (n?: number) => duasPecas([], n).pavimentos[0]!.aberturas.find((x) => x.id === 'jan')!;
    expect(jan().orientacao).toBe('S'); // fachada sul: normal exterior −y, norte = +y
    expect(jan(Math.PI).orientacao).toBe('N');
    expect(jan(Math.PI / 2).orientacao).toBe('E');
  });

  it('adjacência entre as peças pela parede de 9 cm', () => {
    const pav = duasPecas().pavimentos[0]!;
    expect(pav.adjacencias).toHaveLength(1);
    expect(pav.adjacencias[0]!.compartilhado).toBeGreaterThan(3.5);
    expect(pav.adjacencias[0]!.separacao).toBeCloseTo(0.1, 2);
  });

  it('ambiente sem contorno resolvido é ignorado com aviso', () => {
    const store = new ProjectStore(createEmptyProject('t'));
    store.exec(room('x', 'Sala', 1, 1));
    const pl = plantaAnalisavel(store.project, { poligonos: { x: null } });
    expect(pl.pavimentos[0]!.ambientes).toHaveLength(0);
    expect(pl.avisos.length).toBe(1);
  });

  it('escada: largura, espelho, piso e a ligação entre pavimentos', () => {
    const run = (n: number, piso: number) => ({
      id: 'r',
      kind: 'run' as const,
      boundaryLeft: [{ a: { x: 1.2, y: 0.5 }, b: { x: 1.2, y: 0.5 + (n - 1) * piso }, sag: 0 }],
      boundaryRight: [{ a: { x: 0.2, y: 0.5 }, b: { x: 0.2, y: 0.5 + (n - 1) * piso }, sag: 0 }],
      risers: Array.from({ length: n }, (_, i) => ({ a: { x: 0.2, y: 0.5 + i * piso }, b: { x: 1.2, y: 0.5 + i * piso }, sag: 0 })),
      path: [],
    });
    const store = new ProjectStore(createEmptyProject('t'));
    for (const c of [
      wall('S', [4, 0], [0, 0], 'wt_ext19'), wall('O', [0, 0], [0, 6], 'wt_ext19'), wall('N', [0, 6], [4, 6], 'wt_ext19'), wall('L', [4, 6], [4, 0], 'wt_ext19'),
      room('hall', 'Hall', 2, 3),
      { type: 'addStair', stair: makeStair({ id: 'es', typeId: 'stt_monolitica', levelId: 'lv_0', components: [run(17, 0.285)] }) } as Command,
    ]) store.exec(c);
    const pl = plantaAnalisavel(store.project, { poligonos: { hall: rect(0.1, 0.1, 3.9, 5.9) } });
    const e = pl.pavimentos[0]!.escadas[0]!;
    expect(e.largura).toBeCloseTo(1, 3);
    expect(e.piso).toBeCloseTo(0.285, 3);
    expect(e.nEspelhos).toBe(17);
    expect(e.espelho).toBeCloseTo(3 / 17, 3);
    expect(e.relacao).toBeCloseTo(2 * (3 / 17) + 0.285, 3);
    expect(e.ambienteBaseId).toBe('hall');
    expect(pl.ligacoes[0]).toMatchObject({ escadaId: 'es', deId: 'lv_0', paraId: 'lv_1' });
  });

  it('móveis: componente entra com categoria, retângulo, rotação e ambiente', () => {
    const store = new ProjectStore(createEmptyProject('t'));
    store.exec(wall('S', [4, 0], [0, 0], 'wt_ext19'));
    store.exec(room('r', 'Quarto', 2, 2));
    const p = structuredClone(store.project);
    p.componentFamilies = {
      fam_cama: {
        formato: 'hestia-familia', versao: 1, id: 'fam_cama', nome: 'Cama', categoria: 'mobiliario', unidade: 'mm', hospedagem: 'nivel', origem: 'canto',
        parametros: [
          { id: 'L', nome: 'L', tipo: 'comprimento', escopo: 'instancia', padrao: 1600 },
          { id: 'A', nome: 'A', tipo: 'comprimento', escopo: 'instancia', padrao: 500 },
          { id: 'P', nome: 'P', tipo: 'comprimento', escopo: 'instancia', padrao: 2000 },
        ],
        planos: [], pecas: [], aninhados: [], ferragens: [], tipos: [],
      },
    } as never;
    p.elements['c1'] = { id: 'c1', kind: 'component', familyId: 'fam_cama', typeId: null, levelId: 'lv_0', order: 99, x: 1, y: 1, z: 0, rotation: Math.PI / 2, mirrored: false, mark: '' } as never;
    const pl = plantaAnalisavel(p, { poligonos: { r: rect(0, 0, 4, 4) } });
    const m = pl.pavimentos[0]!.moveis[0]!;
    expect(m.categoria).toBe('cama');
    expect(m.largura).toBeCloseTo(1.6, 5);
    expect(m.profundidade).toBeCloseTo(2, 5);
    expect(m.ambienteId).toBe('r');
    expect(m.altura).toBeCloseTo(0.5, 5);
    expect(m.frente!.x).toBeCloseTo(1, 5); // rotação de 90°: a frente (−y local) aponta para +x
    expect(pl.pavimentos[0]!.ambientes[0]!.moveisIds).toEqual(['c1']);
  });
});

describe('uso e geometria', () => {
  it('uso pelo nome (pt/en/es) e pela categoria', () => {
    expect(usoDoAmbiente('Suíte master', undefined)).toMatchObject({ uso: 'quarto', principalPeloNome: true });
    expect(usoDoAmbiente('Banheiro da suíte', undefined).uso).toBe('banho');
    expect(usoDoAmbiente('Lavabo', undefined).uso).toBe('lavabo');
    expect(usoDoAmbiente('Sala de jantar', undefined).uso).toBe('jantar');
    expect(usoDoAmbiente('Living room', undefined).uso).toBe('sala');
    expect(usoDoAmbiente('Kitchen', undefined).uso).toBe('cozinha');
    expect(usoDoAmbiente('Home office', undefined).uso).toBe('escritorio');
    expect(usoDoAmbiente('Corredor', undefined).uso).toBe('circulacao');
    expect(usoDoAmbiente('Sala 1', 'rc_quarto').uso).toBe('quarto'); // a categoria vale mais que o nome
    expect(usoDoAmbiente('X1', 'rc_quarto').uso).toBe('quarto');
    expect(usoDoAmbiente('X1', undefined)).toMatchObject({ uso: 'outro', reconhecido: false });
    expect(zonaDoUso('lavabo')).toBe('molhada');
  });

  it('categoria de móvel pela família', () => {
    expect(categoriaDoMovel('fam_cama', 'Cama')).toBe('cama');
    expect(categoriaDoMovel('fam_sofa_l', 'Sofá modular em L')).toBe('sofa');
    expect(categoriaDoMovel('fam_guarda_roupa_modulo', 'Guarda-roupa')).toBe('guarda_roupa');
    expect(categoriaDoMovel('fam_base_pia', 'Base de pia')).toBe('pia');
    expect(categoriaDoMovel('fam_vaso_sanitario', 'Vaso sanitário')).toBe('vaso_sanitario');
    expect(categoriaDoMovel('fam_mesa_jantar', 'Mesa de jantar retangular')).toBe('mesa_jantar');
    expect(categoriaDoMovel('fam_criado_mudo', 'Criado-mudo')).toBe('criado_mudo');
    expect(categoriaDoMovel('fam_xyz', 'Coisa')).toBe('outro');
  });

  it('largura útil e proporção de ambiente em L vêm do retângulo dominante (braço principal)', () => {
    const L: Polygon = [[{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 2.5 }, { x: 2.5, y: 2.5 }, { x: 2.5, y: 5 }, { x: 0, y: 5 }]];
    const m = medirPoligono(L);
    expect(m.larguraUtil).toBeCloseTo(2.5, 1);
    expect(m.comprimento).toBeCloseTo(5, 1);
    expect(m.proporcao).toBeCloseTo(2, 1);
    expect(m.area).toBeCloseTo(18.75, 3);
    // faixa de 2,67 × 10 com um recorte estreito de 0,9 m na ponta: a largura é a da faixa, não uma média
    const faixa: Polygon = [[{ x: 0, y: 0 }, { x: 2.67, y: 0 }, { x: 2.67, y: 10 }, { x: 0, y: 10 }, { x: 0, y: 2 }, { x: -1.5, y: 2 }, { x: -1.5, y: 1 }, { x: 0, y: 1 }]];
    const f = medirPoligono(faixa);
    expect(f.larguraUtil).toBeCloseTo(2.67, 1);
    expect(f.comprimento).toBeCloseTo(10, 1);
  });

  it('retângulo simples e girado mantêm as medidas exatas', () => {
    const r = medirPoligono(rect(0, 0, 3.8, 5.2));
    expect(r.larguraUtil).toBeCloseTo(3.8, 5);
    expect(r.comprimento).toBeCloseTo(5.2, 5);
    const a = Math.PI / 6;
    const rot: Polygon = [[[0, 0], [4, 0], [4, 3], [0, 3]].map(([x, y]) => ({ x: x! * Math.cos(a) - y! * Math.sin(a), y: x! * Math.sin(a) + y! * Math.cos(a) }))];
    expect(medirPoligono(rot).larguraUtil).toBeCloseTo(3, 3);
  });
});
