import { describe, expect, it } from 'vitest';
import { createActionRegistry, type ActionContext, type ProjectSnapshot } from '@hestia/action-api';
import { createEmptyProject } from '@hestia/model';
import { fluxoActions, proporFluxo, type PropostaFluxograma } from './fluxoPropor.ts';

const registry = createActionRegistry(fluxoActions);

async function rodar(programa: Record<string, unknown>, lang: 'pt' | 'en' = 'pt'): Promise<PropostaFluxograma> {
  const p = createEmptyProject('teste-fluxo', lang);
  let seq = 0;
  const ctx: ActionContext = {
    sessionId: 'teste',
    pluginId: null,
    rev: 1,
    read: () => structuredClone(p) as unknown as ProjectSnapshot,
    newId: (prefix) => `${prefix}_${++seq}`,
  };
  const saida = await registry.run('fluxo.propor', { programa }, ctx);
  expect(saida.commands).toBeUndefined();
  return saida.result as unknown as PropostaFluxograma;
}

describe('ação fluxo.propor', () => {
  it('é somente leitura e devolve grafo, setores, entrada e nenhum conflito para casa térrea de 2 quartos', async () => {
    const proposta = await rodar({ quartos: 2, banheiros: 1 });
    expect(proposta.tipo).toBe('casa');
    expect(proposta.grafo.ambientes.map((a) => a.id)).toEqual([
      'sala',
      'cozinha',
      'circulacao',
      'lavabo',
      'quarto_1',
      'quarto_2',
      'banho_1',
    ]);
    expect(proposta.grafo.ligacoes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ a: 'sala', b: 'circulacao', nivel: 'livre' }),
        expect.objectContaining({ a: 'quarto_1', b: 'circulacao', nivel: 'livre' }),
        expect.objectContaining({ a: 'quarto_2', b: 'circulacao', nivel: 'livre' }),
        expect.objectContaining({ a: 'lavabo', b: 'circulacao', nivel: 'terminal' }),
        expect.objectContaining({ a: 'banho_1', b: 'circulacao', nivel: 'terminal' }),
      ]),
    );
    expect(proposta.setores).toEqual({
      social: ['sala', 'cozinha', 'circulacao', 'lavabo'],
      intimo: ['quarto_1', 'quarto_2', 'banho_1'],
      servico: [],
    });
    expect(proposta.entrada).toEqual({ id: 'sala', nome: 'Sala', pavimentoId: 'terreo' });
    expect(proposta.conflitos).toEqual([]);
    expect(proposta.alternativa).toBeNull();
    expect(proposta.grafo.ambientes.find((a) => a.id === 'lavabo')?.terminal).toBe(true);
    expect(proposta.grafo.ambientes.find((a) => a.id === 'circulacao')?.terminal).toBe(false);
  });

  it('usa os mesmos padrões de casa.criar e sobrado.criar', () => {
    const casa = proporFluxo({}, 'pt');
    expect(casa.tipo).toBe('casa');
    expect(casa.grafo.ambientes.map((a) => a.nome)).toEqual(
      expect.arrayContaining(['Sala', 'Cozinha', 'Circulação', 'Lavabo', 'Quarto 1', 'Quarto 2', 'Banheiro 1']),
    );

    const sobrado = proporFluxo({ quartosSuperior: 2 }, 'pt');
    expect(sobrado.tipo).toBe('sobrado');
    expect(sobrado.grafo.ambientes.find((a) => a.id === 'sup_q1')).toMatchObject({ nome: 'Suíte 1', suite: true });
    expect(sobrado.grafo.ambientes.find((a) => a.id === 'sup_q2')).toMatchObject({ nome: 'Quarto 2', suite: false });
    expect(sobrado.grafo.ambientes.find((a) => a.id === 'sup_banho_1')).toMatchObject({ nome: 'Banheiro Suíte 1', suite: true });
    expect(sobrado.grafo.ambientes.some((a) => a.id === 'lavabo')).toBe(true);
  });

  it('liga os dois pavimentos pela escada e mantém o sobrado de 4 suítes sem conflitos', () => {
    const proposta = proporFluxo(
      { quartosSuperior: 4, suites: 4, banheirosSuperior: 4, quartosTerreo: 1, lavanderia: true, cozinhaIntegrada: false },
      'pt',
    );
    expect(proposta.tipo).toBe('sobrado');
    const ids = proposta.grafo.ambientes.map((a) => a.id);
    expect(ids).toEqual(expect.arrayContaining(['circulacao_ter', 'circulacao_sup', 'sup_q1', 'sup_q4', 'sup_banho_1', 'sup_banho_4', 'ter_q1']));
    expect(proposta.grafo.ligacoes).toContainEqual({
      a: 'circulacao_ter',
      b: 'circulacao_sup',
      nivel: 'livre',
      via: 'escada',
      pavimentoId: 'terreo',
    });
    expect(proposta.conflitos).toEqual([]);
    expect(proposta.setores.intimo).toEqual(expect.arrayContaining(['sup_q1', 'sup_q4', 'sup_banho_1', 'ter_q1']));
    expect(proposta.setores.servico).toContain('servico');
    expect(proposta.entrada.id).toBe('sala');
  });

  it('confere um grafo explícito contra a matriz e propõe alternativa quando há conflito', async () => {
    const proposta = await rodar({
      ambientes: [
        { id: 'h', nome: 'Circulação', uso: 'circulacao', pavimentoId: 'terreo' },
        { id: 'c', nome: 'Closet', uso: 'closet', pavimentoId: 'terreo' },
        { id: 'q', nome: 'Quarto', uso: 'quarto', pavimentoId: 'terreo' },
      ],
      ligacoes: [
        { a: 'h', b: 'c' },
        { a: 'c', b: 'q' },
      ],
    });
    expect(proposta.conflitos.length).toBeGreaterThan(0);
    expect(proposta.conflitos[0]).toMatchObject({
      tipo: 'quartoSoPorPrivado',
      nivel: 'grave',
      ambienteIds: ['q', 'c'],
      descricao: 'Quarto só é acessível passando por Closet',
    });
    expect(proposta.alternativa).not.toBeNull();
    expect(proposta.alternativa!.conflitos).toEqual([]);
    expect(proposta.alternativa!.ligacoes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ a: 'q', b: 'h', nivel: 'livre' }),
        expect.objectContaining({ a: 'c', b: 'q', nivel: 'terminal' }),
      ]),
    );
    expect(proposta.entrada.id).toBe('h');
  });

  it('recusa programa inválido com o mesmo critério do gerador', () => {
    expect(() => proporFluxo({ quartos: 0, suites: 1 }, 'pt')).toThrow(/suites/);
    expect(() => proporFluxo({ quartos: 2, suites: 3 }, 'pt')).toThrow(/suites/);
    expect(() => proporFluxo({ quartosSuperior: 4, suites: 2, banheirosSuperior: 1 }, 'pt')).toThrow(/banheirosSuperior/);
  });
});
