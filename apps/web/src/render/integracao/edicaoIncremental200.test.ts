/**
 * Teste obrigatório do Bloco 3: executa 200 edições consecutivas mistas (mover/girar/espelhar
 * componente, editar espessura/posição de parede, editar material, desfazer/refazer) passando
 * pelo pipeline incremental (`tentarAtualizarCenaIncremental` + `diffCenaV2` + `materiaisMudaramSomente`)
 * e verifica que o resultado final é IDÊNTICO a uma montagem limpa do zero.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { migrateProject, type Component, type Project, type Wall } from '@hestia/model';
import type { SceneSnapshot } from '@hestia/plugin-api';
import { cameraInicial } from '../camera/orbit.ts';
import { definirInstanciasComponentes } from './componentesLocais.ts';
import { definirEdicaoIncremental, tentarAtualizarCenaIncremental } from './edicaoIncremental.ts';
import { limparCacheCenaHost, montarCenaDoProjeto } from './cenaHost.ts';
import { diffCenaV2 } from '../session/envioCenaBinario.ts';

const RAIZ = resolve(__dirname, '../../../../..');
const CAM = cameraInicial(null);

function assinaturaEntidade(e: SceneSnapshot['entities'][number]): string {
  const m = e.mesh;
  return JSON.stringify({
    id: e.id,
    kind: e.kind,
    visible: e.visible,
    xf: e.transform.map((v) => Math.round(v * 1e6) / 1e6),
    hash: m?.hash ?? null,
    vc: m?.vertexCount ?? 0,
    ic: m?.indexCount ?? 0,
    groups: m?.groups ?? [],
  });
}

describe('edicaoIncremental — 200 edições + undo/redo iguais ao zero (Bloco 3)', () => {
  it('aplica 200 edições mistas e undo/redo sem divergir da montagem do zero', () => {
    definirInstanciasComponentes(true);
    definirEdicaoIncremental(true);
    limparCacheCenaHost();

    const base = migrateProject(
      JSON.parse(readFileSync(resolve(RAIZ, 'modelos/casa-vitrine.hestia.json'), 'utf8')) as never,
    );
    const comps = Object.values(base.elements).filter((e): e is Component => e.kind === 'component').slice(0, 12);
    const walls = Object.values(base.elements).filter((e): e is Wall => e.kind === 'wall').slice(0, 3);
    const matIds = Object.keys(base.materials).slice(0, 3);

    const historico: Project[] = [base];
    let pAtual = base;
    let cenaAtual = montarCenaDoProjeto(pAtual, { camera: CAM, revision: 1, projectId: 't200' });
    let incHits = 0;
    let rev = 1;

    const aplicar = (proximo: Project): void => {
      rev += 1;
      const inc = tentarAtualizarCenaIncremental(pAtual, cenaAtual, proximo, rev, CAM);
      if (inc) {
        incHits += 1;
        const delta = diffCenaV2(cenaAtual, inc);
        expect(delta.upserts.length).toBeGreaterThan(0);
        expect(delta.removes).toHaveLength(0);
        cenaAtual = inc;
      } else {
        cenaAtual = montarCenaDoProjeto(proximo, { camera: CAM, revision: rev, projectId: 't200' });
      }
      pAtual = proximo;
    };

    // 200 edições mistas (maioria mover/girar/espelhar componente + ocasionais paredes e materiais).
    for (let i = 0; i < 200; i++) {
      let proximo: Project;
      if (i % 25 === 24) {
        const w = pAtual.elements[walls[i % walls.length]!.id] as Wall;
        proximo = {
          ...pAtual,
          elements: {
            ...pAtual.elements,
            [w.id]: { ...w, b: { x: w.b.x + (i % 2 === 0 ? 0.1 : -0.1), y: w.b.y } },
          },
        };
      } else if (i % 33 === 32) {
        const mid = matIds[i % matIds.length]!;
        const mat = pAtual.materials[mid]!;
        proximo = {
          ...pAtual,
          materials: {
            ...pAtual.materials,
            [mid]: { ...mat, color: i % 2 === 0 ? '#aabbcc' : '#ccbbaa' },
          },
        };
      } else {
        const c = pAtual.elements[comps[i % comps.length]!.id] as Component;
        proximo = {
          ...pAtual,
          elements: {
            ...pAtual.elements,
            [c.id]: {
              ...c,
              x: c.x + (i % 3 === 0 ? 0.25 : -0.12),
              y: c.y + (i % 5 === 0 ? 0.15 : 0),
              rotation: c.rotation + 0.1,
              mirrored: i % 17 === 0 ? !c.mirrored : c.mirrored,
            },
          },
        };
      }
      aplicar(proximo);
      historico.push(proximo);
    }

    // Atalho incremental realmente rodou na maioria das edições.
    expect(incHits).toBeGreaterThan(150);

    // Verifica paridade após as 200 edições.
    limparCacheCenaHost();
    const doZero200 = montarCenaDoProjeto(pAtual, { camera: CAM, revision: rev, projectId: 't200' });
    expect(cenaAtual.entities.map(assinaturaEntidade)).toEqual(doZero200.entities.map(assinaturaEntidade));
    expect(cenaAtual.materials.map((m) => m.id)).toEqual(doZero200.materials.map((m) => m.id));

    // Undo (volta 20 passos) e Redo (avança 10 passos) também batem com montagem do zero.
    for (let u = historico.length - 2; u >= historico.length - 21; u--) aplicar(historico[u]!);
    for (let r = historico.length - 20; r <= historico.length - 11; r++) aplicar(historico[r]!);
    limparCacheCenaHost();
    const doZeroUndo = montarCenaDoProjeto(pAtual, { camera: CAM, revision: rev, projectId: 't200' });
    expect(cenaAtual.entities.map(assinaturaEntidade)).toEqual(doZeroUndo.entities.map(assinaturaEntidade));
  }, 180_000);

  it('mantém incremental após sincronização de material e na remoção de componente', () => {
    definirInstanciasComponentes(true);
    definirEdicaoIncremental(true);
    limparCacheCenaHost();

    const base = migrateProject(
      JSON.parse(readFileSync(resolve(RAIZ, 'modelos/casa-vitrine.hestia.json'), 'utf8')) as never,
    );
    const comps = Object.values(base.elements).filter((e): e is Component => e.kind === 'component');
    const cMove = comps[0]!;
    const cDel = comps[1]!;
    const mid = Object.keys(base.materials)[0]!;
    const cenaBase = montarCenaDoProjeto(base, { camera: CAM, revision: 1, projectId: 't-inc-del' });

    // 1) Simula edição rápida de material (mantendo `materials` alinhado no snapshot de referência).
    const pMat: Project = {
      ...base,
      materials: { ...base.materials, [mid]: { ...base.materials[mid]!, color: '#5588aa' } },
    };
    const pRefMat: Project = { ...base, materials: pMat.materials };
    const pMove: Project = {
      ...pMat,
      elements: { ...pMat.elements, [cMove.id]: { ...cMove, x: cMove.x + 0.25 } },
    };
    const incMove = tentarAtualizarCenaIncremental(pRefMat, cenaBase, pMove, 2, CAM);
    expect(incMove).not.toBeNull();
    const dMove = diffCenaV2(cenaBase, incMove!);
    expect(dMove.upserts.map((u) => u.id)).toEqual([cMove.id]);
    expect(dMove.removes).toHaveLength(0);

    // 2) Remoção de componente não-placa fica incremental e bate com montagem limpa.
    const rest = { ...pMove.elements };
    delete rest[cDel.id];
    const pDel: Project = { ...pMove, elements: rest };
    const incDel = tentarAtualizarCenaIncremental(pMove, incMove!, pDel, 3, CAM);
    expect(incDel).not.toBeNull();
    const dDel = diffCenaV2(incMove!, incDel!);
    expect(dDel.removes).toEqual([cDel.id]);

    limparCacheCenaHost();
    const doZeroDel = montarCenaDoProjeto(pDel, { camera: CAM, revision: 3, projectId: 't-inc-del' });
    expect(incDel!.entities.map(assinaturaEntidade)).toEqual(doZeroDel.entities.map(assinaturaEntidade));
  }, 180_000);
});
