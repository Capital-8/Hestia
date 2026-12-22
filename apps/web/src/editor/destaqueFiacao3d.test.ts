import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  FAMILIA_QUADRO_ELETRICO,
  ID_QUADRO_ELETRICO,
  createEmptyProject,
  diagnosticoFiacaoQuadro,
  inicializarInteriorDoQuadroNovo,
  ligarAutomaticamenteQuadro,
  limparCacheFiacaoQuadro,
  type CircuitoEletrico,
  type Component,
  type ModuloQuadro,
  type Project,
} from '@hestia/model';
import { resolverComponente } from '@hestia/engine';
import { destacarNoQuadro } from './destaqueFiacao.ts';
import { sincronizarDestaqueFiacao3d } from './destaqueFiacao3d.ts';
import { useUi } from './state.ts';

/* Destaque do circuito clicado: a camada 3D sai das rotas que o desenho do quadro já calculou. */

function quadro(): { p: Project; c: Component } {
  const p = createEmptyProject('destaque');
  const fam = structuredClone(FAMILIA_QUADRO_ELETRICO);
  p.componentFamilies = { [fam.id]: fam };
  const modulos = [
    { id: 'g', tipo: 'GERAL', polos: 1, corrente: 63 },
    { id: 'm1', tipo: '1P', polos: 1, corrente: 16, circuitoId: 'c1' },
    { id: 'm2', tipo: '1P', polos: 1, corrente: 16, circuitoId: 'c2' },
  ] as ModuloQuadro[];
  p.circuitosEletricos = Object.fromEntries(['c1', 'c2'].map((id): [string, CircuitoEletrico] => [id, { id, nome: id, tipo: 'tomadas_uso_geral', quadroId: 'qd', tensao: 127, cor: '#1c7ed6', pontos: [] }]));
  const base: Component = {
    id: 'qd', kind: 'component', familyId: ID_QUADRO_ELETRICO, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 1.2, rotation: 0, mirrored: false, mark: 'QD1', values: { modulosDIN: 8, mostrarInterior: true }, modulos,
  };
  p.elements.qd = base;
  const com = inicializarInteriorDoQuadroNovo(p, base) as Component;
  const lig = ligarAutomaticamenteQuadro(p, com);
  const c: Component = { ...com, barramentosQuadro: lig.barramentos, ligacoesQuadro: lig.ligacoes };
  p.elements.qd = c;
  return { p, c };
}

describe('destaque da fiação do quadro', () => {
  it('escolher um disjuntor destaca o circuito dele, escolher de novo desfaz', () => {
    const { c } = quadro();
    destacarNoQuadro(c, { moduloId: 'm2' });
    expect(useUi.getState()).toMatchObject({ circuitoDestaque: 'c2', moduloDestaque: { quadroId: 'qd', moduloId: 'm2' } });
    destacarNoQuadro(c, { moduloId: 'm2' });
    expect(useUi.getState()).toMatchObject({ circuitoDestaque: null, moduloDestaque: null });
  });

  it('a camada 3D aparece sobre o quadro desenhado, sem rotear de novo, e some ao limpar', () => {
    const { p, c } = quadro();
    limparCacheFiacaoQuadro();
    diagnosticoFiacaoQuadro.reset();
    expect(resolverComponente(p, c).erros).toEqual([]);
    const cena = new THREE.Scene();
    const escolha = { quadroId: 'qd', moduloId: 'm1' };
    sincronizarDestaqueFiacao3d(cena, p, escolha, 'c1');
    const camada = cena.children[0]!;
    // Condutores velados numa malha e os do circuito, uma por cor.
    expect(camada.children.length).toBeGreaterThanOrEqual(3);
    sincronizarDestaqueFiacao3d(cena, p, escolha, 'c1');
    expect(diagnosticoFiacaoQuadro.roteamentos).toBe(1);
    sincronizarDestaqueFiacao3d(cena, p, null, null);
    expect(camada.children).toHaveLength(0);
  });
});
