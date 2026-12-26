/**
 * Estudos de volume da rodada 2 (massas simples: paredes, lajes, deck e água), para escolher o partido antes de remodelar.
 *   npx vite-node tools/vitrine/estudos-volume.mts -- <pasta-saida>
 * A: barra superior de madeira deslocada 4 m para o norte, em balanço sobre o terraço gourmet e o deck.
 * B: barra superior "flutuante", maior que a base nos dois sentidos (balanço de 2 m na frente e 2 m no fundo).
 * C: planta em L: base a oeste e ala do estar a leste, abraçando a piscina; barra superior perpendicular sobre a ala oeste.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ProjectStore, createEmptyProject, makeSlab, makeWall, serializeProject, type Command, type Layer, type SlabType, type WallType } from '@hestia/model';

const pasta = process.argv.slice(2).filter((a) => a !== '--')[0]!;
mkdirSync(pasta, { recursive: true });
type V = { x: number; y: number };
const rect = (x0: number, y0: number, x1: number, y1: number): V[] => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
const c = (fn: Layer['function'], m: string, t: number): Layer => ({ function: fn, materialId: m, thickness: t, wraps: false });
const tipoW = (id: string, m: string): WallType => ({ id, name: id, code: id, description: '', layers: [c('finish1', m, 0.03), c('structure', 'mat_bloco14', 0.14), c('finish2', 'mat_branco_gelo', 0.03)], wrapInserts: 'none', wrapEnds: 'none', strips: [], cost: 0, thermalU: null, acousticRw: null, fireRating: null, manufacturer: '' });
const tipoL = (id: string, m: string, t: number): SlabType => ({ id, name: id, code: id, description: '', cost: 0, layers: [c('finish1', m, 0.02), c('structure', m, t - 0.02)] });

function estudo(nome: string, f: (box: (lv: string, r: V[], tipo: string, h?: number) => void, laje: (lv: string, r: V[], tipo: string, off?: number, holes?: V[][]) => void) => void): void {
  const s = new ProjectStore(createEmptyProject(`Estudo de volume ${nome}`, 'pt'));
  const ex = (cmd: Command) => s.exec(cmd);
  ex({ type: 'upsertLevel', level: { id: 'lv_1', name: 'Pavimento superior', elevation: 3.1, viewRange: { top: 2.3, cut: 1.2, bottom: 0, depth: 0, direction: 'down' } } });
  ex({ type: 'upsertLevel', level: { id: 'lv_2', name: 'Cobertura', elevation: 6.2, viewRange: { top: 2.3, cut: 1.2, bottom: 0, depth: 0, direction: 'down' } } });
  for (const [id, m] of [['w_pedra', 'mat_pedra_fachada'], ['w_madeira', 'mat_madeira_fachada'], ['w_branco', 'mat_branco_gelo'], ['w_vidro', 'mat_vidro']]) ex({ type: 'upsertWallType', wallType: tipoW(id!, m!) });
  for (const [id, m, t] of [['l_branca', 'mat_branco_gelo', 0.35], ['l_deck', 'mat_cumaru', 0.05], ['l_agua', 'mat_agua', 0.02], ['l_pedra', 'mat_pedra', 0.05], ['l_grama', 'mat_areia_solo', 0.05]] as Array<[string, string, number]>) ex({ type: 'upsertSlabType', slabType: tipoL(id, m, t) });
  ex({ type: 'setView3D', patch: { showLevels: false } } as Command);
  let n = 0;
  const box = (lv: string, r: V[], tipo: string, h = 3.1): void => {
    for (let i = 0; i < r.length; i++) {
      const a = r[i]!, b = r[(i + 1) % r.length]!;
      ex({ type: 'addWall', wall: makeWall({ id: `w${++n}`, typeId: tipo, levelId: lv, a: b, b: a, topLevelId: null, height: h }) });
    }
  };
  const laje = (lv: string, r: V[], tipo: string, off = 0, holes: V[][] = []): void => { ex({ type: 'addSlab', slab: makeSlab({ id: `s${++n}`, typeId: tipo, levelId: lv, boundary: r, holes, heightOffset: off }) }); };
  laje('lv_0', rect(-2, -2, 22, 42), 'l_grama', -0.3);
  f(box, laje);
  writeFileSync(path.join(pasta, `estudo-${nome}.hestia.json`), serializeProject(s.project, 0));
  console.log(nome, Object.keys(s.project.elements).length);
}

// A — barra deslocada para o norte, balanço de 4 m sobre o terraço; pedra na base, madeira no volume, laje branca espessa
estudo('A', (box, laje) => {
  box('lv_0', rect(1.5, 6, 10.7, 22), 'w_pedra');
  box('lv_0', rect(10.7, 6, 18.5, 15.6), 'w_pedra');
  box('lv_0', rect(10.7, 15.6, 18.5, 22), 'w_vidro', 6.0);
  laje('lv_1', rect(1.4, 6.3, 10.8, 26.1), 'l_branca');
  laje('lv_1', rect(10.8, 5.9, 18.6, 15.6), 'l_branca');
  box('lv_1', rect(1.5, 6.4, 10.7, 26.0), 'w_madeira', 2.75);
  box('lv_1', rect(10.7, 6.0, 18.5, 15.6), 'w_madeira', 2.75);
  laje('lv_2', rect(0.6, 5.0, 19.4, 27.2), 'l_branca');
  laje('lv_0', rect(1.4, 22.1, 18.6, 33.0), 'l_deck');
  laje('lv_0', rect(7.0, 28.5, 17.0, 32.3), 'l_agua', -0.04);
});
// B — barra flutuante maior que a base (2 m na frente e 2 m no fundo)
estudo('B', (box, laje) => {
  box('lv_0', rect(3.0, 8.0, 17.0, 20.0), 'w_pedra');
  laje('lv_1', rect(1.4, 6.0, 18.6, 22.1), 'l_branca');
  box('lv_1', rect(1.5, 6.1, 18.5, 22.0), 'w_madeira', 2.75);
  laje('lv_2', rect(0.8, 5.4, 19.2, 22.7), 'l_branca');
  laje('lv_0', rect(1.4, 20.1, 18.6, 31.4), 'l_deck');
  laje('lv_0', rect(7.0, 26.5, 17.0, 30.3), 'l_agua', -0.04);
});
// C — L abraçando a piscina: ala oeste de 2 pavimentos (barra N-S) e ala leste térrea do estar, piscina no pátio
estudo('C', (box, laje) => {
  box('lv_0', rect(1.5, 6, 9.5, 28), 'w_pedra');
  box('lv_0', rect(9.5, 6, 18.5, 14), 'w_vidro', 4.5);
  laje('lv_1', rect(1.4, 5.0, 9.6, 30.0), 'l_branca');
  box('lv_1', rect(1.5, 5.1, 9.5, 29.9), 'w_madeira', 2.75);
  laje('lv_2', rect(0.8, 4.4, 10.2, 30.6), 'l_branca');
  laje('lv_0', rect(9.0, 4.4, 19.2, 14.8), 'l_branca', 4.5);
  laje('lv_0', rect(9.6, 14.1, 18.6, 33.0), 'l_deck');
  laje('lv_0', rect(11.5, 17.0, 16.5, 30.0), 'l_agua', -0.04);
});
