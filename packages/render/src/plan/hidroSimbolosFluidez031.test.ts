import { BIBLIOTECA_MEP, ProjectStore, createEmptyProject, type Component, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { estatisticasConexoesPlanta, geometriaConexaoPlanta, zerarEstatisticasConexoesPlanta } from '@hestia/engine';
import { componentsPlanOps } from './planComponents.ts';
import { estatisticasTuboPlanta, zerarEstatisticasTuboPlanta } from './planTubo.ts';
import { LIGHT, type StrokeOp } from './types.ts';

/*
 * Fluidez do desenho em planta das conexões de tubo (ficha hidro-simbolos, 031): cena grande de 300 conexões mistas (joelhos
 * 45°/90°, redução excêntrica, tê, junção 45° e luva de redução). O contorno é gerado uma vez por instância e cacheado; mover,
 * inserir, apagar, desfazer/refazer, redesenhar, mudar o zoom e a escala do papel só recalcula o que mudou. Os contadores são
 * os do gerador de geometria e os do desenho de tubo/conexão.
 */

const HP: [number, number] = [Math.PI / 2, Math.PI / 2];
const CASOS: ReadonlyArray<readonly [string, [number, number]]> = [
  ['fam_pvc_esgoto_joelho45', HP],
  ['fam_pvc_esgoto_joelho90', HP],
  ['fam_pvc_esgoto_reducao_excentrica', HP],
  ['fam_pvc_esgoto_te', HP],
  ['fam_pvc_esgoto_juncao45', HP],
  ['fam_pvc_soldavel_joelho90', HP],
  ['fam_pvc_soldavel_luva_reducao', HP],
];
const QTD = 300;

function familiaDe(id: string) {
  const f = BIBLIOTECA_MEP.find((x) => x.id === id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return structuredClone(f);
}

function conexao(id: string, familyId: string, i: number, x: number, y: number, inclinacao: [number, number] = HP): Component {
  const f = familiaDe(familyId);
  return {
    id, kind: 'component', familyId, typeId: f.tipoPadrao ?? null, levelId: 'lv_0',
    order: i + 1, x, y, z: 0.5, rotation: 0, mirrored: false, mark: id, inclinacao,
  };
}

function cenario(qtd = QTD): Project {
  const p = createEmptyProject('hidro-simbolos-fluidez');
  p.componentFamilies = {};
  for (const [id] of CASOS) p.componentFamilies[id] = familiaDe(id);
  for (let i = 0; i < qtd; i++) {
    const [fid, incl] = CASOS[i % CASOS.length]!;
    const id = `c${i}`;
    p.elements[id] = conexao(id, fid, i, (i % 20) * 2, 100 + Math.floor(i / 20) * 2, incl);
  }
  return p;
}

const fechados = (o: { strokes: StrokeOp[] }): StrokeOp[] => o.strokes.filter((s) => s.closed);
const ops = (p: Project, zoom?: number) =>
  componentsPlanOps(p, 'lv_0', LIGHT, undefined, false, 'medium', false, zoom === undefined ? {} : { zoom });

describe('fluidez do desenho das conexões de tubo (031): 300 conexões mistas', () => {
  it('desenha uma vez, reaproveita no redesenho/pan/zoom, e mover/inserir/apagar/desfazer só toca no alterado', () => {
    const store = new ProjectStore(cenario(QTD));
    const ids = Array.from({ length: QTD }, (_, i) => `c${i}`);
    const refs = new Map(ids.map((id) => [id, store.project.elements[id] as Component]));
    const geos = new Map<string, ReturnType<typeof geometriaConexaoPlanta>>();

    zerarEstatisticasTuboPlanta();
    zerarEstatisticasConexoesPlanta();
    const tFrio0 = performance.now();
    const inicial = ops(store.project);
    const msFrio = performance.now() - tFrio0;
    expect(fechados(inicial)).toHaveLength(QTD);
    expect(estatisticasTuboPlanta()).toEqual({ calculos: QTD, acertos: 0 });
    expect(estatisticasConexoesPlanta().calculos).toBe(QTD);
    for (const id of ids) geos.set(id, geometriaConexaoPlanta(store.project, store.project.elements[id] as Component));
    expect(estatisticasConexoesPlanta().calculos).toBe(QTD);
    expect(msFrio).toBeLessThan(8000);

    // Redesenhar (pan/redesenho no mesmo zoom) não recalcula nada.
    zerarEstatisticasTuboPlanta();
    zerarEstatisticasConexoesPlanta();
    const tQuente0 = performance.now();
    for (let k = 0; k < 10; k++) expect(fechados(ops(store.project))).toHaveLength(QTD);
    const msQuente = performance.now() - tQuente0;
    expect(estatisticasTuboPlanta()).toEqual({ calculos: 0, acertos: QTD * 10 });
    expect(estatisticasConexoesPlanta().calculos).toBe(0);
    expect(msQuente).toBeLessThan(3000);

    // Zoom diferente (simplificado no pequeno, detalhado no grande) e escala da folha: a geometria não é refeita.
    zerarEstatisticasConexoesPlanta();
    const tZoom0 = performance.now();
    const pequeno = componentsPlanOps(store.project, 'lv_0', LIGHT, undefined, false, 'medium', false, { zoom: 20 });
    expect(pequeno.strokes.filter((s) => !s.closed).length).toBeGreaterThanOrEqual(QTD);
    expect(fechados(pequeno)).toHaveLength(0);
    expect(fechados(ops(store.project, 400))).toHaveLength(QTD);
    const folha = componentsPlanOps(store.project, 'lv_0', LIGHT, undefined, false, 'medium', false, { escala: 50 });
    expect(fechados(folha)).toHaveLength(QTD);
    const msZoom = performance.now() - tZoom0;
    expect(estatisticasConexoesPlanta().calculos).toBe(0);
    expect(msZoom).toBeLessThan(3000);

    // Inserir uma conexão nova: só a nova é desenhada/gerada.
    zerarEstatisticasTuboPlanta();
    zerarEstatisticasConexoesPlanta();
    const tInsert0 = performance.now();
    const nova = conexao('cNova', 'fam_pvc_esgoto_te', QTD, 50, 50);
    store.exec({ type: 'addComponent', component: nova });
    expect(fechados(ops(store.project))).toHaveLength(QTD + 1);
    const msInsert = performance.now() - tInsert0;
    expect(estatisticasTuboPlanta()).toEqual({ calculos: 1, acertos: QTD });
    expect(estatisticasConexoesPlanta().calculos).toBe(1);
    for (const id of ids) expect(store.project.elements[id]).toBe(refs.get(id));
    expect(msInsert).toBeLessThan(3000);

    // Apagar a nova: os 300 existentes continuam no cache; desfazer/refazer idem.
    zerarEstatisticasTuboPlanta();
    zerarEstatisticasConexoesPlanta();
    store.exec({ type: 'deleteElements', ids: ['cNova'] });
    expect(fechados(ops(store.project))).toHaveLength(QTD);
    expect(estatisticasTuboPlanta()).toEqual({ calculos: 0, acertos: QTD });
    expect(estatisticasConexoesPlanta().calculos).toBe(0);
    zerarEstatisticasTuboPlanta();
    zerarEstatisticasConexoesPlanta();
    store.undo();
    expect(fechados(ops(store.project))).toHaveLength(QTD + 1);
    expect(estatisticasTuboPlanta().acertos).toBeGreaterThanOrEqual(QTD);
    expect(estatisticasTuboPlanta().calculos).toBeLessThanOrEqual(1);
    expect(estatisticasConexoesPlanta().calculos).toBeLessThanOrEqual(1);
    zerarEstatisticasTuboPlanta();
    zerarEstatisticasConexoesPlanta();
    store.redo();
    expect(fechados(ops(store.project))).toHaveLength(QTD);
    expect(estatisticasTuboPlanta().acertos).toBeGreaterThanOrEqual(QTD);
    expect(estatisticasTuboPlanta().calculos).toBeLessThanOrEqual(1);
    expect(estatisticasConexoesPlanta().calculos).toBeLessThanOrEqual(1);

    // Mover uma conexão: só ela é redesenhada e tem a geometria refeita; as outras 299 vêm do cache.
    zerarEstatisticasTuboPlanta();
    zerarEstatisticasConexoesPlanta();
    const tMove0 = performance.now();
    store.exec({ type: 'transform', ids: ['c0'], transform: { kind: 'translate', d: { x: 0.5, y: 0.25 } } });
    expect(fechados(ops(store.project))).toHaveLength(QTD);
    const msMove = performance.now() - tMove0;
    expect(estatisticasTuboPlanta()).toEqual({ calculos: 1, acertos: QTD - 1 });
    expect(estatisticasConexoesPlanta().calculos).toBe(1);
    for (let i = 1; i < QTD; i++) {
      expect(store.project.elements[`c${i}`]).toBe(refs.get(`c${i}`));
      expect(geometriaConexaoPlanta(store.project, store.project.elements[`c${i}`] as Component)).toBe(geos.get(`c${i}`));
    }
    expect(estatisticasConexoesPlanta().calculos).toBe(1);
    expect(msMove).toBeLessThan(3000);

    console.log(
      `[fluidez] conexões 031 (300): frio ${msFrio.toFixed(1)} ms; 10 quadros em cache ${msQuente.toFixed(1)} ms; ` +
      `zoom/folha ${msZoom.toFixed(1)} ms; mover ${msMove.toFixed(1)} ms; inserir ${msInsert.toFixed(1)} ms`,
    );
  }, 60_000);
});
