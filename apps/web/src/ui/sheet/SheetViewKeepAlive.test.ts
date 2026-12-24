import { describe, expect, it } from 'vitest';
import { atualizarLruPranchas } from './SheetViewKeepAlive.tsx';

describe('SheetViewKeepAlive: LRU de pranchas montadas', () => {
  const validos = new Set(['sh_1', 'sh_2', 'sh_3']);

  it('mantem no maximo 2 pranchas em ordem LRU', () => {
    let st = atualizarLruPranchas({ geracao: 1, ids: [] }, 'sh_1', 1, validos);
    expect(st.ids).toEqual(['sh_1']);
    st = atualizarLruPranchas(st, 'sh_2', 1, validos);
    expect(st.ids).toEqual(['sh_1', 'sh_2']);
    st = atualizarLruPranchas(st, 'sh_3', 1, validos);
    expect(st.ids).toEqual(['sh_2', 'sh_3']);
    // Visitar sh_2 promove para o fim sem remover sh_3.
    st = atualizarLruPranchas(st, 'sh_2', 1, validos);
    expect(st.ids).toEqual(['sh_3', 'sh_2']);
  });

  it('limpa todas as pranchas ao trocar de projeto (geracaoDoProjeto)', () => {
    const st1 = atualizarLruPranchas({ geracao: 1, ids: ['sh_1', 'sh_2'] }, 'sh_1', 1, validos);
    expect(st1.ids.length).toBe(2);
    const st2 = atualizarLruPranchas(st1, null, 2, validos);
    expect(st2).toEqual({ geracao: 2, ids: [] });
  });

  it('remove pranchas excluidas do projeto', () => {
    const st = atualizarLruPranchas({ geracao: 1, ids: ['sh_1', 'sh_2'] }, null, 1, new Set(['sh_2']));
    expect(st.ids).toEqual(['sh_2']);
  });
});
