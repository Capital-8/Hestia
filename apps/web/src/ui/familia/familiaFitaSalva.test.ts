import { describe, expect, it } from 'vitest';
import { alterarEstruturaCaixaria, criarFamiliaCaixaria } from '@hestia/model';
import { useFamilia } from './familiaStore.ts';

describe('abrir no criador um móvel salvo antes', () => {
  it('não troca a borda com fita enquanto nada é editado', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    expect(alterarEstruturaCaixaria(f, { estrutura: 'sem_topo', rodape: { tipo: 'recuado', altura: 100, recuo: 50 } })).toBeNull();
    for (const p of f.pecas) {
      if (p.id === 'cx_trF') delete p.fita;
      else if (p.fita !== undefined || p.id === 'cx_rodape') p.fita = { n: 'fita_pvc' };
    }
    const antes = structuredClone(f);
    useFamilia.getState().novaFamilia(f);
    useFamilia.getState().set({ sel: 'cx_latE', modo3d: 'selecionar' });
    useFamilia.getState().set({ vaoSel: 'raiz' });
    expect(useFamilia.getState().familia()).toEqual(antes);
  });
});
