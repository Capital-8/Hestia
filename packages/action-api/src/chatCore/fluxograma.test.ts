import { describe, expect, it } from 'vitest';
import { CHAT_SYSTEM_PROMPT, CHAT_TOOLS } from './prompt.ts';
import { criarGuardaFluxograma, propostaDeFluxograma } from './fluxograma.ts';
import { executarFerramenta } from './turn.ts';
import type { ChatEvent } from '../chat.ts';

const PROPOSTA = {
  tipo: 'casa',
  grafo: { ambientes: [{ id: 'sala', nome: 'Sala', uso: 'sala', setor: 'social', suite: false, terminal: false }], ligacoes: [] },
  setores: { social: ['sala'], intimo: [], servico: [] },
  entrada: { id: 'sala', nome: 'Sala' },
  conflitos: [],
  alternativa: null,
};

const RESULTADO_ACAO = {
  detail: 'sem alterações',
  result: { id: 'fluxo.propor', rev: 1, commands: 0, applied: false, result: PROPOSTA },
};

describe('fluxograma no chat', () => {
  it('reconhece o resultado de fluxo.propor e ignora outras ações', () => {
    const args = { id: 'fluxo.propor', params: { programa: { quartos: 2 } } };
    expect(propostaDeFluxograma('hestia_action', args, RESULTADO_ACAO)).toEqual(PROPOSTA);
    expect(propostaDeFluxograma('hestia_action', { id: 'casa.criar' }, RESULTADO_ACAO)).toBeNull();
    expect(propostaDeFluxograma('hestia_query', args, RESULTADO_ACAO)).toBeNull();
    expect(propostaDeFluxograma('hestia_action', args, { result: { id: 'fluxo.propor', result: {} } })).toBeNull();
  });

  it('emite o evento fluxograma depois da ferramenta concluída', async () => {
    const eventos: ChatEvent[] = [];
    const chamada = {
      id: 'c1',
      nome: 'hestia_action',
      argumentos: JSON.stringify({ id: 'fluxo.propor', params: { programa: { quartos: 2 } } }),
    };
    const sessao = {
      threadId: 't1',
      controller: new AbortController(),
      emit: (e: ChatEvent) => eventos.push(e),
      total: { chars: 0 },
    };
    const conteudo = await executarFerramenta(async () => RESULTADO_ACAO, chamada, sessao);
    expect(conteudo).toContain('fluxo.propor');
    expect(eventos.map((e) => e.type)).toEqual(['tool', 'tool', 'fluxograma']);
    expect(eventos[1]).toMatchObject({ type: 'tool', name: 'hestia_action', status: 'done' });
    expect(eventos[2]).toEqual({ type: 'fluxograma', threadId: 't1', proposta: PROPOSTA });
  });

  it('só libera casa.criar/sobrado.criar depois de um fluxo.propor e de um novo turno do usuário', () => {
    const guarda = criarGuardaFluxograma();
    expect(guarda.iniciarTurno('t1')).toBe(false);
    expect(guarda.validar('hestia_action', { id: 'casa.criar', apply: true }, false)).toContain('fluxo.propor');
    expect(guarda.validar('hestia_action', { id: 'sobrado.criar', apply: true }, false)).toContain('fluxo.propor');
    expect(guarda.validar('hestia_action', { id: 'parede.criar', params: {} }, false)).toBeNull();

    guarda.registrarProposta('t1');
    // No mesmo turno do fluxograma ainda não pode construir.
    expect(guarda.validar('hestia_action', { id: 'casa.criar', apply: true }, false)).toContain('fluxo.propor');
    // Novo turno do usuário (aprovação) libera a construção.
    expect(guarda.iniciarTurno('t1')).toBe(true);
    expect(guarda.validar('hestia_action', { id: 'casa.criar', apply: true }, true)).toBeNull();
    expect(guarda.validar('hestia_action', { id: 'sobrado.criar', apply: true }, true)).toBeNull();
    // Consumida a aprovação, um novo pedido volta a exigir fluxograma.
    expect(guarda.iniciarTurno('t1')).toBe(false);
    expect(guarda.validar('hestia_action', { id: 'casa.criar', apply: true }, false)).toContain('fluxo.propor');
  });

  it('o prompt e a descrição da ferramenta exigem fluxo.propor antes de construir', () => {
    expect(CHAT_SYSTEM_PROMPT).toContain('fluxo.propor');
    expect(CHAT_SYSTEM_PROMPT).toContain('Aprovar e construir');
    expect(CHAT_SYSTEM_PROMPT).toContain('Ajustar');
    expect(CHAT_SYSTEM_PROMPT).toContain('Cancelar');
    expect(CHAT_SYSTEM_PROMPT).toMatch(/ESPERA a aprovação do usuário/);
    expect(CHAT_SYSTEM_PROMPT).toMatch(/casa\.criar/);
    expect(CHAT_SYSTEM_PROMPT).toMatch(/sobrado\.criar/);
    expect(CHAT_SYSTEM_PROMPT).toMatch(/ajuste pequeno/i);
    expect(CHAT_SYSTEM_PROMPT).toMatch(/Confirmar antes de aplicar/);
    const acao = CHAT_TOOLS.find((tool) => tool.function.name === 'hestia_action');
    expect(acao?.function.description).toContain('fluxo.propor');
  });
});
