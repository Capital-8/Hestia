import { FAMILIA_ARMARIO, exportarFamilias, importarFamilias, serializar, type Familia } from '@hestia/model';
import { beforeEach, describe, expect, it } from 'vitest';
import { criarCorpoNoEditor, selecionarCorpo, useCorpoSel } from './familiaCorpo.ts';
import { resolucaoCorrente, useFamilia } from './familiaStore.ts';
import {
  centroDaSelecaoLocalMm,
  converterCorpo,
  converterPecaSelecionada,
  definirPosicaoSelecao,
  definirPrevia,
  definirSubdivisao,
  extrudarSelecao,
  gravarArrasto,
  malhaDoCorpoId,
  vincarSelecao,
  useMalhaSel,
} from './malhaEditorEstado.ts';
import { moverVertices } from '@hestia/model';

const familia = (): Familia => ({ ...structuredClone(FAMILIA_ARMARIO), categoria: 'marcenaria' });

beforeEach(() => {
  useFamilia.getState().novaFamilia(familia());
  useFamilia.getState().ocultar();
  selecionarCorpo(null);
  useMalhaSel.getState().definirSelecao(null, 'face', []);
});

function novoCorpo(): string {
  expect(criarCorpoNoEditor('malhaEditavel')).toBeNull();
  return useCorpoSel.getState().id!;
}

const historico = () => useFamilia.getState().historico;

describe('editor de malha: operações num passo de desfazer', () => {
  it('"Malha editável" cria um cubo de 400 mm com o material de móvel e o seleciona', () => {
    const id = novoCorpo();
    const corpo = useFamilia.getState().familia().corpos!.find((c) => c.id === id)!;
    expect(corpo.forma.tipo).toBe('malhaEditavel');
    expect(corpo.material).toBe('comp_carvalho');
    expect(resolucaoCorrente().erros).toEqual([]);
  });

  it('extrudar a face é UM passo: desfazer volta ao cubo; refazer traz a extrusão de volta', () => {
    const id = novoCorpo();
    const passos = historico().podeDesfazer;
    useMalhaSel.getState().definirSelecao(id, 'face', ['1']);
    expect(extrudarSelecao(id, 100)).toBeNull();
    expect(malhaDoCorpoId(id)!.faces).toHaveLength(10);
    expect(historico().rotuloDesfazer).toBe('Extrudar face');
    expect(useFamilia.getState().desfazer()).toBe(true);
    expect(malhaDoCorpoId(id)!.faces).toHaveLength(6);
    expect(historico().rotuloDesfazer).toBe('Novo corpo');
    expect(passos).toBe(true);
    useFamilia.getState().refazer();
    expect(malhaDoCorpoId(id)!.faces).toHaveLength(10);
  });

  it('extrudar sem face selecionada explica o motivo e não grava', () => {
    const id = novoCorpo();
    const antes = historico().atual;
    expect(extrudarSelecao(id, 50)).toMatch(/face/);
    useMalhaSel.getState().definirSelecao(id, 'vertice', ['0']);
    expect(extrudarSelecao(id, 50)).toMatch(/face/);
    expect(historico().atual).toBe(antes);
  });

  it('arrastar mostra a prévia sem gravar e soltar grava um passo só', () => {
    const id = novoCorpo();
    const base = malhaDoCorpoId(id)!;
    const antes = historico().atual;
    for (const dz of [0.1, 0.2, 0.3]) definirPrevia(id, moverVertices(base, [4, 5, 6, 7], [0, 0, dz]));
    expect(historico().atual).toBe(antes); // prévia fora do histórico
    const previa = resolucaoCorrente().corpos!.find((c) => c.id === id)!;
    expect(previa.forma.tipo).toBe('malha');
    expect(malhaDoCorpoId(id)!.vertices[6 * 3 + 2]).toBeCloseTo(1.3, 12);
    expect(gravarArrasto(id, moverVertices(base, [4, 5, 6, 7], [0, 0, 0.3]))).toBeNull();
    expect(useFamilia.getState().previaMalha).toBeNull();
    expect(malhaDoCorpoId(id)!.vertices[6 * 3 + 2]).toBeCloseTo(1.3, 12);
    useFamilia.getState().desfazer();
    expect(malhaDoCorpoId(id)!.vertices[6 * 3 + 2]).toBeCloseTo(1, 12);
  });

  it('digitar a posição do vértice grava em mm a partir do canto do corpo', () => {
    const id = novoCorpo();
    useMalhaSel.getState().definirSelecao(id, 'vertice', ['6']);
    expect(definirPosicaoSelecao(id, 2, 650)).toBeNull();
    const centro = centroDaSelecaoLocalMm(malhaDoCorpoId(id)!, { modo: 'vertice', ids: ['6'] }, [400, 400, 400]);
    expect(centro[0]).toBeCloseTo(400, 9);
    expect(centro[2]).toBeCloseTo(650, 9);
  });

  it('vincar exige aresta, subdividir é um passo e o nível aparece na forma', () => {
    const id = novoCorpo();
    useMalhaSel.getState().definirSelecao(id, 'face', ['1']);
    expect(vincarSelecao(id, true)).toMatch(/aresta/);
    useMalhaSel.getState().definirSelecao(id, 'aresta', ['0-1', '1-2']);
    expect(vincarSelecao(id, true)).toBeNull();
    expect(definirSubdivisao(id, 2)).toBeNull();
    const forma = useFamilia.getState().familia().corpos!.find((c) => c.id === id)!.forma;
    expect(forma.tipo === 'malhaEditavel' && forma.subdivisao).toBe(2);
    expect(forma.tipo === 'malhaEditavel' && Object.keys(forma.vincos ?? {})).toEqual(['0-1', '1-2']);
    expect(definirSubdivisao(id, 9)).toBeNull(); // limitado ao máximo
    expect(useFamilia.getState().familia().corpos!.find((c) => c.id === id)!.forma).toMatchObject({ subdivisao: 3 });
  });
});

