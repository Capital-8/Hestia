import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, ID_QUADRO_ELETRICO, type CircuitoEletrico, type Component, type Familia, type ModuloQuadro } from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { useI18n } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { QuadroFluxoSecao } from './QuadroFluxoSecao.tsx';
import { definirEntradaDoCircuitoNoQuadro } from './quadroFluxoAcoes.ts';

function projetoCom(circuitoExtra: Partial<CircuitoEletrico> = {}): { p: ReturnType<typeof createEmptyProject>; componente: Component } {
  const p = createEmptyProject('pt');
  const fam = structuredClone(familiaDaBiblioteca(ID_QUADRO_ELETRICO) as Familia);
  p.componentFamilies = { [fam.id]: fam, fam_tomada_2p_t: structuredClone(familiaDaBiblioteca('fam_tomada_2p_t') as Familia) };
  const modulos: ModuloQuadro[] = [{ id: 'm1', tipo: '1P', polos: 1, corrente: 50, circuitoId: 'C1' }];
  const componente: Component = {
    id: 'qd', kind: 'component', familyId: fam.id, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1', values: { modulosDIN: 12, mostrarInterior: true }, modulos,
  };
  p.elements.qd = componente;
  p.elements.t1 = {
    id: 't1', kind: 'component', familyId: 'fam_tomada_2p_t', typeId: null, levelId: 'lv_0', order: 2,
    x: 3, y: 0, z: 2.2, rotation: 0, mirrored: false, mark: 'T1',
  };
  const circ: CircuitoEletrico = { id: 'C1', nome: 'C1', tipo: 'tomadas_uso_geral', quadroId: 'qd', tensao: 127, cor: '#d9480f', pontos: [{ componenteId: 't1', potenciaVA: 100 }], ...circuitoExtra };
  p.circuitosEletricos = { C1: circ };
  return { p, componente };
}

describe('painel Fluxo dos circuitos do quadro', () => {
  it('mostra circuitos, borne, entrada automática, DN necessário e aviso de entrada insuficiente no kit', () => {
    useI18n.setState({ lang: 'pt' });
    useUi.setState({ circuitoDestaque: null, moduloDestaque: null });
    const { p, componente } = projetoCom({ entradaQuadroId: 'a' });
    editor.load(p, 'quadro-fluxo.hestia.json');
    const html = renderToStaticMarkup(createElement(QuadroFluxoSecao, { projeto: p, componente }));
    for (const texto of ['Fluxo dos circuitos', 'Circuito C1', 'Entrada de eletroduto do quadro', 'Automática', 'DN 20 mm', 'Diâmetro necessário: DN 25 mm', 'Entrada A insuficiente']) {
      expect(html, texto).toContain(texto);
    }
    // Sem identificador interno na tela.
    expect(html).not.toMatch(/borne_saida|Módulo m1/);
    expect(html).toContain('class="kit-secao');
    expect(html).toContain('class="select kit-lista');
  });

  it('a ação de entrada manual grava no circuito em um passo de desfazer', () => {
    const { p } = projetoCom();
    editor.load(p, 'quadro-fluxo.hestia.json');
    const s = editor.store;
    expect(definirEntradaDoCircuitoNoQuadro(s, 'C1', 'b')).toEqual({ ok: true, valor: { circuitoId: 'C1', entradaId: 'b' } });
    expect(s.project.circuitosEletricos!.C1!.entradaQuadroId).toBe('b');
    s.undo();
    expect(s.project.circuitosEletricos!.C1!.entradaQuadroId).toBeUndefined();
    expect(definirEntradaDoCircuitoNoQuadro(s, 'C1', '')).toEqual({ ok: true, valor: { circuitoId: 'C1', entradaId: '' } });
  });
});
