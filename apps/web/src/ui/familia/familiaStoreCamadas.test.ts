import { beforeEach, describe, expect, it } from 'vitest';
import { useFamilia } from './familiaStore.ts';

const estado = () => useFamilia.getState();

beforeEach(() => {
  estado().set({ camadaAtiva: 'caixa', modo3d: 'selecionar', alvoSelecao: 'peca', nivel: 'basico', vaosMarcados: [] });
});

describe('camada ativa no store', () => {
  it('começa na Caixa, no Básico, em Selecionar', () => {
    expect(estado().camadaAtiva).toBe('caixa');
    expect(estado().nivel).toBe('basico');
    expect(estado().modo3d).toBe('selecionar');
  });

  it('trocar de camada põe o Selecionar no alvo dela', () => {
    estado().selecionarCamada('interior');
    expect(estado().camadaAtiva).toBe('interior');
    expect(estado().alvoSelecao).toBe('espaco');
    estado().selecionarCamada('fachada');
    expect(estado().alvoSelecao).toBe('fachada');
    estado().selecionarCamada('caixa');
    expect(estado().alvoSelecao).toBe('peca');
  });

  it('trocar de camada devolve a ferramenta de outra camada a Selecionar e limpa a marcação', () => {
    estado().set({ modo3d: 'prateleira', vaosMarcados: ['v1'] });
    expect(estado().camadaAtiva).toBe('interior');
    estado().selecionarCamada('fachada');
    expect(estado().modo3d).toBe('selecionar');
    expect(estado().vaosMarcados).toEqual([]);
  });

  it('escolher um modo 3D (atalho ou botão) leva a faixa à camada da ferramenta', () => {
    estado().set({ modo3d: 'fachada_porta' });
    expect(estado().camadaAtiva).toBe('fachada');
    estado().set({ modo3d: 'tampo' });
    expect(estado().camadaAtiva).toBe('caixa');
    estado().set({ modo3d: 'selecionar' });
    expect(estado().camadaAtiva).toBe('caixa');
  });

  it('um patch que já diz a camada vence a camada do modo', () => {
    estado().set({ modo3d: 'prateleira', camadaAtiva: 'montagem' });
    expect(estado().camadaAtiva).toBe('montagem');
  });

  it('voltar ao Básico tira o modo que só existe no Avançado; o resto fica', () => {
    estado().definirNivel('avancado');
    estado().set({ modo3d: 'porta' });
    expect(estado().camadaAtiva).toBe('fachada');
    estado().definirNivel('basico');
    expect(estado().nivel).toBe('basico');
    expect(estado().modo3d).toBe('selecionar');
    estado().set({ modo3d: 'divisoria' });
    estado().definirNivel('avancado');
    estado().definirNivel('basico');
    expect(estado().modo3d).toBe('divisoria');
  });
});
