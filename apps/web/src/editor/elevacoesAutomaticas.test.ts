import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makeLot, makeTerrain, makeWall, type Id, type Project, type SectionView } from '@hestia/model';
import { autoElevationDerive, elevationAutoBox, elevationBackToAutoCommand, elevationCommand, ELEVATION_OFFSET } from './elevations.ts';

const parede = (id: Id, ax: number, ay: number, bx: number, by: number, levelId = 'lv_0') =>
  makeWall({ id, typeId: 'wt_alv14', levelId, a: { x: ax, y: ay }, b: { x: bx, y: by } });

/** Loja com a derivação das elevações automáticas ligada, como no controlador. */
function loja(p: Project = createEmptyProject()): ProjectStore {
  const store = new ProjectStore(p);
  let n = 0;
  store.derive = (before, after, patches) => autoElevationDerive(before, after, patches, (prefix) => `${prefix}_auto${++n}`, 'pt');
  return store;
}
const elevacoes = (s: ProjectStore): SectionView[] => s.project.views.filter((v) => v.kind === 'elevation');
const porPapel = (s: ProjectStore, role: string): SectionView => elevacoes(s).find((v) => v.role === role)!;

describe('caixa das elevações automáticas', () => {
  it('cobre todos os níveis, com 4 m além do elemento mais externo em cada lado', () => {
    const store = loja();
    store.exec({ type: 'addWall', wall: parede('w1', 0, 0, 10, 0, 'lv_0') });
    // Um segundo pavimento maior que o térreo: a caixa vem do modelo inteiro, não do nível ativo.
    store.exec({ type: 'addWall', wall: parede('w2', -2, -3, 12, 9, 'lv_1') });
    const box = elevationAutoBox(store.project)!;
    expect(box.minX).toBeLessThanOrEqual(-2);
    expect(box.maxX).toBeGreaterThanOrEqual(12);
    expect(box.minY).toBeLessThanOrEqual(-3);
    expect(box.maxY).toBeGreaterThanOrEqual(9);
    expect(ELEVATION_OFFSET).toBe(4);
    const norte = porPapel(store, 'north');
    // Norte: linha a 4 m atrás da face mais ao norte, com 4 m de folga nas pontas.
    expect(norte.a.y).toBeCloseTo(box.maxY + 4);
    expect(Math.min(norte.a.x, norte.b.x)).toBeCloseTo(box.minX - 4);
    expect(Math.max(norte.a.x, norte.b.x)).toBeCloseTo(box.maxX + 4);
    const sul = porPapel(store, 'south');
    expect(sul.a.y).toBeCloseTo(box.minY - 4);
  });
});

describe('só a obra entra na caixa (sem terreno, regiões nem lotes)', () => {
  const terrenoGrande = () => makeTerrain({ id: 'tn1', levelId: 'lv_0', pontos: [-200, -200, 1, 300, -200, 2, 50, 400, 3] });

  it('um terreno grande não alarga as elevações, nem antes nem depois da obra', () => {
    const store = loja();
    store.exec({ type: 'addWall', wall: parede('w1', 0, 0, 10, 0) });
    const antes = structuredClone(elevacoes(store));
    const box = elevationAutoBox(store.project)!;
    store.exec({ type: 'addTerrain', terrain: terrenoGrande() });
    expect(elevationAutoBox(store.project)).toEqual(box);
    expect(elevacoes(store)).toEqual(antes);
    store.exec({ type: 'setWallEnds', id: 'w1', b: { x: 12, y: 0 } });
    expect(Math.max(...elevacoes(store).flatMap((v) => [v.a.x, v.b.x]))).toBeLessThan(30);
  });

  it('terreno ou lote sozinhos não criam elevações nem têm caixa', () => {
    const store = loja();
    store.exec({ type: 'addTerrain', terrain: terrenoGrande() });
    store.exec({ type: 'addLot', lot: makeLot({ id: 'lt1', levelId: 'lv_0', contorno: [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 30 }], lados: [{ papel: 'frente', recuo: 5 }, { papel: 'lateral', recuo: 1.5 }, { papel: 'fundo', recuo: 3 }] }) });
    expect(elevationAutoBox(store.project)).toBeNull();
    expect(store.project.views).toHaveLength(0);
    // A primeira parede, com o terreno já existente, cria as elevações só em volta da parede.
    store.exec({ type: 'addWall', wall: parede('w1', 0, 0, 10, 0) });
    expect(elevacoes(store)).toHaveLength(4);
    expect(Math.max(...elevacoes(store).flatMap((v) => [v.a.x, v.b.x]))).toBeLessThan(30);
  });
});

