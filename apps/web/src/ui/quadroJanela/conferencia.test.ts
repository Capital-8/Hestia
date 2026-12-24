import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  barramentosDoQuadro,
  conferirQuadro,
  createEmptyProject,
  familiaDaBiblioteca,
  inicializarInteriorDoQuadroNovo,
  ID_QUADRO_ELETRICO,
  type Component,
  type Familia,
} from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { aplicarValorDeParametro } from '../componentPropAcoes.ts';
import { Conferencia } from './Conferencia.tsx';

/* Um quadro recém-criado não nasce com defeito, e o que ainda não foi feito não é erro. */

function criar(): void {
  const p = createEmptyProject('pt');
  const familia = structuredClone(familiaDaBiblioteca(ID_QUADRO_ELETRICO) as Familia);
  p.componentFamilies = { [familia.id]: familia };
  p.elements.qd = inicializarInteriorDoQuadroNovo(p, {
    id: 'qd', kind: 'component', familyId: familia.id, typeId: null, levelId: 'lv_0', ...{ order: 1 },
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1', values: { modulosDIN: 18 },
  }) as Component;
  p.circuitosEletricos = Object.fromEntries(['Sala', 'Quarto', 'Cozinha'].map((nome, i) => [`c${i}`, {
    id: `c${i}`, nome, quadroId: 'qd', cor: '#1c7ed6', tipo: 'tomadas_uso_geral' as const, tensao: 127, pontos: [{ componenteId: `p${i}`, potenciaVA: 600 }],
  }]));
  editor.load(p, 'conferencia.hestia.json');
}

const quadro = (): Component => editor.store.project.elements.qd as Component;
const barrasForaDaCaixa = () => conferirQuadro(editor.store.project, quadro(), {}).filter((i) => i.mensagem?.includes('não cabe'));
const mudar = (n: number): void => { const r = aplicarValorDeParametro(editor.store, ['qd'], 'modulosDIN', n); if (!r.ok) throw new Error(r.erro); };

describe('barras do quadro recém-criado', () => {
  for (const posicoes of [12, 24, 36, 54]) {
    it(`${posicoes} módulos: nenhuma barra passa da caixa`, () => {
      criar();
      mudar(posicoes);
      expect(barramentosDoQuadro(quadro()).length).toBeGreaterThanOrEqual(2);
      expect(barrasForaDaCaixa()).toEqual([]);
    });
    it(`${posicoes} módulos, com as barras gravadas nas distâncias antigas`, () => {
      criar();
      // Quadro de 18 salvo antes da mudança de distâncias: neutro a 62 mm e terra a 38 mm da base.
      const antigas = barramentosDoQuadro(quadro()).map((b) => {
        const d = b.funcao === 'neutro' ? 62 : 38;
        return { ...b, distanciaMm: d, zMm: d + 7 };
      });
      editor.store.exec({ type: 'setBarramentosQuadro', quadroId: 'qd', barramentos: antigas });
      mudar(posicoes);
      expect(barrasForaDaCaixa()).toEqual([]);
    });
  }
});

const pintar = (etapa: 'chegada' | 'circuitos' | 'conferir'): string =>
  renderToStaticMarkup(createElement(Conferencia, { itens: conferirQuadro(editor.store.project, quadro(), {}), nomes: new Map<string, string>(), etapa, onMostrar: () => {} }));

describe('conferência por passo', () => {
  it('o que ainda não foi feito não conta como erro e os circuitos ficam numa linha', () => {
    criar();
    const html = pintar('circuitos');
    expect(html).toContain('A resolver: 0');
    expect(html).toContain('3 circuitos sem disjuntor');
    expect(html).toContain('pendencia fazer atual');
    expect(html).not.toContain('pendencia erro');
  });
  it('no passo de conferir tudo é cobrado', () => {
    criar();
    const html = pintar('conferir');
    expect(html).not.toContain('Falta fazer');
    expect(html).toContain('pendencia erro');
  });
  it('mensagem de barra usa o nome, não o identificador', () => {
    criar();
    mudar(12);
    // Projeto gravado com barras largas demais (o comando não deixa criá-las assim).
    const p = structuredClone(editor.store.project);
    const c = p.elements.qd as Component;
    c.barramentosQuadro = barramentosDoQuadro(c).map((b) => ({ ...b, terminais: 36 }));
    editor.load(p, 'conferencia.hestia.json');
    const texto = barrasForaDaCaixa().map((i) => i.mensagem).join(' | ');
    expect(texto).toContain('Barra de neutro não cabe');
    expect(texto).toContain('Barra de terra não cabe');
    expect(texto).not.toMatch(/\bb\d\b/);
  });
});
