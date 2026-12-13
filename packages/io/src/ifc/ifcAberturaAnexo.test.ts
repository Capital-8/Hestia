/**
 * Regressão do "Anexar topo/base" no IFC (exigência do dono): o anexo muda o topo (ou a base) da parede, mas o que vem
 * da porta/janela não pode mudar — IfcOpeningElement, IfcDoor/IfcWindow, a relação de vazio/preenchimento, as peças
 * (batente, folha, vidro, peitoril), os psets e o quantitativo. Compara o projeto com o anexo com o MESMO projeto sem
 * ele (comportamento da base), subgrafo a subgrafo a partir do GlobalId da abertura.
 */
import { describe, expect, it } from 'vitest';
import { createEmptyProject, makeRoof, makeSlab, makeWall, ProjectStore, type Project, type Roof, type Slab, type Wall } from '@hestia/model';
import { ifcGeometryOf } from '../../../../apps/web/src/editor/ifcExport.ts';
import { exportIfc } from './ifcExport.ts';
import { ifcGuid } from './ifcGuid.ts';

const TS = '2026-01-01T00:00:00';
const rect = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

type W = Omit<Wall, 'order'>;
type R = Omit<Roof, 'order'>;
type S = Omit<Slab, 'order'>;

interface Abertura {
  id: string;
  typeId: string;
  kind: 'door' | 'window';
  offset: number;
}

function build(wall: W, roofs: R[] = [], slabs: S[] = [], aberturas: Abertura[] = []): Project {
  const s = new ProjectStore(createEmptyProject());
  for (const r of roofs) s.exec({ type: 'addRoof', roof: r });
  for (const x of slabs) s.exec({ type: 'addSlab', slab: x });
  s.exec({ type: 'addWall', wall });
  for (const a of aberturas) {
    s.exec({
      type: 'addOpening',
      opening: { id: a.id, kind: a.kind, typeId: a.typeId, hostId: 'w1', offset: a.offset, flipHand: false, flipFacing: false, sillOverride: null, mark: '' },
    });
  }
  return s.project;
}

/** Instância `#n = TIPO(...)` de cada linha do STEP. */
function entidades(texto: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of texto.matchAll(/^#(\d+)\s*=\s*(.*)$/gm)) out.set(m[1]!, m[2]!);
  return out;
}

/**
 * Subgrafo da abertura: a linha do GlobalId e tudo o que ela referencia (transitivamente), com as referências `#n`
 * normalizadas. O anexo muda a parede e, com ela, a numeração das entidades; o conteúdo da abertura tem de ser o mesmo.
 */
function subgrafoDaAbertura(texto: string, guid: string): string[] {
  const mapa = entidades(texto);
  const raiz = [...mapa].find(([, corpo]) => corpo.includes(`'${guid}'`))?.[0];
  if (!raiz) throw new Error(`Abertura ${guid} não encontrada no IFC.`);
  const vistos = new Set<string>();
  const pilha = [raiz];
  while (pilha.length) {
    const id = pilha.pop()!;
    if (vistos.has(id)) continue;
    vistos.add(id);
    for (const m of mapa.get(id)!.matchAll(/#(\d+)/g)) pilha.push(m[1]!);
  }
  return [...vistos].map((id) => mapa.get(id)!.replace(/#\d+/g, '#')).sort();
}

/** O IFC das aberturas (subgrafo de cada uma) e a entrada do exportador para elas. */
function ifcDasAberturas(p: Project, aberturas: Abertura[]): { geo: string; subs: string[][] } {
  const geo = ifcGeometryOf(p);
  const texto = exportIfc(p, geo, { timestamp: TS });
  const subs = aberturas.map((a) => subgrafoDaAbertura(texto, ifcGuid(`${a.kind}:${a.id}`)));
  return { geo: JSON.stringify(geo.openings), subs };
}

/** Compara o IFC das aberturas do projeto anexado com o do mesmo projeto sem o anexo. */
function compara(nome: string, base: W, patch: Partial<W>, roofs: R[] = [], slabs: S[] = [], aberturas: Abertura[] = []): void {
  it(`${nome}: o IFC da porta e da janela é igual ao comportamento da base`, () => {
    const sem = ifcDasAberturas(build(base, roofs, slabs, aberturas), aberturas);
    const com = ifcDasAberturas(build({ ...base, ...patch }, roofs, slabs, aberturas), aberturas);
    expect(com.geo).toBe(sem.geo);
    for (let i = 0; i < aberturas.length; i++) expect(com.subs[i]).toEqual(sem.subs[i]);
  });
}

const ABERTURAS: Abertura[] = [
  { id: 'p1', typeId: 'ot_p80', kind: 'door', offset: 1 },
  { id: 'j1', typeId: 'ot_j120', kind: 'window', offset: 4.8 },
  { id: 'pa', typeId: 'ot_parcop_90x210', kind: 'door', offset: 2.2 },
];
const telhado = (shape: 'gable' | 'hip', dir: { x: number; y: number }): R =>
  makeRoof({ id: 'r1', typeId: 'rt_ceramica', levelId: 'lv_0', boundary: rect(-1, -1, 7, 9), shape, slopePercent: 30, dir, heightOffset: 3 });
const reta = (extra: Partial<W> = {}): W => makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, height: 3, ...extra });

describe('IFC das aberturas com o topo anexado ao telhado', () => {
  compara('2 águas com oitão', reta(), { attachTopToRoof: true }, [telhado('gable', { x: 0, y: 1 })], [], ABERTURAS);
  compara('4 águas', reta(), { attachTopToRoof: true }, [telhado('hip', { x: 0, y: 1 })], [], ABERTURAS);
  compara('parede curva sob 2 águas', reta({ b: { x: 6, y: 0 }, sag: 0.8 }), { attachTopToRoof: true }, [telhado('gable', { x: 0, y: 1 })], [], [
    { id: 'p1', typeId: 'ot_p80', kind: 'door', offset: 1.5 },
    { id: 'j1', typeId: 'ot_j120', kind: 'window', offset: 4.5 },
  ]);
});

describe('IFC das aberturas com a base anexada ao piso/laje', () => {
  const laje = makeSlab({ id: 'sl1', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(-1, -1, 7, 1), heightOffset: 0.1 });
  compara('base na laje', reta(), { attachBottomToFloor: true }, [], [laje], [
    { id: 'p1', typeId: 'ot_p80', kind: 'door', offset: 1 },
    { id: 'j1', typeId: 'ot_j120', kind: 'window', offset: 4 },
  ]);
});

describe('IFC das aberturas: o anexo muda a parede, não a abertura', () => {
  it('o muro anexado tem clipping de topo e o pé-direito do vão continua o da base', () => {
    const sem = build(reta(), [telhado('gable', { x: 0, y: 1 })], [], ABERTURAS);
    const com = build(reta({ attachTopToRoof: true }), [telhado('gable', { x: 0, y: 1 })], [], ABERTURAS);
    const a = exportIfc(sem, ifcGeometryOf(sem), { timestamp: TS });
    const b = exportIfc(com, ifcGeometryOf(com), { timestamp: TS });
    expect(a).not.toBe(b);
    // O vão bruto da janela (peitoril 1,10 + 1,20) e o da porta (2,10) não mudam com o anexo.
    const janela = (t: string) => subgrafoDaAbertura(t, ifcGuid('window:j1'));
    expect(janela(b)).toEqual(janela(a));
  });
});
