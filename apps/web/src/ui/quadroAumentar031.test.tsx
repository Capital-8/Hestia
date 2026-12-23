import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  capacidadeFisicaDoQuadro,
  createEmptyProject,
  dimensoesBasicasDoQuadro,
  dimensoesMontagemDoQuadro,
  familiaDaBiblioteca,
  ProjectStore,
  FAMILIA_QUADRO_ELETRICO,
  ID_QUADRO_ELETRICO,
  trilhosDistribuidosDoQuadro,
  type Component,
  type CircuitoEletrico,
  type Familia,
} from '@hestia/model';
import { planejarQuadroNaParede, comandosDoQuadro } from '@hestia/engine';
import { makeWall } from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { useI18n } from '../editor/i18n.ts';
import { ComponentePropriedadesQuadro } from './ComponentePropriedadesQuadro.tsx';
import { aumentarQuadroParaProximoDoQuadro } from './quadroInteriorAcoes.ts';

/*
 * Julgamento 031, item 4: um quadro de 12 posições aumenta de verdade para o próximo tamanho típico (medida, trilhos
 * e capacidade), e a interface mostra o botão de aumentar. O planejador com `posicoes: 24` cria capacidade 24.
 */

function painel(din: number): { s: ProjectStore; id: string } {
  const p = createEmptyProject('pt');
  const fam = structuredClone(familiaDaBiblioteca(ID_QUADRO_ELETRICO) ?? FAMILIA_QUADRO_ELETRICO);
  p.componentFamilies = { [fam.id]: fam };
  const s = new ProjectStore(p);
  s.exec({
    type: 'addComponent',
    component: {
      id: 'qd', kind: 'component', familyId: ID_QUADRO_ELETRICO, typeId: null, levelId: 'lv_0',
      x: 1, y: 1, z: 0, rotation: 0, mirrored: false, mark: 'QD1', values: { posicoes: din, modulosDIN: din, hInst: 1500 },
    },
  });
  return { s, id: 'qd' };
}

describe('031: montagem automática e aumentar quadro', () => {
  it('quadro de 12 posições aumenta para o próximo tamanho (18) com sucesso e capacidade maior', () => {
    const { s } = painel(12);
    const antes = dimensoesBasicasDoQuadro(s.project, s.project.elements.qd as Component);
    expect(antes.modulosDIN).toBe(12);
    expect(capacidadeFisicaDoQuadro(dimensoesMontagemDoQuadro(s.project, s.project.elements.qd as Component))).toBe(12);
    const r = aumentarQuadroParaProximoDoQuadro(s, 'qd');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.valor.modulosDIN).toBeGreaterThan(12);
    const depois = dimensoesBasicasDoQuadro(s.project, s.project.elements.qd as Component);
    expect(depois.modulosDIN).toBeGreaterThan(12);
    expect(capacidadeFisicaDoQuadro(dimensoesMontagemDoQuadro(s.project, s.project.elements.qd as Component))).toBeGreaterThan(12);
    expect((s.project.elements.qd as Component).values?.modulosDIN).toBe(depois.modulosDIN);
  });

  it('planejador com posicoes: 24 nasce com capacidade 24 e não 12', () => {
    const s = new ProjectStore(createEmptyProject('pt'));
    s.exec({ type: 'upsertLevel', level: { id: 'lv_0', name: 'Térreo', elevation: 0 } as never });
    s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 2.8 }) });
    const plano = planejarQuadroNaParede(s.project, { paredeId: 'w1', nivelId: 'lv_0', posicaoAoLongo: 2, posicoes: 24, novoId: () => 'qd' });
    expect(plano.ok).toBe(true);
    for (const c of comandosDoQuadro(plano)) s.exec(c);
    const q = s.project.elements.qd as Component;
    expect(dimensoesBasicasDoQuadro(s.project, q).modulosDIN).toBe(24);
    expect(capacidadeFisicaDoQuadro(dimensoesMontagemDoQuadro(s.project, q))).toBe(24);
  });

  it('interface do quadro de 12 posições mostra o botão de aumentar para o próximo tamanho', () => {
    useI18n.setState({ lang: 'pt' });
    const p = createEmptyProject('pt');
    const fam = structuredClone(familiaDaBiblioteca(ID_QUADRO_ELETRICO) ?? FAMILIA_QUADRO_ELETRICO) as Familia;
    p.componentFamilies = { [fam.id]: fam };
    const q = {
      id: 'qd', kind: 'component', familyId: ID_QUADRO_ELETRICO, typeId: null, levelId: 'lv_0',
      order: 1, x: 1, y: 1, z: 0, rotation: 0, mirrored: false, mark: 'QD1', values: { posicoes: 12, modulosDIN: 12, hInst: 1500 }, modulos: [],
    } as Component;
    p.elements.qd = q;
    p.circuitosEletricos = {
      c1: { id: 'c1', nome: 'C1', tipo: 'iluminacao', quadroId: 'qd', tensao: 127, cor: '#d9480f', pontos: [{ componenteId: 'p1', potenciaVA: 600 }] } as CircuitoEletrico,
      c2: { id: 'c2', nome: 'C2', tipo: 'tomadas_uso_geral', quadroId: 'qd', tensao: 127, cor: '#1c7ed6', pontos: [{ componenteId: 'p2', potenciaVA: 1200 }] } as CircuitoEletrico,
    };
    editor.load(p, 'quadro-aumentar.hestia.json');
    const html = renderToStaticMarkup(createElement(ComponentePropriedadesQuadro, { familia: fam, components: [q] }));
    expect(html).toContain('Aumentar quadro para o próximo tamanho');
    // A vista dos trilhos também acompanha a capacidade recalculada (12 posições no primeiro trilho).
    expect(trilhosDistribuidosDoQuadro(dimensoesBasicasDoQuadro(p, q)).length).toBeGreaterThan(0);
  });
});
