import { FAMILIA_ARMARIO, type Familia } from '@hestia/model';
import { beforeEach, describe, expect, it } from 'vitest';
import { useFamilia } from './familiaStore.ts';

/*
 * Hide do editor de famílias no estado: uma ou várias peças, "Ocultar outras", "Mostrar tudo" (HR) e o olho da árvore.
 * O estado é só de visualização: a família, o histórico e a lista de peças não mudam (o plano de corte lê a mesma lista).
 */

const clone = (): Familia => structuredClone(FAMILIA_ARMARIO);
const estado = () => useFamilia.getState();

beforeEach(() => {
  estado().novaFamilia(clone());
  estado().ocultar();
});

describe('ocultar peças no editor', () => {
  it('oculta uma peça da seleção sem tocar na família nem no histórico', () => {
    const antes = estado().familia();
    const versao = estado().versao;
    estado().selecionarPeca('latE');
    estado().ocultarPecas();
    expect(estado().pecasOcultas).toEqual(['latE']);
    expect(estado().pecasSel).toEqual([]);
    expect(estado().sel).toBeNull();
    expect(estado().familia()).toBe(antes);
    expect(estado().versao).toBe(versao);
  });

  it('oculta várias peças da seleção múltipla de uma vez', () => {
    estado().selecionarPeca('latE');
    estado().selecionarPeca('latD', true);
    estado().ocultarPecas();
    expect(estado().pecasOcultas).toEqual(['latE', 'latD']);
    expect(estado().pecasSel).toEqual([]);
  });

  it('Ocultar outras mantém a seleção e esconde todo o resto', () => {
    estado().selecionarPeca('latE');
    estado().selecionarPeca('base', true);
    estado().ocultarOutrasPecas();
    expect(estado().pecasSel).toEqual(['latE', 'base']);
    expect(estado().sel).toBe('base');
    const ocultas = estado().pecasOcultas;
    expect(ocultas).not.toContain('latE');
    expect(ocultas).not.toContain('base');
    expect(ocultas).toContain('latD');
    expect(ocultas).toContain('porta');
  });

  it('Mostrar tudo (HR) reexibe todas e desliga o isolar antigo', () => {
    estado().selecionarPeca('latE');
    estado().ocultarPecas();
    estado().set({ isolarPeca: 'latD' });
    estado().mostrarTodasPecas();
    expect(estado().pecasOcultas).toEqual([]);
    expect(estado().isolarPeca).toBeNull();
  });

  it('o olho da árvore alterna uma peça e a tira da seleção ao ocultar', () => {
    estado().selecionarPeca('latE');
    estado().alternarPecaOculta('latE');
    expect(estado().pecasOcultas).toEqual(['latE']);
    expect(estado().pecasSel).toEqual([]);
    estado().alternarPecaOculta('latE');
    expect(estado().pecasOcultas).toEqual([]);
  });

  it('excluir uma peça oculta a tira da lista, como a seleção é podada', () => {
    estado().ocultarPecas(['latD']);
    estado().executar('Excluir', (f) => {
      f.pecas = f.pecas.filter((p) => p.id !== 'latD');
      return null;
    });
    expect(estado().pecasOcultas).toEqual([]);
  });

  it('uma família nova começa sem peças ocultas', () => {
    estado().selecionarPeca('latE');
    estado().ocultarPecas();
    expect(estado().pecasOcultas).toEqual(['latE']);
    estado().novaFamilia(clone());
    expect(estado().pecasOcultas).toEqual([]);
  });
});
