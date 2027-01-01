import { criarFamiliaCaixaria, definirMaterialDaFuncao, preencherVao } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { useFamilia } from './familiaStore.ts';

describe('abrir no criador um móvel salvo sem chapa nas portas e no fundo', () => {
  it('não muda ao abrir e selecionar; ganha as chapas na primeira edição e perde ao desfazer', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    expect(preencherVao(f, 'raiz', { tipo: 'porta', estilo: 'giro_2', montagem: 'sobreposta' })).toBeNull();
    for (const p of f.pecas) delete p.chapa;
    const antes = structuredClone(f);
    useFamilia.getState().novaFamilia(f);
    useFamilia.getState().set({ sel: 'cx_latE', modo3d: 'selecionar' });
    useFamilia.getState().set({ vaoSel: 'raiz' });
    expect(useFamilia.getState().familia()).toEqual(antes);

    expect(useFamilia.getState().executar('cor', (r) => definirMaterialDaFuncao(r, 'frente', 'comp_branco'))).toBeNull();
    const chapas = (): (string | undefined)[] =>
      useFamilia.getState().familia().pecas.filter((p) => p.papel === 'porta' || p.papel === 'fundo').map((p) => p.chapa);
    expect(chapas()).toEqual(['mdf6', 'mdf18', 'mdf18']);
    useFamilia.getState().desfazer();
    expect(chapas()).toEqual([undefined, undefined, undefined]);
  });
});
