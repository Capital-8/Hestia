import { describe, expect, it } from 'vitest';
import { criarFamiliaCaixaria } from '@hestia/model';
import { useFamilia } from './familiaStore.ts';

describe('abrir no criador um móvel salvo antes', () => {
  it('não troca a borda com fita enquanto nada é editado', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    for (const p of f.pecas) if (p.fita !== undefined) p.fita = { n: 'fita_pvc' };
    const antes = structuredClone(f);
    useFamilia.getState().novaFamilia(f);
    useFamilia.getState().set({ sel: 'cx_latE', modo3d: 'selecionar' });
    useFamilia.getState().set({ vaoSel: 'raiz' });
    expect(useFamilia.getState().familia()).toEqual(antes);
  });
});