describe('criação das elevações automáticas', () => {
  it('projeto vazio não ganha vistas; o primeiro elemento cria as quatro, num único passo de desfazer', () => {
    const store = loja();
    expect(store.project.views).toHaveLength(0);
    store.exec({ type: 'addWall', wall: parede('w1', 0, 0, 6, 0) });
    expect(elevacoes(store).map((v) => v.role)).toEqual(['north', 'south', 'east', 'west']);
    expect(elevacoes(store).every((v) => v.auto === true)).toBe(true);
    store.undo();
    expect(store.project.views).toHaveLength(0);
    expect(Object.keys(store.project.elements)).toHaveLength(0);
    store.redo();
    expect(elevacoes(store)).toHaveLength(4);
  });

  it('a configuração "Elevações automáticas" desligada não cria nem acompanha', () => {
    const store = loja();
    store.exec({ type: 'setSettings', patch: { autoElevations: false } });
    store.exec({ type: 'addWall', wall: parede('w1', 0, 0, 6, 0) });
    expect(store.project.views).toHaveLength(0);
  });

  it('não recria depois que o usuário apagou as elevações', () => {
    const store = loja();
    store.exec({ type: 'addWall', wall: parede('w1', 0, 0, 6, 0) });
    for (const v of elevacoes(store)) store.exec({ type: 'deleteView', id: v.id });
    store.exec({ type: 'addWall', wall: parede('w2', 0, 0, 0, 6) });
    expect(elevacoes(store)).toHaveLength(0);
  });

  it('projeto aberto com modelo e sem elevações não ganha vistas por uma edição', () => {
    const base = createEmptyProject();
    base.elements = { w1: { ...parede('w1', 0, 0, 6, 0), order: 0 } as never };
    const store = loja(base);
    store.exec({ type: 'addWall', wall: parede('w2', 0, 0, 0, 6) });
    expect(store.project.views).toHaveLength(0);
  });
});

describe('elevações automáticas acompanham o edifício', () => {
  it('estender uma parede reposiciona as quatro, no mesmo passo de desfazer da edição', () => {
    const store = loja();
    store.exec({ type: 'addWall', wall: parede('w1', 0, 0, 10, 0) });
    const antes = structuredClone(elevacoes(store));
    store.exec({ type: 'setWallEnds', id: 'w1', b: { x: 20, y: 0 } });
    const norte = porPapel(store, 'north');
    const norteAntes = antes.find((v) => v.role === 'north')!;
    expect(Math.max(norte.a.x, norte.b.x)).toBeGreaterThan(Math.max(norteAntes.a.x, norteAntes.b.x) + 9);
    expect(norte.auto).toBe(true);
    const leste = porPapel(store, 'east');
    expect(leste.depth).toBeGreaterThan(antes.find((v) => v.role === 'east')!.depth + 9);
    // Um único Ctrl+Z desfaz a parede e as vistas juntas.
    store.undo();
    expect(elevacoes(store)).toEqual(antes);
    expect((store.project.elements.w1 as { b: { x: number } }).b.x).toBe(10);
  });

  it('edição que não muda a extensão não mexe nas elevações (sem passo extra)', () => {
    const store = loja();
    store.exec({ type: 'addWall', wall: parede('w1', 0, 0, 10, 0) });
    store.exec({ type: 'addWall', wall: parede('w2', 2, 0, 8, 0) }); // dentro da caixa
    const snapshot = JSON.stringify(elevacoes(store));
    store.exec({ type: 'setWallEnds', id: 'w2', b: { x: 7, y: 0 } });
    expect(JSON.stringify(elevacoes(store))).toBe(snapshot);
    expect(store.undoLabel).not.toBeNull();
  });

  it('elevação manual não é tocada', () => {
    const store = loja();
    store.exec({ type: 'addWall', wall: parede('w1', 0, 0, 10, 0) });
    const norte = porPapel(store, 'north');
    store.exec({ type: 'updateView', id: norte.id, patch: { a: { x: 50, y: 50 } } });
    expect(porPapel(store, 'north').auto).toBeUndefined();
    const fixa = JSON.stringify(porPapel(store, 'north'));
    store.exec({ type: 'setWallEnds', id: 'w1', b: { x: 30, y: 0 } });
    expect(JSON.stringify(porPapel(store, 'north'))).toBe(fixa);
    // As outras seguem automáticas.
    expect(porPapel(store, 'south').auto).toBe(true);
  });
});

