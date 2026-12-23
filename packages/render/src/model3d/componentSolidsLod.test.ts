import { afterEach, describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  familiaDaBiblioteca,
  FAMILIA_ARMARIO,
  levelElevation,
  type Component,
  type Project,
} from '@hestia/model';
import {
  buildComponentSolids,
  definirTetoCacheComponentes,
  limparCacheComponentes,
  planejarLodDoNivel,
  TETO_CACHE_COMPONENTES_BYTES,
} from './componentSolids.ts';
import { assinaturaLod, familiaElegivelLod, pixelsDoTamanho, usarLodSimples } from './lodComponentes3d.ts';

function projetoLampadas(ids: readonly string[], mesmoLugar = true): Project {
  const base = createEmptyProject('lod-componentes');
  const levelId = base.levels[0]!.id;
  const elements: Record<string, Component> = {};
  ids.forEach((id, i) => {
    elements[id] = {
      id,
      kind: 'component',
      familyId: 'fam_lampada',
      typeId: 'a60_led',
      levelId,
      order: i + 1,
      x: mesmoLugar ? 0 : i * 0.5,
      y: 0,
      z: 0,
      rotation: 0,
      mirrored: false,
      mark: id,
    };
  });
  return {
    ...base,
    componentFamilies: { fam_lampada: structuredClone(familiaDaBiblioteca('fam_lampada')!) },
    elements,
  };
}

function caixaDosLotes(lotes: ReturnType<typeof buildComponentSolids>): { min: [number, number, number]; max: [number, number, number] } {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const lote of lotes) {
    for (let i = 0; i < lote.positions.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        const v = lote.positions[i + k]!;
        if (v < min[k]!) min[k] = v;
        if (v > max[k]!) max[k] = v;
      }
    }
  }
  return { min, max };
}

describe('regras puras de LOD dos componentes', () => {
  it('usarLodSimples respeita triângulos, repetição, pixels, seleção, detalhe forçado e elegibilidade', () => {
    expect(usarLodSimples({ triangulos: 400, instanciasVisiveis: 100, pixels: 10 })).toBe(false);
    expect(usarLodSimples({ triangulos: 401, instanciasVisiveis: 17, pixels: 50 })).toBe(true);
    expect(usarLodSimples({ triangulos: 401, instanciasVisiveis: 16, pixels: 50 })).toBe(false);
    expect(usarLodSimples({ triangulos: 401, instanciasVisiveis: 1, pixels: 24 })).toBe(true);
    expect(usarLodSimples({ triangulos: 401, instanciasVisiveis: 1, pixels: 25 })).toBe(false);
    expect(usarLodSimples({ triangulos: 401, instanciasVisiveis: 100, pixels: 96 })).toBe(false);
    expect(usarLodSimples({ triangulos: 401, instanciasVisiveis: 100, pixels: 50, selecionada: true })).toBe(false);
    expect(usarLodSimples({ triangulos: 401, instanciasVisiveis: 100, pixels: 50, forcarDetalhe: true })).toBe(false);
    expect(usarLodSimples({ triangulos: 401, instanciasVisiveis: 100, pixels: 50, elegivel: false })).toBe(false);
  });

  it('família MEP (elétrica, louças/hidrossanitário, preventivo e quadro) é elegível; arquitetura/marcenaria comum não', () => {
    const lampada = familiaDaBiblioteca('fam_lampada')!;
    const vaso = familiaDaBiblioteca('fam_vaso_sanitario');
    expect(familiaElegivelLod(lampada, 'fam_lampada')).toBe(true);
    expect(familiaElegivelLod(vaso ?? { categoria: 'loucas', disciplina: 'hidrossanitario' }, 'fam_vaso_sanitario')).toBe(true);
    expect(familiaElegivelLod(undefined, 'fam_inc_detector')).toBe(true);
    expect(familiaElegivelLod(undefined, 'fam_quadro_distribuicao')).toBe(true);
    expect(familiaElegivelLod(FAMILIA_ARMARIO, FAMILIA_ARMARIO.id)).toBe(false);
    expect(familiaElegivelLod(undefined, FAMILIA_ARMARIO.id)).toBe(false);
  });

  it('projeção em pixels usa o campo de visão vertical e a altura da tela', () => {
    expect(pixelsDoTamanho(1, 1, 90, 100)).toBeCloseTo(50, 10);
    expect(pixelsDoTamanho(2, 4, 90, 200)).toBeCloseTo(50, 10);
    expect(pixelsDoTamanho(0, 1, 90, 100)).toBe(0);
    expect(pixelsDoTamanho(1, 0, 90, 100)).toBe(0);
    expect(pixelsDoTamanho(1, 1, 90, 0)).toBe(0);
  });

  it('assinatura do conjunto simples é determinística e independe da ordem', () => {
    expect(assinaturaLod(new Set())).toBe('0');
    expect(assinaturaLod(new Set(['b', 'a']))).toBe(assinaturaLod(new Set(['a', 'b'])));
    expect(assinaturaLod(new Set(['a']))).not.toBe(assinaturaLod(new Set(['b'])));
  });
});

