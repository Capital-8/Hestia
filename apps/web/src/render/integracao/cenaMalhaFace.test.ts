/**
 * Malha editável com material por face no caminho da view Render: a cena exportada leva a geometria e o material de cada
 * face (mesma biblioteca de materiais). Com `HESTIA_EXPORTAR_SAIDA_MALHA=<pasta>` grava cena/settings/câmera para o
 * exemplo Rust `cena_quadro` (um quadro de conferência, com GPU); sem a variável só confere a cena.
 */

import { describe, expect, it } from 'vitest';
import {
  FAMILIA_ARMARIO,
  adicionarCorpo,
  applyCommand,
  createEmptyProject,
  criarCorpoPadrao,
  definirMaterialFaces,
  extrudarFaces,
  gravarMalhaEditavel,
  malhaDoCorpoEditavel,
  type Component,
  type Project,
} from '@hestia/model';
import { exportarCenaDoProjeto, gravarExportacao } from './exportarCenaProjeto.ts';

const SAIDA = process.env.HESTIA_EXPORTAR_SAIDA_MALHA?.trim();

function projeto(): Project {
  const familia = structuredClone(FAMILIA_ARMARIO);
  expect(adicionarCorpo(familia, criarCorpoPadrao('malhaEditavel', 'm1', { movel: true }))).toBeNull();
  let m = malhaDoCorpoEditavel(familia.corpos![0]!)!;
  const r = extrudarFaces(m, [1], 300, [400, 400, 400])!;
  m = definirMaterialFaces(r.malha, r.faces, 'comp_calacatta');
  expect(gravarMalhaEditavel(familia, 'm1', m)).toBeNull();
  const p = createEmptyProject('malha-face');
  applyCommand(p, { type: 'upsertFamily', family: familia });
  const c: Component = { id: 'c1', kind: 'component', familyId: familia.id, typeId: familia.tipos[0]!.id, levelId: 'lv_0', order: 1, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'c1' };
  p.elements.c1 = c;
  return p;
}

describe('malha editável com material por face na cena do render', () => {
  it('exporta a geometria e os dois materiais da biblioteca (corpo e face)', async () => {
    const e = exportarCenaDoProjeto(projeto());
    const ids = new Set(e.cena.materials.map((m) => m.id));
    expect(e.resumo.triangulos).toBeGreaterThan(0);
    const usados = new Set<string>();
    for (const ent of e.cena.entities) for (const g of ent.mesh?.groups ?? []) if (g.materialId) usados.add(g.materialId);
    expect(usados.size).toBeGreaterThanOrEqual(2);
    for (const id of usados) expect(ids.has(id)).toBe(true);
    if (SAIDA) await gravarExportacao(SAIDA, e);
  }, 120_000);
});
