import { familiaDaBiblioteca } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { resolverFamilia } from './resolver.ts';

/*
 * Espelho interno com janelas por módulo (quadro de distribuição, padrão `espelhoInterno` ligado): com a porta aberta o
 * espelho fica fechado sobre os módulos, e só as alavancas aparecem pelas janelas. Desligado, volta o espelho sólido.
 * Também mede o custo: 20 quadros resolvidos de uma vez não podem ficar lentos.
 */

const QUADRO = 'fam_quadro_distribuicao_eletrico';
const f = (): ReturnType<typeof familiaDaBiblioteca> => familiaDaBiblioteca(QUADRO);

describe('quadro: espelho com janelas por módulo', () => {
  it('por padrão, com interior visível e espelho fechado, há duas faixas por posição DIN (acima e abaixo da janela)', () => {
    const r = resolverFamilia(f()!, { tipoId: 'dn20', valores: { mostrarInterior: true, modulosDIN: 12 } });
    expect(r.erros).toEqual([]);
    const corpos = r.corpos ?? [];
    expect(corpos.filter((c) => c.id === 'espelhoJanelaTopo')).toHaveLength(12);
    expect(corpos.filter((c) => c.id === 'espelhoJanelaBase')).toHaveLength(12);
    expect(corpos.some((c) => c.id === 'espelhoRecortes')).toBe(false);
  });

  it('com espelhoInterno desligado, usa o espelho sólido articulado e não há janelas', () => {
    const r = resolverFamilia(f()!, { tipoId: 'dn20', valores: { mostrarInterior: true, modulosDIN: 12, espelhoInterno: false } });
    expect(r.erros).toEqual([]);
    const corpos = r.corpos ?? [];
    expect(corpos.some((c) => c.id === 'espelhoRecortes')).toBe(true);
    expect(corpos.some((c) => c.id.startsWith('espelhoJanela'))).toBe(false);
  });

  it('com o espelho aberto (anguloEspelho > 0) a peça sólida articula e as janelas somem', () => {
    const r = resolverFamilia(f()!, { tipoId: 'dn20', valores: { mostrarInterior: true, modulosDIN: 12, anguloEspelho: 45 } });
    expect(r.erros).toEqual([]);
    const corpos = r.corpos ?? [];
    expect(corpos.some((c) => c.id === 'espelhoRecortes')).toBe(true);
    expect(corpos.some((c) => c.id.startsWith('espelhoJanela'))).toBe(false);
  });

  it('desempenho: 20 quadros de 54 módulos resolvem em menos de 3 s somados', () => {
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) {
      const r = resolverFamilia(f()!, { tipoId: 'dn20', valores: { mostrarInterior: true, modulosDIN: 54, L: 380, A: 460 } });
      expect(r.erros).toEqual([]);
    }
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(3000);
  });
});
