import { ativarFrentesPorArea, criarFamiliaCaixaria, garantirCaixaria } from '@hestia/model';
import { beforeEach, describe, expect, it } from 'vitest';
import { gravarFolgaFrentes } from './frentesEscrita.ts';
import { useFamilia } from './familiaStore.ts';
import { valorDaFolha } from './frentesTela.ts';

const estado = () => useFamilia.getState();
const folgaAtual = (): number => valorDaFolha(estado().familia().caixaria?.frentes?.folga);

beforeEach(() => {
  const base = criarFamiliaCaixaria();
  expect(ativarFrentesPorArea(garantirCaixaria(base), { L: 800, A: 720 })).toBeNull();
  estado().novaFamilia(base);
});

describe('folga entre frentes na família', () => {
  it('definir folga 4 grava 4; desfazer volta a 2', () => {
    expect(folgaAtual()).toBe(2);
    expect(gravarFolgaFrentes(4)).toBeNull();
    expect(estado().familia().caixaria?.frentes?.folga).toBe(4);
    expect(estado().historico.rotuloDesfazer).toBe('Alterar folga das frentes');
    expect(estado().desfazer()).toBe(true);
    expect(folgaAtual()).toBe(2);
  });

  it('valor fora de 0 a 10 é recusado e nada muda', () => {
    expect(gravarFolgaFrentes(11)).toBe('folga inválida');
    expect(estado().familia().caixaria?.frentes?.folga).toBeUndefined();
    expect(estado().historico.podeDesfazer).toBe(false);
  });
});
