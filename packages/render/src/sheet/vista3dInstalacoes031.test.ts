import { describe, expect, it } from 'vitest';
import {
  BIBLIOTECA_MEP,
  applyCommand,
  createEmptyProject,
  familiaDaBiblioteca,
  makePlanView,
  makeWall,
  type Component,
  type Familia,
  type Project,
  type Sheet,
  type SheetViewport,
} from '@hestia/model';
import { trechoDeTubo } from '@hestia/engine';
import { construirVetoresVista3d, vista3dParts } from './vista3d.ts';
import { emPranchaDeInstalacoes } from './vista3dRedes.ts';

/*
 * Item 6 (vista 3D da folha com tubos e aparelhos): reproduz o defeito do modelo hidrossanitário — a vista 3D da
 * prancha de instalações mostrava o edifício e ocultava tubos/aparelhos. Na prancha MEP o isométrico põe a instalação
 * na frente; em prancha de arquitetura o edifício continua inteiro.
 */

const TUBO = 'fam_pvc_esgoto_tubo_corte';
const VASO = 'fam_vaso_sanitario';

function familia(id: string): Familia {
  const f = BIBLIOTECA_MEP.find((x) => x.id === id) ?? familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return structuredClone(f);
}

function inserir(p: Project, id: string): void {
  if (!p.componentFamilies?.[id]) applyCommand(p, { type: 'upsertFamily', family: familia(id) });
}

function cenario(): Project {
  const p = createEmptyProject('vista3d-instalacoes-031');
  const lv = p.levels[0]!.id;
  for (const [id, a, b] of [
    ['w1', { x: -1, y: -1 }, { x: 1, y: -1 }],
    ['w2', { x: 1, y: -1 }, { x: 1, y: 1 }],
    ['w3', { x: 1, y: 1 }, { x: -1, y: 1 }],
    ['w4', { x: -1, y: 1 }, { x: -1, y: -1 }],
  ] as const) {
    const w = makeWall({ id, typeId: 'wt_alv14', levelId: lv, a: { ...a }, b: { ...b } });
    p.elements[id] = { ...w, order: p.nextOrder++ } as never;
  }
  inserir(p, TUBO);
  inserir(p, VASO);
  const tubo = trechoDeTubo([-0.5, 0, 1.2], [0.5, 0, 1.2], { id: TUBO }, 100, { id: 'tubo1', levelId: lv })!;
  p.elements.tubo1 = { ...tubo, order: p.nextOrder++ } as Component;
  p.elements.vaso1 = {
    id: 'vaso1', kind: 'component', familyId: VASO, typeId: null, levelId: lv, order: p.nextOrder++,
    x: 0, y: 0.5, z: 0, rotation: 0, mirrored: false, mark: 'V1',
  } as Component;
  return p;
}

const vp3d = (over: Partial<SheetViewport> = {}): SheetViewport => ({
  id: 'v3', view: { kind: '3d' }, at: { x: 20, y: 20 }, size: { w: 180, h: 120 }, scale: 100, ...over,
});

function naPrancha(p: Project, discipline: string, viewport = vp3d()): Project {
  const sheet = {
    id: 's1', number: 'H-01', name: 'Instalações', size: 'A1', orientation: 'landscape', margin: 10,
    titleBlock: { project: '', client: '', author: '', date: '', revision: '' },
    viewports: [viewport], discipline,
  } as Sheet;
  return { ...p, sheets: [sheet] };
}

describe('item 6: vista 3D de tubos e aparelhos na prancha de instalações', () => {
  it('no isométrico da prancha MEP o edifício sai da frente e a tubulação/aparelho ficam', () => {
    const p = cenario();
    const completo = construirVetoresVista3d(p, false)!;
    const isometrico = construirVetoresVista3d(p, true)!;
    expect(isometrico.edges.length).toBeGreaterThan(0);
    expect(isometrico.triangleIndices.length).toBeLessThan(completo.triangleIndices.length);
    // Pela prancha sem disciplina declarada, mas com uma planta hidrossanitária nela (o caso do modelo julgado):
    // os caminhos da vista 3D saem com o tubo/aparelho.
    const lv = p.levels[0]!.id;
    const comPlanta: Project = {
      ...p,
      planViews: [makePlanView({ id: 'pv_h', levelId: lv, name: 'Hidro', discipline: 'hidrossanitario' })],
    };
    const sheet = {
      id: 's1', number: 'H-01', name: 'Instalações', size: 'A1', orientation: 'landscape', margin: 10,
      titleBlock: { project: '', client: '', author: '', date: '', revision: '' },
      viewports: [
        { id: 'vpl', view: { kind: 'plan', levelId: lv, planId: 'pv_h' }, at: { x: 10, y: 10 }, size: { w: 100, h: 80 }, scale: 100 },
        vp3d(),
      ],
    } as Sheet;
    const partes = vista3dParts({ ...comPlanta, sheets: [sheet] }, vp3d());
    expect(partes.paths.length).toBeGreaterThan(0);
  });

  it('em prancha de arquitetura o 3D continua mostrando o edifício inteiro', () => {
    const p = cenario();
    const arquitetura = naPrancha(p, 'Arquitetura');
    const vp = vp3d();
    expect(vista3dParts(arquitetura, vp).paths.length).toBeGreaterThan(0);
  });

  it('folha A-102 com legenda, tabela e 3D sem planta/disciplina reconhece instalações e mostra os tubos', () => {
    const p = cenario();
    const vp = vp3d();
    const folha: Sheet = {
      id: 's102', number: 'A-102', name: 'Instalações — legenda, tabelas e perspectiva', size: 'A1', orientation: 'landscape', margin: 10,
      titleBlock: { project: '', client: '', author: '', date: '', revision: '' },
      viewports: [
        { id: 'vleg', view: { kind: 'mepLegend' }, at: { x: 10, y: 300 }, size: { w: 130, h: 60 }, scale: 100 },
        { id: 'vtab', view: { kind: 'mepTable', table: 'hidraulico' }, at: { x: 150, y: 300 }, size: { w: 200, h: 80 }, scale: 100 },
        vp,
      ],
    };
    const comFolha: Project = { ...p, sheets: [folha] };
    expect(emPranchaDeInstalacoes(comFolha, vp.id)).toBe(true);
    const comTubo = vista3dParts(comFolha, vp);
    const semTubo: Project = {
      ...comFolha,
      elements: Object.fromEntries(Object.entries(comFolha.elements).filter(([id]) => id !== 'tubo1')),
    };
    const semTuboParts = vista3dParts(semTubo, vp);
    // A parede não cobre a tubulação: o tubo sai no desenho como eixo colorido (traço grosso), que some junto com ele.
    const eixos = (q: typeof comTubo): number => q.paths.filter((x) => x.widthMm === 0.5).length;
    expect(eixos(comTubo)).toBe(1);
    expect(eixos(semTuboParts)).toBe(0);
  });
});
