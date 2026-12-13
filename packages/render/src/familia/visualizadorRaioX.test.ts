import type { PecaResolvida } from '@hestia/engine';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { aplicarSelecaoNasVisuais, assinaturaGeometriaPeca, assinaturaGeometriaPecas, opacidadeDaPeca, visivelComIsolamento, type PecaNaCena } from './visualizadorPecas.ts';

const peca = (extra: Partial<PecaResolvida> = {}): PecaResolvida => ({
  id: 'porta',
  nome: 'Porta',
  indice: 1,
  papel: 'porta',
  eixo: 'y',
  vazio: false,
  origem: [0, 0, 0],
  tamanho: [0.5, 0.7],
  espessura: 0.018,
  extensao: [0.5, 0.018, 0.7],
  contorno: null,
  material: 'mat_porta',
  fita: null,
  veio: null,
  grupo: null,
  chapa: null,
  usinagens: [],
  deAninhado: null,
  ...extra,
} as unknown as PecaResolvida);

describe('raio-X e isolar', () => {
  it('as frentes ficam translúcidas no raio-X; as outras peças não', () => {
    expect(opacidadeDaPeca(peca(), 1, false)).toBe(1);
    expect(opacidadeDaPeca(peca(), 1, true)).toBeCloseTo(0.22, 9);
    expect(opacidadeDaPeca(peca({ papel: 'frente_gaveta' }), 1, true)).toBeCloseTo(0.22, 9);
    expect(opacidadeDaPeca(peca({ papel: 'prateleira' }), 1, true)).toBe(1);
    expect(opacidadeDaPeca(peca({ vazio: true }), 1, true)).toBeCloseTo(0.35, 9);
  });

  it('isolar esconde as outras peças e mantém todas as instâncias da peça isolada', () => {
    expect(visivelComIsolamento(true, 'prat', null)).toBe(true);
    expect(visivelComIsolamento(true, 'prat', 'prat')).toBe(true);
    expect(visivelComIsolamento(true, 'porta', 'prat')).toBe(false);
    expect(visivelComIsolamento(false, 'prat', 'prat')).toBe(false);
  });
});

describe('assinatura de geometria (recalcular só o afetado)', () => {  it('a aparência não muda a assinatura', () => {
    const a = peca();
    const b = peca({ material: 'mat_carvalho', chapa: 'mdf18' });
    expect(assinaturaGeometriaPeca(a)).toBe(assinaturaGeometriaPeca(b));
    expect(assinaturaGeometriaPecas([a])).toBe(assinaturaGeometriaPecas([b]));
  });

  it('posição, tamanho, espessura, contorno, vazio ou usinagem mudam a assinatura', () => {
    const base = assinaturaGeometriaPeca(peca());
    expect(assinaturaGeometriaPeca(peca({ origem: [0.1, 0, 0] }))).not.toBe(base);
    expect(assinaturaGeometriaPeca(peca({ tamanho: [0.6, 0.7] }))).not.toBe(base);
    expect(assinaturaGeometriaPeca(peca({ espessura: 0.025 }))).not.toBe(base);
    expect(assinaturaGeometriaPeca(peca({ contorno: [0, 0, 1, 0, 1, 1] }))).not.toBe(base);
    expect(assinaturaGeometriaPeca(peca({ vazio: true }))).not.toBe(base);
    expect(assinaturaGeometriaPeca(peca({ usinagens: [{ id: 'f1' }] as unknown as PecaResolvida['usinagens'] }))).not.toBe(base);
  });
});

describe('realce da seleção múltipla', () => {
  const visual = (): PecaNaCena => ({
    peca: peca({ vazio: false }),
    mesh: { visible: true } as THREE.Mesh,
    material: new THREE.MeshStandardMaterial(),
    geometria: new THREE.BufferGeometry(),
    arestas: { visible: false } as THREE.LineSegments,
    materialArestas: new THREE.LineBasicMaterial(),
    marcadores: [],
  });

  it('destaca todas as peças selecionadas com Shift/Ctrl e nenhuma outra', () => {
    const visuais = [visual(), visual(), visual()];
    aplicarSelecaoNasVisuais(visuais, {
      selecionada: null,
      selecionadas: new Set([0, 2]),
      grupo: new Set(),
      alerta: new Set(),
      detalhe: 'fino',
    });
    expect(visuais.map((v) => v.arestas.visible)).toEqual([true, false, true]);
    expect(visuais.map((v) => v.material.emissiveIntensity)).toEqual([0.5, 0, 0.5]);
  });
});
