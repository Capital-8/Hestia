import { criarFamiliaCaixaria, definirMedidaFinal } from '@hestia/model';
import { beforeEach, describe, expect, it } from 'vitest';
import { useFamilia } from './familiaStore.ts';

const estado = () => useFamilia.getState();
const padraoL = (): unknown => estado().familia().parametros.find((p) => p.id === 'L')!.padrao;

beforeEach(() => { estado().novaFamilia(criarFamiliaCaixaria()); estado().ocultar(); });

describe('prévia e medida final no store', () => {
  it('a medida final grava o padrão de L (800 -> 1200)', () => {
    expect(estado().executar('Medidas finais', (f) => definirMedidaFinal(f, 'L', 1200))).toBeNull();
    expect(padraoL()).toBe(1200);
  });
  it('abrir uma família limpa os valores de L, A e P da prévia antiga', () => {
    estado().set({ valores: { L: 900, A: 700, P: 500 } });
    estado().novaFamilia(criarFamiliaCaixaria());
    expect(estado().valores.L).toBeUndefined();
    expect(estado().valores.A).toBeUndefined();
    expect(estado().valores.P).toBeUndefined();
  });
});
