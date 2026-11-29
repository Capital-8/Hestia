import { describe, expect, it } from 'vitest';
import { criarFamiliaCaixaria, dividirVaoEmIguais } from './caixaria.ts';
import { ativarFrentesPorArea, definirFrente } from './frentesModulo.ts';
import { gavetasSemCaixaEmFrentes } from './frentesAviso.ts';
import { preencherVao } from './caixariaEstrutura.ts';

describe('aviso de gaveta no sistema de frentes', () => {
  it('sem frentes: 0 (a gaveta por espaço tem caixa e corrediça)', () => {
    const f = criarFamiliaCaixaria();
    preencherVao(f, 'raiz', { tipo: 'gavetas', quantidade: 3, montagem: 'sobreposta' });
    expect(gavetasSemCaixaEmFrentes(f.caixaria)).toBe(0);
    expect(f.ferragens.some((g) => g.nome.toLowerCase().includes('corrediça'))).toBe(true);
  });

  it('com frentes: conta as gavetas de frente, que não geram caixa nem corrediça', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720 });
    dividirVaoEmIguais(f, 'raiz', 'z', 2);
    expect(ativarFrentesPorArea(f.caixaria!, { L: 800, A: 720 })).toBeNull();
    const [a, b] = f.caixaria!.frentes!.frentes;
    expect(definirFrente(f.caixaria!, { ...a!, tipo: 'gavetas', quantidade: 2 }, 1, 3)).toBeNull();
    expect(definirFrente(f.caixaria!, { ...b!, tipo: 'gavetas' }, 1, 3)).toBeNull();
    expect(gavetasSemCaixaEmFrentes(f.caixaria)).toBe(5);
  });

  it('frente de porta não conta', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720 });
    ativarFrentesPorArea(f.caixaria!, { L: 800, A: 720 });
    const [a] = f.caixaria!.frentes!.frentes;
    definirFrente(f.caixaria!, { ...a!, tipo: 'porta', folhas: 1 }, 1, 1);
    expect(gavetasSemCaixaEmFrentes(f.caixaria)).toBe(0);
  });
});
