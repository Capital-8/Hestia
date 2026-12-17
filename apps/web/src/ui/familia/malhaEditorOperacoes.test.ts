import { FAMILIA_ARMARIO, type Familia } from '@hestia/model';
import { beforeEach, describe, expect, it } from 'vitest';
import { criarCorpoNoEditor, selecionarCorpo, useCorpoSel } from './familiaCorpo.ts';
import { resolucaoCorrente, useFamilia } from './familiaStore.ts';
import {
  apagarFacesSelecao,
  chanfrarSelecao,
  dissolverSelecao,
  extrudarSelecao,
  inserirLacoSelecao,
  insetSelecao,
  malhaDoCorpoId,
  materialDasFaces,
  mesclarSelecao,
  useMalhaSel,
} from './malhaEditorEstado.ts';

const familia = (): Familia => ({ ...structuredClone(FAMILIA_ARMARIO), categoria: 'marcenaria' });

beforeEach(() => {
  useFamilia.getState().novaFamilia(familia());
  useFamilia.getState().ocultar();
  selecionarCorpo(null);
  useMalhaSel.setState({ simetria: null });
  useMalhaSel.getState().definirSelecao(null, 'face', []);
});

function novoCorpo(): string {
  expect(criarCorpoNoEditor('malhaEditavel')).toBeNull();
  const id = useCorpoSel.getState().id!;
  useMalhaSel.getState().definirSelecao(id, 'face', []);
  return id;
}

const sel = (id: string, modo: 'vertice' | 'aresta' | 'face', ids: string[]): void => useMalhaSel.getState().definirSelecao(id, modo, ids);
const rotulo = (): string | null => useFamilia.getState().historico.rotuloDesfazer;

describe('editor de malha: ferramentas de modelagem em um passo de desfazer', () => {
  it('inset, laço, chanfro, apagar, mesclar e dissolver: cada um é um passo e desfaz', () => {
    const id = novoCorpo();
    const faces0 = malhaDoCorpoId(id)!.faces.length;

    sel(id, 'face', ['1']);
    expect(insetSelecao(id, 40)).toBeNull();
    expect(rotulo()).toBe('Inset de face');
    expect(malhaDoCorpoId(id)!.faces).toHaveLength(faces0 + 4);
    useFamilia.getState().desfazer();
    expect(malhaDoCorpoId(id)!.faces).toHaveLength(faces0);

    sel(id, 'aresta', ['0-1']);
    expect(inserirLacoSelecao(id)).toBeNull();
    expect(rotulo()).toBe('Inserir laço de aresta');
    expect(malhaDoCorpoId(id)!.faces).toHaveLength(faces0 + 4);
    useFamilia.getState().desfazer();

    sel(id, 'aresta', ['4-5', '5-6']);
    expect(chanfrarSelecao(id, 30, 2)).toBeNull();
    expect(rotulo()).toBe('Chanfrar arestas');
    useFamilia.getState().desfazer();
    expect(malhaDoCorpoId(id)!.faces).toHaveLength(faces0);

    sel(id, 'face', ['1']);
    expect(apagarFacesSelecao(id)).toBeNull();
    expect(malhaDoCorpoId(id)!.faces).toHaveLength(faces0 - 1);
    expect(useMalhaSel.getState().ids).toEqual([]);
    useFamilia.getState().desfazer();

    sel(id, 'vertice', ['0', '1']);
    expect(mesclarSelecao(id)).toBeNull();
    useFamilia.getState().desfazer();
    sel(id, 'vertice', ['0']);
    expect(dissolverSelecao(id)).toBeNull();
    expect(malhaDoCorpoId(id)!.faces).toHaveLength(faces0 - 2);
    useFamilia.getState().desfazer();
    expect(malhaDoCorpoId(id)!.faces).toHaveLength(faces0);
    expect(resolucaoCorrente().erros).toEqual([]);
  });

  it('o modo errado explica o motivo e não grava', () => {
    const id = novoCorpo();
    const antes = useFamilia.getState().historico.atual;
    sel(id, 'vertice', ['0']);
    expect(insetSelecao(id, 10)).toMatch(/face/);
    expect(chanfrarSelecao(id, 10, 1)).toMatch(/aresta/);
    sel(id, 'face', ['1']);
    expect(mesclarSelecao(id)).toMatch(/vértices/);
    expect(useFamilia.getState().historico.atual).toBe(antes);
  });

  it('simetria em X: extrudar uma lateral extruda a espelhada junto e o corpo continua simétrico', () => {
    const id = novoCorpo();
    useMalhaSel.getState().definirSimetria('x');
    sel(id, 'face', ['3']);
    expect(extrudarSelecao(id, 60)).toBeNull();
    const m = malhaDoCorpoId(id)!;
    expect(m.faces).toHaveLength(14);
    const xs = m.vertices.filter((_, i) => i % 3 === 0);
    expect(Math.min(...xs)).toBeCloseTo(-0.15, 9);
    expect(Math.max(...xs)).toBeCloseTo(1.15, 9);
    expect(useFamilia.getState().historico.rotuloDesfazer).toBe('Extrudar face');
    useFamilia.getState().desfazer();
    expect(malhaDoCorpoId(id)!.faces).toHaveLength(6);
  });

  it('material por face: um passo, as outras faces seguem o do corpo, e voltar ao do corpo funciona', () => {
    const id = novoCorpo();
    sel(id, 'face', ['1']);
    expect(materialDasFaces(id, 'comp_branco')).toBeNull();
    expect(rotulo()).toBe('Material da face');
    const corpos = resolucaoCorrente().corpos!.filter((c) => c.id === id);
    expect(corpos.map((c) => c.material).sort()).toEqual(['comp_branco', 'comp_carvalho']);
    expect(materialDasFaces(id, null)).toBeNull();
    expect(resolucaoCorrente().corpos!.filter((c) => c.id === id)).toHaveLength(1);
    useMalhaSel.getState().limpar();
    expect(materialDasFaces(id, 'x')).toMatch(/face/);
  });
});
