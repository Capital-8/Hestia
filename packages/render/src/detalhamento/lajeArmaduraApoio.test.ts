import { describe, expect, it } from 'vitest';
import type { Vec2 } from '@hestia/geom';
import {
  ProjectStore,
  createEmptyProject,
  isSlab,
  makeBeam,
  makeLevel,
  makeSlab,
  type Beam,
  type Project,
  type Slab,
} from '@hestia/model';
import { coletarBarrasEstruturais } from '../armaduras/coleta.ts';
import { coletarArmadurasDoProjeto } from '../model3d/armaduraOverlay.ts';
import { detalharLaje } from './laje.ts';

const OPC = { lang: 'pt' as const, perfil: 'cor' as const };
const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];
const reto = (id: string, ax: number, ay: number, bx: number, by: number): Omit<Beam, 'order'> =>
  makeBeam({ id, typeId: 'bt_conc_20x50', levelId: 'lv_0', a: { x: ax, y: ay }, b: { x: bx, y: by } });

function cenario(): { p: Project; esq: Slab; dir: Slab } {
  const base = createEmptyProject('laje-armadura-detalhe');
  base.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })];
  base.slabTypes.ls_mac12 = {
    ...base.slabTypes.ls_mac12!,
    estrutural: true,
    recobrimentoMm: 20,
    armadura: [{ papel: 'malha', face: 'inferior', bitolaMm: 8, espacamentoCm: 20, direcao: 'x' }],
  };
  const s = new ProjectStore(base);
  for (const v of [
    reto('borda_esq', 0, 0, 0, 4),
    reto('borda_dir', 8, 0, 8, 4),
    reto('borda_baixo', 0, 0, 8, 0),
    reto('borda_cima', 0, 4, 8, 4),
    reto('meio', 4, 0, 4, 4),
  ]) {
    s.exec({ type: 'addBeam', beam: v });
  }
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'laje', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(0, 0, 8, 4), marca: 'LJ1' }) });
  s.exec({ type: 'splitSlabByBeams', id: 'laje' });
  const slabs = Object.values(s.project.elements).filter(isSlab).sort((a, b) => a.id.localeCompare(b.id));
  const esq = slabs[0]!;
  const apoio = esq.apoiosBorda!.find((a) => a.vigaId === 'meio')!;
  s.exec({
    type: 'updateElements',
    ids: [esq.id],
    patch: {
      marca: 'LJ1',
      armadurasApoio: [{ borda: apoio.borda, vigaId: 'meio', bitolaMm: 10, espacamentoCm: 25, esquerdaM: 0.75, direitaM: 0.5 }],
    },
  });
  s.exec({ type: 'updateElements', ids: [slabs[1]!.id], patch: { marca: 'LJ2' } });
  return { p: s.project, esq: s.project.elements[esq.id] as Slab, dir: s.project.elements[slabs[1]!.id] as Slab };
}

const labelsDe = (d: { lista: { labels: readonly { text: string }[] } }): string[] => d.lista.labels.map((l) => l.text);

describe('laje dividida: planta, corte, chamadas, tabela e 3D com as mesmas barras', () => {
  it('5: a negativa da viga interna aparece igual no detalhamento e na coleta 3D (16 barras de 1,25 m)', () => {
    const { p, esq } = cenario();
    const detalhe = detalharLaje(p, esq.id, OPC);
    expect(detalhe.avisos).toEqual([]);
    const plantas = detalhe.desenhos.filter((d) => d.id.startsWith('planta-negativa-'));
    expect(plantas.length).toBeGreaterThan(0);
    const labelsPlanta = plantas.flatMap(labelsDe);
    const chamadaPlanta = labelsPlanta.find((t) => /^16 N\d+ ø10,0 c\/25 C=125$/.test(t));
    expect(chamadaPlanta).toBeDefined();
    const numero = /^16 (N\d+)/.exec(chamadaPlanta!)![1]!;

    const cortes = detalhe.desenhos.filter((d) => d.id.startsWith('corte-'));
    const labelsCorte = cortes.flatMap(labelsDe);
    expect(labelsCorte.some((t) => t.includes(`${numero} ø10,0 c/25`))).toBe(true);

    const tabela = detalhe.desenhos.find((d) => d.id === 'tabela-ferros')!;
    expect(tabela).toBeDefined();
    const labelsTabela = labelsDe(tabela);
    expect(labelsTabela).toContain('16');
    expect(labelsTabela.some((t) => t.includes('10'))).toBe(true);
    expect(labelsTabela.some((t) => t.includes('125'))).toBe(true);
    expect(detalhe.desenhos.some((d) => d.id.startsWith('forma-') && labelsDe(d).includes(numero))).toBe(true);

    const tresD = coletarArmadurasDoProjeto(p);
    const barras3d = tresD.barras.filter((b) => b.bitolaMm === 10 && b.face === 'superior');
    expect(barras3d).toHaveLength(16);
    for (const b of barras3d) expect(b.comprimentoM).toBeCloseTo(1.25, 9);
    const coleta2d = coletarBarrasEstruturais(p);
    expect(coleta2d.barras.filter((b) => b.barra.bitolaMm === 10 && b.barra.face === 'superior')).toHaveLength(16);
  });

  it('4: o detalhamento da laje também leva o aviso de rebaixo', () => {
    const { p, esq, dir } = cenario();
    const s = new ProjectStore(p);
    const apoio = esq.apoiosBorda!.find((a) => a.vigaId === 'meio')!;
    s.exec({
      type: 'updateElements',
      ids: [esq.id],
      patch: { armadurasApoio: [{ borda: apoio.borda, vigaId: 'meio', bitolaMm: 10, espacamentoCm: 25, esquerdaM: 0.75, direitaM: 0.75 }] },
    });
    s.exec({ type: 'updateElements', ids: [dir.id], patch: { heightOffset: -0.3 } });
    const d = detalharLaje(s.project, esq.id, OPC);
    expect(d.avisos.some((a) => a.includes('rebaixo'))).toBe(true);
  });
});
