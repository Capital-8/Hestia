import { FAMILIA_ARMARIO, adicionarCorpo, criarCorpoPadrao, type Familia } from '@hestia/model';
import { resolverFamilia } from '@hestia/engine';
import { describe, expect, it } from 'vitest';
import { CorposNaCena } from './visualizadorCorpos.ts';

describe('fantasma do corpo vazio', () => {
  const f: Familia = structuredClone(FAMILIA_ARMARIO);
  adicionarCorpo(f, criarCorpoPadrao('extrusao', 'cheio', { movel: true }));
  adicionarCorpo(f, { ...criarCorpoPadrao('extrusao', 'furo', { movel: true }), vazio: true });
  const corpos = resolverFamilia(f).corpos!.filter((c) => c.id === 'cheio' || c.id === 'furo');

  const visiveis = (semFantasmas: boolean): boolean[] => {
    const cena = new CorposNaCena();
    cena.semFantasmas = semFantasmas;
    cena.definir(corpos, {}, 1, 'fino');
    const depois = cena.grupo.children.map((o) => o.visible);
    cena.definirDetalhe('fino');
    expect(cena.grupo.children.map((o) => o.visible)).toEqual(depois);
    return depois;
  };

  it('o editor desenha o fantasma; a foto do móvel não, nem depois de trocar o detalhe', () => {
    expect(corpos.map((c) => c.vazio === true)).toEqual([false, true]);
    // Sem recorte possível (os dois iguais), só a visibilidade do vazio muda.
    expect(visiveis(false).every(Boolean)).toBe(true);
    expect(visiveis(true).filter(Boolean).length).toBe(visiveis(false).length - 1);
  });
});
