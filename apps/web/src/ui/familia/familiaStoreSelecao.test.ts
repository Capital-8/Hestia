import { FAMILIA_ARMARIO, type Familia } from '@hestia/model';
import { beforeEach, describe, expect, it } from 'vitest';
import { useFamilia } from './familiaStore.ts';

const clone = (): Familia => structuredClone(FAMILIA_ARMARIO);
const estado = () => useFamilia.getState();

beforeEach(() => {
  estado().novaFamilia(clone());
  estado().ocultar();
});

describe('seleção de peças pela lista e no 3D', () => {
  it('selecionar outra peça limpa a parte da frente da seleção anterior (realce preso)', () => {
    estado().set({ parteSel: 'porta-1', vaoSel: 'v1' });
    estado().selecionarPeca('latE');
    expect(estado().sel).toBe('latE');
    expect(estado().pecasSel).toEqual(['latE']);
    expect(estado().parteSel).toBeNull();
    expect(estado().vaoSel).toBe('v1');
  });

  it('Shift/Ctrl alterna peças e a última clicada é a principal', () => {
    estado().selecionarPeca('latE');
    estado().selecionarPeca('latD', true);
    expect(estado().pecasSel).toEqual(['latE', 'latD']);
    expect(estado().sel).toBe('latD');
    estado().selecionarPeca('latE', true);
    expect(estado().pecasSel).toEqual(['latD']);
    expect(estado().sel).toBe('latD');
    estado().selecionarPeca('latD', true);
    expect(estado().pecasSel).toEqual([]);
    expect(estado().sel).toBeNull();
  });

  it('clique sem modificador troca a seleção múltipla inteira; null limpa tudo', () => {
    estado().selecionarPeca('latE', true);
    estado().selecionarPeca('latD', true);
    estado().selecionarPeca('base');
    expect(estado().pecasSel).toEqual(['base']);
    estado().selecionarPeca(null);
    expect(estado().sel).toBeNull();
    expect(estado().pecasSel).toEqual([]);
  });

  it('Tab no 3D percorre as peças sobrepostas do último clique e volta ao início', () => {
    estado().set({
      sel: 'porta',
      pecasSel: ['porta'],
      candidatosClique: ['porta', 'prat', 'base'],
      indiceClique: 0,
    });
    estado().ciclarPecaSobClique();
    expect(estado().sel).toBe('prat');
    expect(estado().pecasSel).toEqual(['prat']);
    estado().ciclarPecaSobClique();
    expect(estado().sel).toBe('base');
    estado().ciclarPecaSobClique();
    expect(estado().sel).toBe('porta');
  });

  it('um clique novo na lista zera a pilha do Tab', () => {
    estado().set({ candidatosClique: ['porta', 'prat'], indiceClique: 1, sel: 'prat', pecasSel: ['prat'] });
    estado().selecionarPeca('base');
    expect(estado().candidatosClique).toEqual([]);
    expect(estado().indiceClique).toBe(0);
  });
});

describe('seleção múltipla com a família mudando', () => {
  it('excluir uma peça selecionada a tira da seleção e mantém a outra', () => {
    estado().selecionarPeca('latE');
    estado().selecionarPeca('latD', true);
    estado().executar('Excluir', (f) => {
      f.pecas = f.pecas.filter((p) => p.id !== 'latD');
      return null;
    });
    expect(estado().pecasSel).toEqual(['latE']);
    expect(estado().sel).toBe('latE');
  });

  it('isolar segue a seleção e cai ao desmarcar', () => {
    estado().selecionarPeca('latE');
    estado().set({ isolarPeca: 'latE' });
    estado().selecionarPeca('latD');
    expect(estado().isolarPeca).toBe('latD');
    estado().selecionarPeca(null);
    expect(estado().isolarPeca).toBeNull();
  });
});
