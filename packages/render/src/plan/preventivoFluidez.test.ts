import { describe, expect, it, vi } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  familiaDaBiblioteca,
  type Component,
  type Familia,
  type Project,
} from '@hestia/model';

const espiao = vi.hoisted(() => ({ caixas: 0, malhas: 0 }));
vi.mock('@hestia/engine', async (orig) => {
  const m = await orig<typeof import('@hestia/engine')>();
  return {
    ...m,
    caixaDoComponente: (...a: Parameters<typeof m.caixaDoComponente>) => {
      espiao.caixas++;
      return m.caixaDoComponente(...a);
    },
    malhaDoComponente: (...a: Parameters<typeof m.malhaDoComponente>) => {
      espiao.malhas++;
      return m.malhaDoComponente(...a);
    },
  };
});

import { buildComponentSolids } from '../model3d/componentSolids.ts';
import { componentsPlanOps } from './planComponents.ts';
import { LIGHT } from './types.ts';

const NOVOS = [
  ['fam_inc_abrigo_gas', 'gas2'],
  ['fam_inc_ventilacao_permanente', 'par'],
  ['fam_inc_suporte_extintor', 'parede'],
] as const;

function cenario(n: number): ProjectStore {
  const s = new ProjectStore(createEmptyProject('preventivo-fluidez'));
  const familias: Record<string, Familia> = {};
  for (const [id] of NOVOS) {
    const f = familiaDaBiblioteca(id);
    if (!f) throw new Error(`família ausente: ${id}`);
    familias[id] = structuredClone(f);
  }
  for (const f of Object.values(familias)) s.exec({ type: 'upsertFamily', family: f });
  for (let i = 0; i < n; i++) {
    const [familiaId, tipoId] = NOVOS[i % NOVOS.length]!;
    s.exec({
      type: 'addComponent',
      component: {
        id: `c${i}`, kind: 'component', familyId: familiaId, typeId: tipoId, levelId: 'lv_0',
        x: (i % 20) * 2 + 1, y: Math.floor(i / 20) * 2 + 1, z: 0, rotation: 0, mirrored: false, mark: `c${i}`,
      },
    });
  }
  return s;
}

const comp = (p: Project, id: string): Component => p.elements[id] as Component;
const desenhar = (p: Project) => componentsPlanOps(p, 'lv_0', LIGHT, undefined, false, 'medium', false, { escala: 100 });

describe('fluidez dos elementos novos do preventivo na planta e no 3D', () => {
  it('300 componentes: redesenhar, mover ou inserir um não recalcula a caixa nem a malha dos outros', () => {
    const s = cenario(300);
    const p0 = s.project;

    // Aquecimento: primeira planta e primeiro 3D montam os 300; depois disso só o que mudou é refeito.
    const primeiraPlanta = desenhar(p0);
    expect(primeiraPlanta.labels.length).toBeGreaterThan(300);
    expect(espiao.caixas).toBe(300);
    espiao.caixas = 0;
    desenhar(p0);
    expect(espiao.caixas).toBe(0);

    buildComponentSolids(p0, 'lv_0');
    expect(espiao.malhas).toBe(300);
    espiao.malhas = 0;
    buildComponentSolids(p0, 'lv_0');
    expect(espiao.malhas).toBe(0);

    // Mover c0: só ele recalcula caixa na planta e malha no 3D.
    espiao.caixas = 0;
    s.exec({ type: 'updateComponent', id: 'c0', patch: { x: 1.4, y: 1.3 } });
    const tMove = performance.now();
    desenhar(s.project);
    expect(espiao.caixas).toBe(1);
    espiao.malhas = 0;
    buildComponentSolids(s.project, 'lv_0');
    expect(espiao.malhas).toBe(1);
    const msMove = performance.now() - tMove;
    expect(msMove).toBeLessThan(3000);

    // Inserir um componente: só ele é preparado; os 300 anteriores continuam em cache.
    espiao.caixas = 0;
    s.exec({
      type: 'addComponent',
      component: {
        id: 'cNovo', kind: 'component', familyId: 'fam_inc_abrigo_gas', typeId: 'gas2', levelId: 'lv_0',
        x: 50, y: 50, z: 0, rotation: 0, mirrored: false, mark: 'cNovo',
      },
    });
    const tInsert = performance.now();
    const depois = desenhar(s.project);
    expect(espiao.caixas).toBe(1);
    expect(depois.labels.length).toBeGreaterThanOrEqual(primeiraPlanta.labels.length + 1);
    espiao.malhas = 0;
    buildComponentSolids(s.project, 'lv_0');
    expect(espiao.malhas).toBe(1);
    const msInsert = performance.now() - tInsert;
    expect(msInsert).toBeLessThan(3000);

    // Pan/zoom (redesenho em outra escala) reaproveita tudo.
    espiao.caixas = 0;
    componentsPlanOps(s.project, 'lv_0', LIGHT, undefined, false, 'medium', false, { escala: 100, zoom: 50 });
    expect(espiao.caixas).toBe(0);
    expect(comp(s.project, 'cNovo')).toMatchObject({ x: 50, y: 50 });
  }, 60_000);
});