describe('editor de malha: converter para editável', () => {
  it('a peça selecionada vira corpo editável com o mesmo material e fica selecionada para editar', () => {
    const antes = resolucaoCorrente().pecas.find((p) => p.id === 'tampo')!;
    useFamilia.getState().selecionarPeca('tampo');
    expect(converterPecaSelecionada()).toBeNull();
    expect(useCorpoSel.getState().id).toBe('tampo');
    expect(useMalhaSel.getState().modo).toBe('face');
    const corpo = resolucaoCorrente().corpos!.find((c) => c.id === 'tampo')!;
    expect(corpo.material).toBe(antes.material);
    expect(historico().rotuloDesfazer).toBe('Converter para editável');
    useFamilia.getState().desfazer();
    expect(useFamilia.getState().familia().pecas.some((p) => p.id === 'tampo')).toBe(true);
    expect(useFamilia.getState().familia().corpos ?? []).toHaveLength(0);
  });

  it('o corpo paramétrico (extrusão) converte com as medidas de agora, mantém o material e não converte duas vezes', () => {
    expect(criarCorpoNoEditor('extrusao')).toBeNull();
    const id = useCorpoSel.getState().id!;
    expect(converterCorpo(id)).toBeNull();
    expect(useFamilia.getState().familia().corpos!.find((c) => c.id === id)!.forma.tipo).toBe('malhaEditavel');
    expect(useFamilia.getState().familia().corpos!.find((c) => c.id === id)!.material).toBe('comp_carvalho');
    expect(converterCorpo(id)).toMatch(/já é/);
    expect(resolucaoCorrente().erros).toEqual([]);
  });

  it('salvar e abrir: a malha editada volta do arquivo igual', () => {
    const id = novoCorpo();
    useMalhaSel.getState().definirSelecao(id, 'face', ['1']);
    extrudarSelecao(id, 80);
    definirSubdivisao(id, 1);
    const f = useFamilia.getState().familia();
    const lido = importarFamilias(JSON.parse(serializar(exportarFamilias([f]))));
    expect(lido.ignoradas).toEqual([]);
    expect(lido.familias[0]!.corpos).toEqual(f.corpos);
  });
});
