import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  emptyTitleBlock,
  makeRoom,
  makeWall,
  textoAnotacaoEmergencia,
  unitsOf,
  type Sheet,
  type UnitsSettings,
} from '@hestia/model';
import { buildSheetDrawList } from '@hestia/render';
import { desenharTabelaPesos } from '../../../../packages/render/src/detalhamento/tabelaFerrosDesenho.ts';
import { escolherSolucao } from '../actions/model/projeto/programa.ts';
import { QuadroFiacaoRelatorios } from '../ui/QuadroFiacaoRelatorios.tsx';

const IMPERIAL: UnitsSettings = {
  length: { unit: 'ft', decimals: 2 },
  area: { unit: 'ft2', decimals: 2 },
  volume: { unit: 'ft3', decimals: 2 },
};

function cena(units?: UnitsSettings): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Unidades'));
  if (units) s.exec({ type: 'setSettings', patch: { units } });
  const anel = [{ x: 0, y: 0 }, { x: 0, y: 8 }, { x: 10, y: 8 }, { x: 10, y: 0 }];
  anel.forEach((a, i) => {
    s.exec({ type: 'addWall', wall: makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b: anel[(i + 1) % anel.length]!, locationLine: 'finishInterior' }) });
  });
  s.exec({ type: 'addRoom', room: { ...makeRoom({ id: 'sala', levelId: 'lv_0', name: 'Sala', number: '101', point: { x: 5, y: 4 } }), pisoAntiderrapante: 'Classe 2' } });
  const sheet: Sheet = {
    id: 'sh1', number: 'A-101', name: 'Preventivo', size: 'A3', orientation: 'landscape', margin: 10,
    titleBlock: { ...emptyTitleBlock(), project: 'Casa', date: '2026-12-26', revision: '0' },
    viewports: [{ id: 'v1', view: { kind: 'mepTable', table: 'incendio' }, at: { x: 20, y: 20 }, size: { w: 200, h: 100 }, scale: 100 }],
  };
  s.exec({ type: 'addSheet', sheet });
  return s;
}

const textosDaPrancha = (s: ProjectStore, lang: 'pt' | 'en'): string =>
  buildSheetDrawList(s.project, 'sh1', lang)!.groups.flatMap((g) => g.texts.map((t) => t.text)).join(' | ');

describe('medidas em sistema imperial e em inglês', () => {
  it('tabela na prancha: área em pés quadrados no projeto imperial; métrico em português continua igual', () => {
    expect(textosDaPrancha(cena(IMPERIAL), 'en')).toMatch(/\d+\.\d\d ft² ·/);
    expect(textosDaPrancha(cena(IMPERIAL), 'en')).not.toContain('m²');
    expect(textosDaPrancha(cena(), 'pt')).toMatch(/\d+,\d\d m² ·/);
    expect(textosDaPrancha(cena(), 'en')).toMatch(/\d+\.\d\d m² ·/);
  });

  it('tabela de pesos do detalhamento: volume e área de forma na unidade do projeto', () => {
    const dados = { marca: 'V1', pecas: 1, posicoes: [], volumeM3: 1, areaFormaM2: 10, unidades: unitsOf(cena(IMPERIAL).project, 'en') };
    const textos = desenharTabelaPesos(dados, 'en', 'mono').lista.labels.map((l) => l.text).join(' | ');
    expect(textos).toContain('35.31 ft³');
    expect(textos).toContain('107.64 ft²');
  });

  it('painel da fiação: comprimento e seção com pés e ponto decimal', () => {
    const vista = {
      lista: [{ fioId: 'f1', etiqueta: '1', deNome: 'A', paraNome: 'B', funcao: 'neutro', secaoMm2: 2.5, cor: 'azul', comprimentoAproximadoM: 3.048 }],
      materiais: { totalFios: 1, porCorESecao: [{ cor: 'azul', secaoMm2: 2.5, metros: 3.048, quantidade: 1 }], ponteirasPorTipo: [] },
      avisos: [],
    } as never;
    const html = renderToStaticMarkup(createElement(QuadroFiacaoRelatorios, {
      vista, selecionadoFio: null, problemas: [], erro: null, unidades: unitsOf(cena(IMPERIAL).project, 'en'),
      rotuloFuncao: () => 'N', rotuloCor: () => 'blue', onExportarCsv: () => {},
    }));
    expect(html).toContain('10.00 ft');
    expect(html).toContain('<td>2.5</td>');
  });

  it('anotação de luminária em planta e recusa do gerador de casas usam a unidade do projeto', () => {
    const p = cena(IMPERIAL).project;
    const anotacao = textoAnotacaoEmergencia({ nivelLx: 5, potenciaW: 6, alturaM: 2.2 }, 'en', unitsOf(p, 'en'));
    expect(anotacao).toContain('H: 7.22 ft');
    expect(textoAnotacaoEmergencia({ nivelLx: 5, potenciaW: 6, alturaM: 2.2 })).toContain('H: 2,20 m');
    expect(() => escolherSolucao(p, { terrenoLargura: 3, terrenoProfundidade: 3 }, { levelId: 'lv_0', pavimentos: 1, comprimentoEscada: 3.19 })).toThrow(/ ft/);
  });
});