describe('editar à mão torna a elevação manual; "Voltar a automática" a restaura', () => {
  const prep = () => {
    const store = loja();
    store.exec({ type: 'addWall', wall: parede('w1', 0, 0, 10, 0) });
    return store;
  };

  it.each([
    ['ponta A', { a: { x: 1, y: 30 } }],
    ['ponta B', { b: { x: 1, y: 30 } }],
    ['profundidade', { depth: 3 }],
    ['soltar referências', { refs: undefined }],
  ] as Array<[string, Partial<SectionView>]>)('%s remove `auto`', (_n, patch) => {
    const store = prep();
    const id = porPapel(store, 'north').id;
    store.exec({ type: 'updateView', id, patch });
    expect(porPapel(store, 'north').auto).toBeUndefined();
  });

  it('renomear não torna manual', () => {
    const store = prep();
    store.exec({ type: 'updateView', id: porPapel(store, 'north').id, patch: { name: 'Fachada principal' } });
    expect(porPapel(store, 'north').auto).toBe(true);
  });

  it('voltar a automática reenquadra e marca de novo, num passo de desfazer', () => {
    const store = prep();
    const original = structuredClone(porPapel(store, 'north'));
    const id = original.id;
    store.exec({ type: 'updateView', id, patch: { a: { x: 50, y: 50 }, depth: 2 } });
    const cmd = elevationBackToAutoCommand(store.project, id)!;
    expect(cmd).not.toBeNull();
    store.exec(cmd);
    expect(porPapel(store, 'north')).toEqual(original);
    store.undo();
    expect(porPapel(store, 'north').auto).toBeUndefined();
  });

  it('copiar/mover a vista a deixa manual e a cópia nasce manual', async () => {
    const { viewTransformCommands } = await import('@hestia/model');
    const store = prep();
    const id = porPapel(store, 'north').id;
    const [cp] = viewTransformCommands(store.project, [id], { kind: 'translate', d: { x: 1, y: 1 } }, true);
    if (cp?.type !== 'addView') throw new Error('esperava addView');
    expect(cp.view.auto).toBeUndefined();
  });
});

describe('o botão "Elevação" (regenera as quatro como automáticas)', () => {
  it('substitui as de mesmo papel e as marca como automáticas', () => {
    const store = loja();
    store.exec({ type: 'setSettings', patch: { autoElevations: false } });
    store.exec({ type: 'addWall', wall: parede('w1', 0, 0, 10, 0) });
    const antiga: SectionView = { id: 'velha', name: 'Norte', kind: 'elevation', role: 'north', a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, depth: 2 };
    store.exec({ type: 'addView', view: antiga });
    let n = 0;
    store.exec(elevationCommand(store.project.views, elevationAutoBox(store.project)!, (p) => `${p}_n${++n}`, 'pt'));
    expect(elevacoes(store)).toHaveLength(4);
    expect(porPapel(store, 'north').id).toBe('velha');
    expect(elevacoes(store).every((v) => v.auto === true)).toBe(true);
  });
});

describe('compatibilidade com projetos antigos', () => {
  it('uma vista sem `auto` continua igual depois de salvar e reabrir, e não é reposicionada', () => {
    const base = createEmptyProject();
    const velha: SectionView = { id: 'v_old', name: 'Norte', kind: 'elevation', role: 'north', a: { x: 0, y: 5 }, b: { x: 4, y: 5 }, depth: 6 };
    base.views = [velha];
    const reaberto = JSON.parse(JSON.stringify(base)) as Project;
    expect(reaberto.views[0]).toEqual(velha);
    expect('auto' in reaberto.views[0]!).toBe(false);
    const store = loja(reaberto);
    store.exec({ type: 'addWall', wall: parede('w1', 0, 0, 40, 0) });
    expect(store.project.views).toEqual([velha]);
  });
});
