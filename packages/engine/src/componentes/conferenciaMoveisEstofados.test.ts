import { familiaDaBiblioteca, GERADORES_MOVEIS, type Familia, type Valor } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { diagnosticoDeGeometria } from './alertaGeometria.ts';
import { conferirFamilia } from './conferenciaFamilia.ts';
import { resolverFamilia } from './resolver.ts';

/*
 * Conferência dos móveis prontos de estofado/assento (ficha F10 / D23): cadeira, banqueta, sofá e poltrona abrem sem
 * avisos falsos de atravessamento nas peças que se encaixam (pernas/travessas/braços). A conferência usa o sólido real
 * das peças com contorno/inclinação e aceita o encaixe de ponta em peça maciça esbelta.
 */

const biblioteca = (id: string): Familia | undefined => familiaDaBiblioteca(id);

function conferir(id: string, tipoId?: string, valores: Record<string, Valor> = {}) {
  const familia = familiaDaBiblioteca(id)!;
  const r = resolverFamilia(familia, { ...(tipoId === undefined ? {} : { tipoId }), valores, biblioteca });
  return {
    familia,
    env: r.env,
    pecas: r.pecas,
    resultado: conferirFamilia({ familia, pecas: r.pecas, env: r.env, errosResolucao: r.erros }),
  };
}

describe('conferência: móveis prontos de estofado/assento sem avisos falsos', () => {
  it('cadeira pronta abre sem avisos falsos de perna, travessa, assento ou braço', () => {
    const f = familiaDaBiblioteca('fam_gerador_cadeira')!;
    for (const tipo of f.tipos) {
      const r = conferir(f.id, tipo.id);
      expect(r.resultado.achados, `cadeira ${tipo.id}`).toEqual([]);
    }
    // Combinações do relatório (estofado, pernas torneadas/em X, braços e encosto curvo).
    for (const valores of [
      { assento: 'estofado' },
      { pernas: 'torneadas' },
      { pernas: 'emX' },
      { bracos: true },
      { bracos: true, assento: 'estofado' },
      { encosto: 'curvo' },
      { encosto: 'vazado' },
    ] as Array<Record<string, Valor>>) {
      const r = conferir(f.id, f.tipoPadrao, valores);
      expect(r.resultado.achados, `cadeira ${JSON.stringify(valores)}`).toEqual([]);
    }
  });

  it('banqueta pronta abre sem avisos falsos (16 → 0)', () => {
    const f = familiaDaBiblioteca('fam_gerador_banqueta')!;
    for (const tipo of f.tipos) {
      const r = conferir(f.id, tipo.id);
      expect(r.resultado.achados, `banqueta ${tipo.id}`).toEqual([]);
    }
    for (const valores of [{ pernas: 'torneadas' }, { pernas: 'emX' }, { assento: 'estofado' }] as Array<Record<string, Valor>>) {
      const r = conferir(f.id, f.tipoPadrao, valores);
      expect(r.resultado.achados, `banqueta ${JSON.stringify(valores)}`).toEqual([]);
    }
  });

  it('sofá e poltrona prontos abrem sem avisos falsos de base × braço (2 → 0)', () => {
    for (const id of ['fam_gerador_sofa', 'fam_gerador_poltrona'] as const) {
      const f = familiaDaBiblioteca(id)!;
      for (const tipo of f.tipos) {
        const r = conferir(f.id, tipo.id);
        expect(r.resultado.achados, `${id} ${tipo.id}`).toEqual([]);
      }
      // Chaise à esquerda/direita e braço sem, fino, largo ou curvo.
      for (const valores of [
        { chaise: 'esquerda' },
        { chaise: 'direita' },
        { braco: 'sem' },
        { braco: 'fino' },
        { braco: 'largo' },
        { braco: 'curvo' },
      ] as Array<Record<string, Valor>>) {
        const r = conferir(f.id, f.tipoPadrao, valores);
        expect(r.resultado.achados, `${id} ${JSON.stringify(valores)}`).toEqual([]);
      }
    }
  });

  it('todos os geradores prontos abrem com zero achados em todos os tipos', () => {
    for (const f of GERADORES_MOVEIS) {
      for (const tipo of f.tipos) {
        const r = conferir(f.id, tipo.id);
        expect(r.resultado.total, `${f.id}/${tipo.id}`).toBe(0);
      }
    }
  });

  it('atravessamento real entre perna e travessa, acima do encaixe, continua acusado', () => {
    const { familia, pecas, env } = conferir('fam_gerador_cadeira', 'cadeira_jantar');
    const travessa = pecas.find((p) => p.id === 'travessaF')!;
    const deslocada = { ...travessa, origem: [travessa.origem[0] - 0.06, travessa.origem[1], travessa.origem[2]] as [number, number, number] };
    const alteradas = pecas.map((p) => (p.id === 'travessaF' ? deslocada : p));
    const problemas = diagnosticoDeGeometria(alteradas, env).problemas.filter((p) => p.tipo === 'atravessa');
    expect(problemas.some((p) => p.ids.includes('perna1') && p.ids.includes('travessaF'))).toBe(true);
    expect(problemas.find((p) => p.ids.includes('perna1') && p.ids.includes('travessaF'))!.mm).toBeGreaterThan(20);
    expect(familia.id).toBe('fam_gerador_cadeira');
  });
});
