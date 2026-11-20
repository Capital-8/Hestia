import { criarFamiliaCaixaria, definirMedidaFinal, usarPreviaComoPadrao } from '@hestia/model';
import { beforeEach, describe, expect, it } from 'vitest';
import { useFamilia } from './familiaStore.ts';

const estado = () => useFamilia.getState();
const padraoL = (): unknown => estado().familia().parametros.find((p) => p.id === 'L')!.padrao;

beforeEach(() => { estado().novaFamilia(criarFamiliaCaixaria()); estado().ocultar(); });

describe('medidas finais no store', () => {
  it('edição é um passo de desfazer', () => {
    expect(estado().executar('Medidas finais', (f) => definirMedidaFinal(f, 'L', 1200))).toBeNull();
    expect(padraoL()).toBe(1200);
    expect(estado().historico.podeDesfazer).toBe(true);
    estado().desfazer();
    expect(padraoL()).toBe(800);
  });
  it('recusa devolve o motivo e não cria passo', () => {
    expect(estado().executar('Medidas finais', (f) => definirMedidaFinal(f, 'L', 20))).toBe('a medida precisa estar entre 50 e 10000 mm');
    expect(estado().historico.podeDesfazer).toBe(false);
    expect(padraoL()).toBe(800);
  });
  it('prévia vira padrão num passo', () => {
    estado().set({ valores: { L: 1000 } });
    expect(estado().executar('Medidas finais', (f) => usarPreviaComoPadrao(f, estado().valores))).toBeNull();
    expect(padraoL()).toBe(1000);
  });
});
