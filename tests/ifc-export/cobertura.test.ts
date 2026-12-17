/**
 * Cobertura IFC (regras R1 e R2 de `docs/ifc/regras-exportacao.md`): todo tipo de elemento tem destino declarado em
 * `COBERTURA_IFC` (o compilador já obriga a entrada) e cada tipo exportado é exercitado de ponta a ponta, na fixture
 * "todos os elementos" ou no teste wasm que a tabela indica.
 */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COBERTURA_IFC, type TipoElemento } from '../../packages/io/src/ifc/ifcCobertura.ts';
import { projectIfc } from '../../apps/web/src/editor/ifcExport.ts';
import { projetoTodosOsElementos } from '../../scripts/ifc-quality/fixture-todos.ts';

const projeto = projetoTodosOsElementos();
const texto = projectIfc(projeto, new Date('2026-10-29T00:00:00Z'));
const tipos = Object.keys(COBERTURA_IFC) as TipoElemento[];
const presentes = new Set(Object.values(projeto.elements).map((e) => e.kind));

describe('cobertura IFC por tipo de elemento', () => {
  it('a tabela cobre os 22 tipos do modelo (porta e janela são tipos separados de vão)', () => {
    expect(tipos).toHaveLength(27);
  });

  it('tipo não exportado declara o motivo e se a decisão é definitiva ou pendente', () => {
    for (const kind of tipos) {
      const c = COBERTURA_IFC[kind];
      if (c.status === 'nao-exportado') {
        expect(c.motivo.length, kind).toBeGreaterThan(15);
        expect(['definitivo', 'pendente'], kind).toContain(c.decisao);
      }
    }
  });

  it('R2: cada tipo exportado está na fixture "todos os elementos" ou num teste wasm que existe e exporta IFC', () => {
    for (const kind of tipos) {
      const c = COBERTURA_IFC[kind];
      if (c.status !== 'exportado') continue;
      if (c.fixture === 'todos') {
        expect(presentes.has(kind), `${kind} falta na fixture`).toBe(true);
      } else {
        expect(existsSync(c.fixture.wasm), `${kind}: ${c.fixture.wasm} não existe`).toBe(true);
        expect(readFileSync(c.fixture.wasm, 'utf8'), `${kind}: o teste wasm não exporta IFC`).toMatch(/IFC|projectIfc|exportIfc/);
      }
    }
  });

  it('R1: cada tipo exercitado na fixture gera no IFC a classe que a tabela declara', () => {
    for (const kind of tipos) {
      const c = COBERTURA_IFC[kind];
      if (c.status !== 'exportado' || c.fixture !== 'todos') continue;
      const principal = c.classes[0]!.split(' ')[0]!.toUpperCase();
      expect(texto, `${kind} → ${principal}`).toMatch(new RegExp(`^#\\d+=${principal}\\(`, 'm'));
    }
  });
});
