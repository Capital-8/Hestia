import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  emptyTitleBlock,
  familiaDaBiblioteca,
  makeFloor,
  makeRoom,
  makeWall,
  type Project,
} from '@hestia/model';
import { buildSheetDrawList } from './build.ts';
import { sheetCacheStats } from './partsCache.ts';
import {
  entradaDoIndice,
  estatisticasRecorteHachura,
  indiceDeOclusores,
  oclusorDe,
  recortarPaginacao,
  zerarEstatisticasRecorteHachura,
} from './recorteHachura.ts';

const quadrado = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

describe('paginação: grade de caixas antes do recorte exato', () => {
  it('não consulta nem testa oclusores distantes e mantém os trechos visíveis iguais', () => {
    const perto = oclusorDe([quadrado(10, 0, 12, 2)]);
    const distantes = Array.from({ length: 1000 }, (_, i) => oclusorDe([quadrado(1000 + i * 2, 0, 1001 + i * 2, 2)]));
    const indice = indiceDeOclusores([
      ...distantes.map((o) => entradaDoIndice(o, 2)),
      entradaDoIndice(perto, 2),
    ]);
    const linha = { pts: [{ x: 0, y: 1 }, { x: 20, y: 1 }], closed: false, widthMm: 0.13, color: '#000000' };

    zerarEstatisticasRecorteHachura();
    const partes = recortarPaginacao([linha], [], { indice, ordemMinima: 0 });
    expect(partes.map((p) => p.pts.map((q) => [q.x, q.y]))).toEqual([
      [[0, 1], [10, 1]],
      [[12, 1], [20, 1]],
    ]);
    expect(estatisticasRecorteHachura()).toEqual({
      chamadas: 1,
      segmentos: 1,
      candidatos: 1,
      perto: 1,
      arestas: 4,
      saidas: 2,
    });

    // Oclusor da mesma ordem ou anterior não esconde a paginação: o trecho inteiro fica visível.
    zerarEstatisticasRecorteHachura();
    const inteira = recortarPaginacao([linha], [], { indice, ordemMinima: 2 });
    expect(inteira.map((p) => p.pts.map((q) => [q.x, q.y]))).toEqual([[[0, 1], [20, 1]]]);
    expect(estatisticasRecorteHachura()).toMatchObject({ segmentos: 1, candidatos: 0, perto: 0, arestas: 0, saidas: 1 });
  });
});

/** Projeto de 36 salas (5 x 4 m) com 6 camas cada (216 camas), piso de madeira, paredes e ambientes. */
function projetoGrande(): { project: Project; sheetId: string } {
  const s = new ProjectStore(createEmptyProject('g'));
  const moveis: Record<string, unknown> = {};
  for (let i = 0; i < 6; i++) {
    for (let j = 0; j < 6; j++) {
      const x = i * 5, y = j * 4;
      const a = [{ x, y }, { x: x + 5, y }, { x: x + 5, y: y + 4 }, { x, y: y + 4 }];
      s.exec({ type: 'addFloor', floor: makeFloor({ id: `f${i}_${j}`, typeId: 'ft_madeira', levelId: 'lv_0', boundary: a, holes: [] }) });
      a.forEach((q, k) => s.exec({
        type: 'addWall',
        wall: makeWall({ id: `w${i}_${j}_${k}`, typeId: 'wt_alv14', levelId: 'lv_0', a: q, b: a[(k + 1) % 4]!, locationLine: 'finishInterior' }),
      }));
      s.exec({ type: 'addRoom', room: makeRoom({ id: `r${i}_${j}`, levelId: 'lv_0', name: 'Sala', number: `${i}${j}`, point: { x: x + 1, y: y + 3 } }) });
      for (let m = 0; m < 6; m++) {
        moveis[`c${i}_${j}_${m}`] = {
          id: `c${i}_${j}_${m}`, kind: 'component', familyId: 'fam_cama', typeId: null, levelId: 'lv_0',
          order: 5000 + m, x: x + 0.9 + (m % 3) * 1.5, y: y + 1 + Math.floor(m / 3) * 1.8, z: 0,
          rotation: 0, mirrored: false, mark: 'M', values: {},
        };
      }
    }
  }
  const sheet = {
    id: 'sh', number: 'G', name: 'g', size: 'A0', orientation: 'landscape', margin: 10, titleBlock: emptyTitleBlock(),
    viewports: [{ id: 'v', view: { kind: 'plan', levelId: 'lv_0' }, at: { x: 20, y: 20 }, size: { w: 700, h: 600 }, scale: 50 }],
  };
  const project = {
    ...s.project,
    componentFamilies: { fam_cama: structuredClone(familiaDaBiblioteca('fam_cama')!) },
    elements: { ...s.project.elements, ...moveis },
    sheets: [sheet],
  } as unknown as Project;
  return { project, sheetId: sheet.id };
}

describe('projeto grande: trabalho do desenho da prancha sem medir relógio', () => {
  it('conta os traços, a hachura e o trabalho do recorte (candidatos, oclusores perto e arestas)', () => {
    const { project, sheetId } = projetoGrande();
    sheetCacheStats.clear();
    zerarEstatisticasRecorteHachura();
    const lista = buildSheetDrawList(project, sheetId, 'pt');
    expect(lista).not.toBeNull();
    let tracos = 0, hachura = 0;
    for (const g of lista!.groups) {
      tracos += g.paths.length;
      for (const p of g.paths) if (p.role === 'hatch') hachura++;
    }
    // 10866 + 6 traços de cada uma das 36 camas: o símbolo de planta ganhou edredom, virado e travesseiros (0.3.x).
    expect(tracos).toBe(11082);
    expect(hachura).toBe(9216);
    expect(estatisticasRecorteHachura()).toEqual({
      chamadas: 36,
      segmentos: 5142,
      candidatos: 120619,
      perto: 49200,
      arestas: 324776,
      saidas: 3470,
    });
  }, 60_000);
});
