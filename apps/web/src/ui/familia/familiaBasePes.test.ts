import { alterarEstruturaCaixaria, criarFamiliaCaixaria, definirMedidaFinal, type Familia } from '@hestia/model';
import { beforeEach, describe, expect, it } from 'vitest';
import { avisoAlturaPes, contagemDePes } from './familiaBasePes.ts';
import { useFamilia } from './familiaStore.ts';

/* Painel "Base do módulo" (ficha M-C1c): valores LITERAIS. Caixaria padrão 800 x 560, altura de pés 120 mm. */

const estado = () => useFamilia.getState();
const familia = (): Familia => estado().familia();

beforeEach(() => { estado().novaFamilia(criarFamiliaCaixaria()); });

describe('painel Base do módulo: edição com um passo de desfazer', () => {
  it('pés com altura 120 e lado 60 viram um passo; desfazer volta ao rodapé nenhum', () => {
    expect(estado().executar('Base do módulo', (f) => alterarEstruturaCaixaria(f, { rodape: { tipo: 'pes', altura: 120, pesLado: 60 } }))).toBeNull();
    expect(familia().caixaria?.rodape).toEqual({ tipo: 'pes', altura: 120, recuo: 50, pesLado: 60 });
    expect(estado().desfazer()).toBe(true);
    expect(familia().caixaria?.rodape).toEqual({ tipo: 'nenhum', altura: 0, recuo: 50 });
  });

  it('altura -5 é recusada: devolve o motivo e nada muda', () => {
    expect(estado().executar('Base do módulo', (f) => alterarEstruturaCaixaria(f, { rodape: { altura: -5 } }))).toBe('altura do rodapé inválida');
    expect(familia().caixaria?.rodape).toEqual({ tipo: 'nenhum', altura: 0, recuo: 50 });
  });
});

describe('avisoAlturaPes', () => {
  it('sem aviso em 100 e em 150', () => {
    expect(avisoAlturaPes(100)).toBeNull();
    expect(avisoAlturaPes(150)).toBeNull();
  });
  it('aviso com o texto exato fora da faixa de 100 a 150 mm', () => {
    expect(avisoAlturaPes(99)).toBe('fora da faixa regulável de 100 a 150 mm');
    expect(avisoAlturaPes(151)).toBe('fora da faixa regulável de 100 a 150 mm');
  });
});

describe('contagemDePes', () => {
  it('800 x 560 com pés: 4 pés', () => {
    expect(estado().executar('Base do módulo', (f) => alterarEstruturaCaixaria(f, { rodape: { tipo: 'pes', altura: 120 } }))).toBeNull();
    expect(contagemDePes(familia())).toBe(4);
  });
  it('após P = 600: 6 pés', () => {
    expect(estado().executar('Base do módulo', (f) => alterarEstruturaCaixaria(f, { rodape: { tipo: 'pes', altura: 120 } }))).toBeNull();
    expect(estado().executar('Medidas finais', (f) => definirMedidaFinal(f, 'P', 600))).toBeNull();
    expect(contagemDePes(familia())).toBe(6);
  });
  it('sem rodape pes: 0 pés', () => {
    expect(contagemDePes(familia())).toBe(0);
  });
});