describe('LOD por instância dos componentes', () => {
  afterEach(() => {
    definirTetoCacheComponentes(TETO_CACHE_COMPONENTES_BYTES);
    limparCacheComponentes();
  });

  it('planeja o LOD por repetição e pixels, preservando selecionados e peças em zoom', () => {
    const p17 = projetoLampadas(Array.from({ length: 17 }, (_, i) => `c${i}`));
    const lv = p17.levels[0]!.id;
    const camera = { x: 0, y: 0, z: levelElevation(p17, lv) + 3, fovGraus: 38, alturaTelaPx: 800 };
    const plano = planejarLodDoNivel(p17, lv, { camera });
    expect(plano.simples.size).toBe(17);
    expect(plano.assinatura).not.toBe('0');

    const p1 = projetoLampadas(['c0']);
    const plano1 = planejarLodDoNivel(p1, p1.levels[0]!.id, {
      camera: { x: 0, y: 0, z: levelElevation(p1, p1.levels[0]!.id) + 3, fovGraus: 38, alturaTelaPx: 800 },
    });
    expect(plano1.simples.size).toBe(0);

    const planoSelecionado = planejarLodDoNivel(p17, lv, { camera, selecionados: new Set(['c0']) });
    expect(planoSelecionado.simples.has('c0')).toBe(false);
    expect(planoSelecionado.simples.size).toBe(16);

    const planoZoom = planejarLodDoNivel(p17, lv, {
      camera: { x: 0, y: 0, z: levelElevation(p17, lv) + 0.4, fovGraus: 38, alturaTelaPx: 800 },
    });
    expect(planoZoom.simples.size).toBe(0);
  });

  it('com lodSimples troca a malha densa pela caixa/cilindro da mesma caixa: 12 triângulos e uma cor principal', () => {
    const p = projetoLampadas(['c0']);
    const lv = p.levels[0]!.id;
    const detalhado = buildComponentSolids(p, lv);
    const triDetalhado = detalhado.reduce((s, b) => s + b.indices.length / 3, 0);
    expect(triDetalhado).toBeGreaterThan(400);

    const lod = buildComponentSolids(p, lv, { lodSimples: new Set(['c0']) });
    expect(lod).toHaveLength(1);
    expect(lod.reduce((s, b) => s + b.indices.length / 3, 0)).toBe(12);
    const caixaDetalhada = caixaDosLotes(detalhado);
    const caixaLod = caixaDosLotes(lod);
    for (let k = 0; k < 3; k++) {
      expect(caixaLod.min[k]).toBeCloseTo(caixaDetalhada.min[k]!, 6);
      expect(caixaLod.max[k]).toBeCloseTo(caixaDetalhada.max[k]!, 6);
    }
  });
});
