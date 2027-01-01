import { familiaDaBiblioteca, type Valor } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { malhaDosCorpos } from './corposMalha.ts';
import { resolverFamilia } from './resolver.ts';

const F = familiaDaBiblioteca('fam_padrao_entrada_energia')!;
const resolver = (tipoId: string, valores: Record<string, Valor> = {}) => resolverFamilia(F, { tipoId, valores, biblioteca: familiaDaBiblioteca });

describe('padrão de entrada de energia no motor', () => {
  it('a caixa dos corpos bate com a medida nominal', () => {
    const mono = resolver('mono', { ramal: false }).caixaCorpos!;
    expect(mono.max[0] - mono.min[0]).toBeCloseTo(0.365, 3);
    expect(mono.max[2]).toBeCloseTo(5.7, 3);
    expect(mono.min[2]).toBeCloseTo(0, 3);
    // Poste de 211 mm no solo mais a mureta de 600 mm.
    const mureta = resolver('tri_mureta', { ramal: false }).caixaCorpos!;
    expect(mureta.max[0] - mureta.min[0]).toBeCloseTo(0.812, 2);
    expect(mureta.max[2]).toBeCloseTo(5.7, 3);
  });

  it('a parte enterrada desce até o pé da haste de 2,40 m e fica desligada por padrão', () => {
    expect(resolver('mono', { enterrado: true }).caixaCorpos!.min[2]).toBeCloseTo(-2.68, 2);
  });

  for (const tipo of F.tipos) {
    it(`${tipo.id}: resolve com malha nas duas montagens, nas duas saídas e nos extremos`, () => {
      const extremos = F.parametros.flatMap((p): Record<string, Valor>[] => (
        p.formula !== undefined || p.id === 'fases' ? [] : p.min !== undefined && p.max !== undefined ? [{ [p.id]: p.min }, { [p.id]: p.max }] : (p.opcoes ?? []).map((o) => ({ [p.id]: o.valor }))
      ));
      expect(resolver(tipo.id).corpos.length).toBeLessThan(90);
      for (const montagem of ['poste', 'mureta']) {
        for (const v of [{}, { saida: 'aerea', enterrado: true }, { saida: 'subterranea', enterrado: true, ramal: false }, ...extremos]) {
          const r = resolver(tipo.id, { montagem, ...v });
          const caso = JSON.stringify({ montagem, ...v });
          expect(r.erros, caso).toEqual([]);
          const m = malhaDosCorpos(r.corpos, { semCortes: true });
          expect(m.erros, caso).toEqual([]);
          expect(m.solidas.indices.length / 3, caso).toBeLessThan(50_000);
          expect(r.corpos.length, caso).toBeLessThan(200);
        }
      }
    }, 60_000);
  }

  it('o concreto e a mureta abrem o nicho em volta da caixa, sem furo entre corpos (o criador não edita corpo com `furar`)', () => {
    expect(F.corpos!.filter((c) => c.furar !== undefined)).toEqual([]);
    for (const [tipo, id] of [['tri', 'kitCaixa'], ['tri_mureta', 'muretaCaixa']] as const) {
      const r = resolver(tipo);
      const xCx = r.env.xCx as number;
      const fundo = (r.env.Pc as number) - 14.5;
      const { positions: p } = malhaDosCorpos(r.corpos.filter((c) => c.id === id)).solidas;
      const noFundo = Array.from({ length: p.length / 3 }, (_, k) => [p[k * 3]! * 1000, p[k * 3 + 1]! * 1000] as const).filter(([, y]) => Math.abs(y - fundo) < 0.01);
      expect(Math.min(...noFundo.map(([x]) => x)), tipo).toBeCloseTo(xCx - 0.5, 1);
      expect(Math.max(...noFundo.map(([x]) => x)), tipo).toBeCloseTo(xCx + 260.5, 1);
    }
  });
});
