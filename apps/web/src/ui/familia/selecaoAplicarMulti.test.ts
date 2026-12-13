import { describe, expect, it } from 'vitest';
import { aplicarDecisaoSelecao, type PatchSelecao } from './selecaoAplicar.ts';

function acoes() {
  const chamadas: Array<{ id: string | null; somar: boolean | undefined }> = [];
  let patch: PatchSelecao | null = null;
  return {
    chamadas,
    patch: () => patch,
    a: {
      selecionarPeca: (id: string | null, somar?: boolean) => chamadas.push({ id, somar }),
      selecionarAninhado: () => undefined,
      set: (p: PatchSelecao) => { patch = p; },
    },
  };
}

describe('decisão de seleção passa o modificador para a seleção múltipla', () => {
  it('Shift/Ctrl na peça própria soma em vez de trocar a seleção', () => {
    const x = acoes();
    aplicarDecisaoSelecao(x.a, { tipo: 'peca', id: 'latE', parteId: null }, { id: 'latE' }, true, null);
    expect(x.chamadas).toEqual([{ id: 'latE', somar: true }]);
  });

  it('clique sem modificador troca a seleção', () => {
    const x = acoes();
    aplicarDecisaoSelecao(x.a, { tipo: 'peca', id: 'latE', parteId: null }, { id: 'latE' }, false, null);
    expect(x.chamadas).toEqual([{ id: 'latE', somar: false }]);
  });
});
