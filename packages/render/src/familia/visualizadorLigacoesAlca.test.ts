import type { LigacaoResolvida } from '@hestia/engine';
import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { COMPRIMENTO_ALCA_LIGACAO, ESCALA_ALCA_HOVER, LigacoesNaCena, meiaAlcaDaLigacao } from './visualizadorLigacoes.ts';

const ligacao = (extra: Partial<LigacaoResolvida> = {}): LigacaoResolvida => ({
  id: 'lig1',
  nome: 'Água fria 1',
  dominio: 'agua_fria',
  sistema: null,
  secao: 'redonda',
  posicao: [0.1, 0.2, 0.3],
  direcao: [0, 0, 1],
  diametro: 0.02,
  largura: 0,
  altura: 0,
  fluxo: 'ambos',
  aceita: ['agua_fria'],
  propriedades: {},
  propagaParametro: null,
  ...extra,
});

describe('alça "+" das ligações na cena 3D', () => {
  it('cada ligação tem um "+" maior que a marca e nunca menor que o piso', () => {
    expect(meiaAlcaDaLigacao({ forma: 'disco', raio: 0.01, largura: 0, altura: 0 })).toBe(COMPRIMENTO_ALCA_LIGACAO);
    expect(meiaAlcaDaLigacao({ forma: 'disco', raio: 0.05, largura: 0, altura: 0 })).toBeCloseTo(0.11, 12);
    expect(meiaAlcaDaLigacao({ forma: 'placa', raio: 0, largura: 0.2, altura: 0.1 })).toBeCloseTo(0.22, 12);
    const cena = new LigacoesNaCena();
    cena.definir([ligacao()], null);
    const alca = cena.grupo.children[0]!.children.find((c) => c.name.startsWith('alca'));
    expect(alca).toBeDefined();
    const pos = (alca as THREE.LineSegments).geometry.getAttribute('position');
    const xs = Array.from({ length: pos.count }, (_, i) => Math.abs(pos.getX(i)));
    expect(Math.max(...xs)).toBeCloseTo(COMPRIMENTO_ALCA_LIGACAO, 6);
  });

  it('o hover destaca a alça e aumenta o marcador; ao sair, volta ao tamanho normal', () => {
    const cena = new LigacoesNaCena();
    cena.definir([ligacao({ id: 'a' }), ligacao({ id: 'b', dominio: 'gas' })], null);
    cena.realcar(null, 'b');
    const [grupoA, grupoB] = cena.grupo.children as THREE.Group[];
    const marcaB = grupoB!.children.find((c) => c.name.startsWith('marca')) as THREE.Mesh;
    expect(grupoB!.scale.x).toBeCloseTo(ESCALA_ALCA_HOVER, 12);
    expect(grupoA!.scale.x).toBe(1);
    expect((marcaB.material as THREE.MeshStandardMaterial).emissiveIntensity).toBeGreaterThan(0);
    cena.realcar(null, null);
    expect(grupoB!.scale.x).toBe(1);
    expect((marcaB.material as THREE.MeshStandardMaterial).emissiveIntensity).toBe(0);
  });
});
