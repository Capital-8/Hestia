import { describe, expect, it } from 'vitest';
import {
  makeGuardaCorpo,
  makeMass,
  makeTerrain,
  makeTerrainRegion,
  makeTrepadeira,
  tiposGuardaCorpo,
  type Element,
  type Project,
} from '@hestia/model';
import { projetoTodosOsElementos } from '../../../../scripts/ifc-quality/fixture-todos.ts';
import { exportIfc } from './ifcExport.ts';
import { importIfc } from '../ifcImport/index.ts';
import type { IfcGeometry } from './ifcTypes.ts';

/** JSON canônico para comparar valores: ordena chaves e iguala arrays e typed arrays pelo conteúdo. */
function canonico(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonico);
  if (ArrayBuffer.isView(v)) return Array.from(v as unknown as ArrayLike<unknown>).map(canonico);
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v as Record<string, unknown>).sort()) {
      const x = (v as Record<string, unknown>)[k];
      if (x !== undefined) out[k] = canonico(x);
    }
    return out;
  }
  return v;
}

/** Para o genérico a numeração dos vértices pode mudar na solda da malha: compara os triângulos no mundo. */
function canonicoElemento(v: unknown): unknown {
  const c = canonico(v) as Record<string, unknown>;
  if (c?.kind === 'generic' && c.mesh && typeof c.mesh === 'object') {
    const mesh = c.mesh as { positions?: number[]; indices?: number[] };
    const positions = mesh.positions ?? [];
    const indices = mesh.indices ?? [];
    const tris: string[] = [];
    for (let i = 0; i + 2 < indices.length; i += 3) {
      const tri = [indices[i]!, indices[i + 1]!, indices[i + 2]!]
        .map((k) => [positions[k * 3], positions[k * 3 + 1], positions[k * 3 + 2]].join(','))
        .sort();
      tris.push(tri.join('|'));
    }
    c.mesh = { triangles: tris.sort() };
  }
  return c;
}

const TS = '2026-01-01T00:00:00';
const VAZIA: IfcGeometry = { walls: [], openings: [], floors: [], slabs: [], roofs: [], stairs: [] };

/** Um elemento de cada tipo do modelo: os da fixture "todos os elementos" e os seis que ela não monta. */
function amostras(): Map<string, Element> {
  const base = projetoTodosOsElementos();
  const out = new Map<string, Element>();
  for (const e of Object.values(base.elements)) if (!out.has(e.kind)) out.set(e.kind, e);
  const add = (e: unknown): void => {
    const el = e as Element;
    out.set(el.kind, el);
  };
  add({
    ...makeGuardaCorpo({
      id: 'am_railing',
      levelId: 'lv_0',
      typeId: tiposGuardaCorpo('pt')[0]!.id,
      hospedeiro: { tipo: 'manual', uso: 'varanda', caminho: [{ x: 0, y: 0, dz: 0 }, { x: 3, y: 0, dz: 0 }], fechado: false, ladoDeslocamento: 'esquerdo' },
      mark: 'G-1',
    }),
    order: 90,
  });
  add({
    ...makeMass({
      id: 'am_mass',
      levelId: 'lv_0',
      secoes: [
        { z: 0, perfil: { forma: 'poligono', lados: 4, raio: 1 }, rotacao: 0, escala: 1, dx: 0, dy: 0 },
        { z: 3, perfil: { forma: 'poligono', lados: 4, raio: 1 }, rotacao: 0, escala: 1, dx: 0, dy: 0 },
      ],
    }),
    order: 91,
  });
  add({ ...makeTerrain({ id: 'am_terreno', levelId: 'lv_0', pontos: [0, 0, 0, 4, 0, 0, 4, 4, 0.5] }), order: 92 });
  add({
    ...makeTerrainRegion({
      id: 'am_regiao',
      levelId: 'lv_0',
      terrenoId: 'am_terreno',
      contorno: [{ x: 1, y: 1 }, { x: 3, y: 1 }, { x: 3, y: 3 }, { x: 1, y: 3 }],
    }),
    order: 93,
  });
  add({ id: 'am_cad', kind: 'cad', levelId: 'lv_0', name: 'Desenho', source: 'dxf', unit: 'm', layers: [], paths: [], texts: [], order: 94 });
  add({
    ...makeTrepadeira({ id: 'am_trep', levelId: 'lv_0', hostId: 'parede_x', especieId: 'ipe_amarelo' }),
    order: 95,
  });
  return out;
}

const AMOSTRAS = amostras();
const BASE = projetoTodosOsElementos();

function projetoDe(el: Element): Project {
  return { ...BASE, elements: { [el.id]: structuredClone(el) } };
}

describe('ida e volta de cada tipo de elemento pelo registro nativo', () => {
  it('a lista cobre os 28 tipos do modelo', () => {
    expect([...AMOSTRAS.keys()].sort()).toHaveLength(28);
  });

  it.each([...AMOSTRAS.entries()])('%s volta igual', (_kind, el) => {
    const p = projetoDe(el);
    const texto = exportIfc(p, VAZIA, { timestamp: TS });
    const { project } = importIfc(texto);
    const voltou = project.elements[el.id];
    expect(voltou, `elemento ${el.id} (${el.kind}) voltou`).toBeDefined();
    expect(voltou!.kind).toBe(el.kind);
    expect(canonicoElemento(voltou)).toEqual(canonicoElemento(el));
  });
});
