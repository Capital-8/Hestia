import { describe, expect, it } from 'vitest';
import type { Familia, Parametro } from '../tipos.ts';
import { GERADORES_MOVEIS } from './geradores.ts';
import { FAMILIA_GERADOR_SOFA, FAMILIA_GERADOR_POLTRONA } from './geradoresSofa.ts';
import { FAMILIA_GERADOR_CAMA } from './geradoresCama.ts';
import { FAMILIA_GERADOR_CADEIRA, FAMILIA_GERADOR_BANQUETA } from './geradoresCadeira.ts';
import { FAMILIA_GERADOR_MESA } from './geradoresMesa.ts';
import { validarFamilia } from '../validar.ts';

/*
 * Opções dos geradores paramétricos de móveis (0.2.9): cada opção pedida na ficha existe, cada tipo usa parâmetros e
 * valores válidos e as peças de madeira seguem o parâmetro de veio. Referências literais, sem calcular pelo código.
 */

const valoresDe = (p: Parametro): string[] => (p.opcoes ?? []).map((o) => String(o.valor));

function parametro(f: Familia, id: string): Parametro {
  const p = f.parametros.find((x) => x.id === id);
  if (p === undefined) throw new Error(`${f.id} não tem o parâmetro ${id}`);
  return p;
}

const MADEIRA: ReadonlyArray<readonly [Familia, string]> = [
  [FAMILIA_GERADOR_CAMA, 'cabeceiraMadeira'],
  [FAMILIA_GERADOR_CADEIRA, 'assentoMadeira'],
  [FAMILIA_GERADOR_MESA, 'tampoRet'],
];

