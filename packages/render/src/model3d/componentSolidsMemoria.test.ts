import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, type Component, type Project } from '@hestia/model';

const espiao = vi.hoisted(() => ({ malhas: 0, apenasLocal: 0, malhaPecas: 0 }));
vi.mock('@hestia/engine', async (orig) => {
  const m = await orig<typeof import('@hestia/engine')>();
  return {
    ...m,
    malhaDasPecas: (...a: Parameters<typeof m.malhaDasPecas>) => {
      espiao.malhaPecas++;
      return m.malhaDasPecas(...a);
    },
    malhaDoComponente: (...a: Parameters<typeof m.malhaDoComponente>) => {
      espiao.malhas++;
      if (a[3] === true) espiao.apenasLocal++;
      return m.malhaDoComponente(...a);
    },
  };
});

import {
  buildComponentSolids,
  CUSTO_REGISTRO_COMPONENTE_BYTES,
  definirTetoCacheComponentes,
  estatisticasCacheComponentes,
  limparCacheComponentes,
  TETO_CACHE_COMPONENTES_BYTES,
} from './componentSolids.ts';

const FAMILIA = 'fam_lampada';

function projeto(ids: readonly string[]): Project {
  const base = createEmptyProject('memoria-componentes');
  const elements: Record<string, Component> = {};
  ids.forEach((id, i) => {
    elements[id] = {
      id, kind: 'component', familyId: FAMILIA, typeId: 'a60_led', levelId: 'lv_0', order: i + 1,
      x: i * 0.5, y: 0, z: 0, rotation: 0, mirrored: false, mark: id,
    };
  });
  return {
    ...base,
    componentFamilies: { [FAMILIA]: structuredClone(familiaDaBiblioteca(FAMILIA)!) },
    elements,
  };
}

describe('componentes 3D em memória: geometria base compartilhada, buffers compactos e cache LRU', () => {
  afterEach(() => {
    definirTetoCacheComponentes(TETO_CACHE_COMPONENTES_BYTES);
    limparCacheComponentes();
  });

  it('300 lâmpadas iguais compartilham malha base e layout, com buffers Float32Array/Uint32Array', () => {
    limparCacheComponentes();
    espiao.malhas = 0;
    const p = projeto(Array.from({ length: 300 }, (_, i) => `c${i}`));
    const t0 = performance.now();
    const lotes = buildComponentSolids(p, 'lv_0');
    const ms = performance.now() - t0;
    expect(espiao.malhas).toBe(300);
    expect(lotes.length).toBeGreaterThan(0);
    for (const lote of lotes) {
      expect(lote.positions).toBeInstanceOf(Float32Array);
      expect(lote.normals).toBeInstanceOf(Float32Array);
      expect(lote.indices).toBeInstanceOf(Uint32Array);
      expect(lote.positions.BYTES_PER_ELEMENT).toBe(4);
      expect(lote.indices.BYTES_PER_ELEMENT).toBe(4);
    }
    const stats = estatisticasCacheComponentes();
    expect(stats.bases).toBe(1);
    expect(stats.layouts).toBe(1);
    expect(stats.registros).toBe(300);
    // A malha base fica uma vez; nenhuma cópia por instância no cache (referência literal folgada).
    expect(stats.bytes).toBeLessThan(500_000);
    expect(ms).toBeLessThan(5000);

    espiao.malhas = 0;
    const movido: Project = { ...p, elements: { ...p.elements, c0: { ...(p.elements.c0 as Component), x: 99 } } };
    buildComponentSolids(movido, 'lv_0');
    expect(espiao.malhas).toBe(1);
  }, 30_000);

  it('descarta o registro menos usado quando o cache passa do teto em bytes', () => {
    limparCacheComponentes();
    definirTetoCacheComponentes(TETO_CACHE_COMPONENTES_BYTES);
    espiao.malhas = 0;
    const pA = projeto(['cA']);
    const pB = projeto(['cB']);
    buildComponentSolids(pA, 'lv_0');
    buildComponentSolids(pB, 'lv_0');
    const antes = estatisticasCacheComponentes();
    expect(antes.registros).toBe(2);
    expect(antes.bases).toBe(1);
    // Cabe a base e exatamente um registro: o mais antigo (cA) sai.
    definirTetoCacheComponentes(antes.bytesBases + CUSTO_REGISTRO_COMPONENTE_BYTES);
    const depois = estatisticasCacheComponentes();
    expect(depois.registros).toBe(1);
    expect(depois.bytes).toBeLessThanOrEqual(depois.tetoBytes);

    espiao.malhas = 0;
    buildComponentSolids(pB, 'lv_0');
    expect(espiao.malhas).toBe(0);
    espiao.malhas = 0;
    buildComponentSolids(pA, 'lv_0');
    expect(espiao.malhas).toBe(1);
  }, 30_000);

  it('pede somente a malha local ao @hestia/engine sem recalcular malhaDasPecas em duplicidade', () => {
    limparCacheComponentes();
    espiao.malhas = 0;
    espiao.apenasLocal = 0;
    espiao.malhaPecas = 0;
    const p = projeto(['c0', 'c1', 'c2']);
    const lotes = buildComponentSolids(p, 'lv_0');
    expect(lotes.length).toBeGreaterThan(0);
    expect(espiao.malhas).toBe(3);
    expect(espiao.apenasLocal).toBe(3);
    // Com o reaproveitamento da malha local vinda de malhaDoComponente(..., true), criarBase não chama malhaDasPecas de novo.
    expect(espiao.malhaPecas).toBe(0);
  }, 30_000);
});
