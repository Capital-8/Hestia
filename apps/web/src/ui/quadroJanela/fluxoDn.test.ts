import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  familiaDaBiblioteca,
  ID_QUADRO_ELETRICO,
  inicializarInteriorDoQuadroNovo,
  resolverFluxoDoQuadro,
  type Component,
  type Familia,
} from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { QuadroFluxoSecao } from '../QuadroFluxoSecao.tsx';
import { colocarCircuito, colocarPeca } from './acoes.ts';

/* O diâmetro do eletroduto sai do disjuntor do próprio circuito, nunca do diferencial que o agrupa. */

function criar(n: number): void {
  const p = createEmptyProject('pt');
  const familia = structuredClone(familiaDaBiblioteca(ID_QUADRO_ELETRICO) as Familia);
  p.componentFamilies = { [familia.id]: familia };
  p.elements.qd = inicializarInteriorDoQuadroNovo(p, {
    id: 'qd', kind: 'component', familyId: familia.id, typeId: null, levelId: 'lv_0', ...{ order: 1 },
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1', values: { modulosDIN: 24 },
  }) as Component;
  p.circuitosEletricos = Object.fromEntries(Array.from({ length: n }, (_, i) => [`c${i}`, {
    id: `c${i}`, nome: `Tomadas ${i + 1}`, quadroId: 'qd', cor: '#1c7ed6', tipo: 'tomadas_uso_geral' as const, tensao: 127, pontos: [{ componenteId: `p${i}`, potenciaVA: 600 }],
  }]));
  editor.load(p, 'dn.hestia.json');
  expect(colocarPeca(editor.store, 'qd', 'dr-2p').ok).toBe(true);
}

const quadro = (): Component => editor.store.project.elements.qd as Component;
const dns = () => resolverFluxoDoQuadro(editor.store.project, 'qd').circuitos.map((c) => c.dnNecessario);
const pintar = () => renderToStaticMarkup(createElement(QuadroFluxoSecao, { projeto: editor.store.project, componente: quadro(), recolhida: true }));

describe('diâmetro do eletroduto por circuito', () => {
  for (const n of [1, 6]) {
    it(`${n} circuito(s) atrás do diferencial: DN 20 antes e depois de pôr os disjuntores`, () => {
      criar(n);
      expect(dns()).toEqual(Array(n).fill(20));
      for (let i = 0; i < n; i++) expect(colocarCircuito(editor.store, 'qd', `c${i}`).ok).toBe(true);
      expect(dns()).toEqual(Array(n).fill(20));
    });
  }
  it('na mesma entrada a segunda escolha avisa que está ocupada e o diâmetro continua o de um circuito', () => {
    criar(2);
    for (const id of ['c0', 'c1']) editor.store.exec({ type: 'updateCircuitoEletrico', id, patch: { entradaQuadroId: 'a' } });
    const r = resolverFluxoDoQuadro(editor.store.project, 'qd');
    expect(r.avisos.filter((a) => a.codigo === 'quadro-fluxo-entrada-ocupada')).toHaveLength(1);
    expect(r.circuitos.map((c) => c.dnNecessario)).toEqual([20, 20]);
  });
  it('antes da primeira ligação o painel não mostra avisos nem identificadores internos', () => {
    criar(3);
    const html = pintar();
    expect(html).not.toMatch(/borne_saida|Módulo m\d|insuficiente|aviso\(s\)/);
  });
});