describe('opções pedidas pelos geradores', () => {
  it('sofá e poltrona: lugares, chaise, braço, encosto, assento, pés, costura e almofadas', () => {
    const f = FAMILIA_GERADOR_SOFA;
    expect(valoresDe(parametro(f, 'lugares'))).toEqual([]);
    expect(parametro(f, 'lugares').min).toBe(1);
    expect(parametro(f, 'lugares').max).toBe(4);
    expect(valoresDe(parametro(f, 'chaise'))).toEqual(['nenhuma', 'esquerda', 'direita']);
    expect(valoresDe(parametro(f, 'braco'))).toEqual(['reto', 'curvo', 'fino', 'largo', 'sem']);
    expect(valoresDe(parametro(f, 'encosto'))).toEqual(['alto', 'baixo', 'almofadas']);
    expect(valoresDe(parametro(f, 'assento'))).toEqual(['unico', 'dividido']);
    expect(valoresDe(parametro(f, 'pes'))).toEqual(['palito', 'quadrado', 'embutido', 'base']);
    expect(valoresDe(parametro(f, 'costura'))).toEqual(['nenhuma', 'vivo', 'capitone']);
    expect(parametro(f, 'almofadas').tipo).toBe('booleano');
    expect(parametro(FAMILIA_GERADOR_POLTRONA, 'lugares').max).toBe(1);
  });

  it('cama: tamanhos nos tipos e cabeceira, baú e pés nas opções', () => {
    const f = FAMILIA_GERADOR_CAMA;
    expect(f.tipos.map((t) => t.id)).toEqual(['solteiro', 'casal', 'queen', 'king', 'casal_bau', 'queen_capitone']);
    expect(valoresDe(parametro(f, 'cabeceira'))).toEqual(['estofada', 'madeira', 'capitone']);
    expect(valoresDe(parametro(f, 'pes'))).toEqual(['palito', 'quadrado', 'embutido']);
    expect(parametro(f, 'bau').tipo).toBe('booleano');
  });

  it('cadeira e banqueta: assento, encosto, pernas e braços', () => {
    const c = FAMILIA_GERADOR_CADEIRA;
    expect(valoresDe(parametro(c, 'assento'))).toEqual(['madeira', 'estofado']);
    expect(valoresDe(parametro(c, 'encosto'))).toEqual(['reto', 'curvo', 'vazado']);
    expect(valoresDe(parametro(c, 'pernas'))).toEqual(['retas', 'torneadas', 'emX']);
    expect(parametro(c, 'bracos').tipo).toBe('booleano');
    const b = FAMILIA_GERADOR_BANQUETA;
    expect(valoresDe(parametro(b, 'pernas'))).toEqual(['retas', 'torneadas', 'emX']);
    expect(b.parametros.some((p) => p.id === 'encosto')).toBe(false);
    expect(b.parametros.some((p) => p.id === 'bracos')).toBe(false);
  });

  it('mesa: tampo, borda, pernas e posição', () => {
    const f = FAMILIA_GERADOR_MESA;
    expect(valoresDe(parametro(f, 'formato'))).toEqual(['retangular', 'redondo', 'oval']);
    expect(valoresDe(parametro(f, 'borda'))).toEqual(['reta', 'arredondada', 'chanfrada']);
    expect(valoresDe(parametro(f, 'pernas'))).toEqual(['retas', 'torneadas', 'metal']);
    expect(valoresDe(parametro(f, 'posicao'))).toEqual(['canto', 'recuada', 'central']);
    expect(f.tipos.some((t) => t.id === 'mesa_redonda')).toBe(true);
    expect(f.tipos.some((t) => t.id === 'mesa_oval')).toBe(true);
  });

  it('todo tipo usa parâmetros existentes, com valores da faixa e opção conhecida', () => {
    for (const f of GERADORES_MOVEIS) {
      const porId = new Map(f.parametros.map((p) => [p.id, p]));
      for (const t of f.tipos) {
        for (const [id, valor] of Object.entries(t.valores)) {
          const p = porId.get(id);
          expect(p, `${f.id}/${t.id}: parâmetro ${id}`).toBeDefined();
          if (p === undefined) continue;
          if (p.tipo === 'enum' || p.tipo === 'chapa') expect(valoresDe(p), `${f.id}/${t.id}: ${id}=${String(valor)}`).toContain(valor);
          if (p.tipo === 'numero' || p.tipo === 'comprimento' || p.tipo === 'inteiro' || p.tipo === 'angulo') {
            expect(typeof valor).toBe('number');
            expect(valor as number).toBeGreaterThanOrEqual(p.min ?? -Infinity);
            expect(valor as number).toBeLessThanOrEqual(p.max ?? Infinity);
          }
          if (p.tipo === 'booleano') expect(typeof valor).toBe('boolean');
        }
      }
    }
  });

  it('peças de madeira leem o veio do parâmetro e a família declara o parâmetro', () => {
    for (const [f, pecaId] of MADEIRA) {
      const peca = f.pecas.find((p) => p.id === pecaId);
      expect(peca, `${f.id}/${pecaId}`).toBeDefined();
      expect(peca?.veioParametro).toBe('veio');
      expect(valoresDe(parametro(f, 'veio'))).toEqual(['a', 'b', 'livre']);
    }
    // O sofá é estofado: não anuncia uma direção de veio que não muda nada.
    expect(FAMILIA_GERADOR_SOFA.parametros.some((p) => p.id === 'veio')).toBe(false);
    expect(FAMILIA_GERADOR_POLTRONA.pecas.some((p) => p.veioParametro !== undefined)).toBe(false);
  });

  it('as opções continuam válidas e as alças apontam para parâmetros da faixa', () => {
    for (const f of GERADORES_MOVEIS) {
      expect(validarFamilia(f).filter((p) => p.nivel === 'erro'), f.id).toEqual([]);
      for (const a of f.alcas ?? []) {
        const p = parametro(f, a.parametro);
        expect(['numero', 'comprimento', 'inteiro', 'angulo'], `${f.id}/${a.id}`).toContain(p.tipo);
        expect(p.formula).toBeUndefined();
        expect(a.ganho).toBeGreaterThan(0);
      }
    }
  });

  it('o botão de refazer estofado tem receita em todas as almofadas dos geradores', () => {
    for (const f of GERADORES_MOVEIS) {
      for (const c of f.corpos ?? []) {
        if (c.forma.tipo !== 'malha') continue;
        expect(c.estofado, `${f.id}/${c.id}`).toBeDefined();
        expect(c.estofado?.fofo.length).toBeGreaterThan(0);
      }
    }
  });
});
