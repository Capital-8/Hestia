import { describe, expect, it } from 'vitest';
import { CHAT_MOVEL_PREFS_DEFAULT, type ChatEvent, type ChatRefinementRound } from '../chat.ts';
import { avaliarRefinoMovel, criarEstadoMovelTurno } from './cicloRefinoMovel.ts';

const PNG_1X1_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function notasBoasJson() {
  return {
    choices: [
      {
        message: {
          content: JSON.stringify({
            notas: { silhueta: 9, vaosApoios: 9, volumes: 9, pecas: 9, materiais: 9 },
            defeitos: [],
            resumo: 'Excelente',
          }),
        },
      },
    ],
    usage: { cost: 0.01 },
  };
}

function notasRuinsJson() {
  return {
    choices: [
      {
        message: {
          content: JSON.stringify({
            notas: { silhueta: 4, vaosApoios: 4, volumes: 4, pecas: 4, materiais: 5 },
            defeitos: [{ gravidade: 'grave', grupo: 'pecas', descricao: 'peça solta na v2' }],
            resumo: 'Piorou',
          }),
        },
      },
    ],
    usage: { cost: 0.01 },
  };
}

describe('cicloRefinoMovel — falhas nao podem virar aprovacao nem silencio', () => {
  it('conferir que lanca erro marca naoConferido e nunca aprova mesmo com notas 9', async () => {
    const estado = criarEstadoMovelTurno('Modele uma poltrona', [], null);
    estado.familiaId = 'fam_1';
    estado.alterouDesdeUltimaRodada = true;
    estado.ultimoSnapshot = { id: 'fam_1' };

    const eventos: ChatEvent[] = [];
    await avaliarRefinoMovel({
      threadId: 't1',
      estado,
      prefs: { ...CHAT_MOVEL_PREFS_DEFAULT, maxRounds: 2 },
      temVisao: true,
      model: 'openai/gpt-4o-mini',
      assistantText: 'ok',
      stopped: () => false,
      emit: (e) => eventos.push(e),
      executarAcaoLeitura: async (id) => {
        if (id === 'criador.conferir') throw new Error('falha na malha');
        return { medidas: [], width: 360, height: 240, imagemBase64: PNG_1X1_B64 };
      },
      reverterFamilia: async () => undefined,
      chamarJson: async () => notasBoasJson(),
    });

    const ev = eventos.find((e) => e.type === 'refinement') as Extract<ChatEvent, { type: 'refinement' }> | undefined;
    expect(ev).toBeDefined();
    expect(ev!.round.aprovado).toBe(false);
    expect(ev!.round.naoConferido).toBe(true);
    expect(ev!.round.motivoNaoConferido).toContain('falha na malha');
  });

  it('comparar que lanca erro marca naoConferido e nunca aprova mesmo com notas 9', async () => {
    const estado = criarEstadoMovelTurno('Modele uma poltrona', [], null);
    estado.familiaId = 'fam_1';
    estado.alterouDesdeUltimaRodada = true;
    estado.ultimoSnapshot = { id: 'fam_1' };

    const eventos: ChatEvent[] = [];
    await avaliarRefinoMovel({
      threadId: 't2',
      estado,
      prefs: { ...CHAT_MOVEL_PREFS_DEFAULT, maxRounds: 2 },
      temVisao: true,
      model: 'openai/gpt-4o-mini',
      assistantText: 'ok',
      stopped: () => false,
      emit: (e) => eventos.push(e),
      executarAcaoLeitura: async (id) => {
        if (id === 'criador.conferir') return { avisos: [] };
        throw new Error('erro de comparação');
      },
      reverterFamilia: async () => undefined,
      chamarJson: async () => notasBoasJson(),
    });

    const ev = eventos.find((e) => e.type === 'refinement') as Extract<ChatEvent, { type: 'refinement' }> | undefined;
    expect(ev).toBeDefined();
    expect(ev!.round.aprovado).toBe(false);
    expect(ev!.round.naoConferido).toBe(true);
    expect(ev!.round.motivoNaoConferido).toContain('erro de comparação');
  });

  it('medida pedida ausente no resultado de comparar marca naoConferido e nunca aprova', async () => {
    const estado = criarEstadoMovelTurno('Modele uma poltrona', [], {
      cardId: 'c1',
      titulo: 'Ficha',
      itens: [],
      medidasUsadas: { altura: 780 },
    });
    estado.familiaId = 'fam_1';
    estado.alterouDesdeUltimaRodada = true;
    estado.ultimoSnapshot = { id: 'fam_1' };

    const eventos: ChatEvent[] = [];
    await avaliarRefinoMovel({
      threadId: 't3',
      estado,
      prefs: { ...CHAT_MOVEL_PREFS_DEFAULT, maxRounds: 2 },
      temVisao: true,
      model: 'openai/gpt-4o-mini',
      assistantText: 'ok',
      stopped: () => false,
      emit: (e) => eventos.push(e),
      executarAcaoLeitura: async (id) => {
        if (id === 'criador.conferir') return { avisos: [] };
        return { medidas: [], width: 360, height: 240, imagemBase64: PNG_1X1_B64 };
      },
      reverterFamilia: async () => undefined,
      chamarJson: async () => notasBoasJson(),
    });

    const ev = eventos.find((e) => e.type === 'refinement') as Extract<ChatEvent, { type: 'refinement' }> | undefined;
    expect(ev).toBeDefined();
    expect(ev!.round.aprovado).toBe(false);
    expect(ev!.round.naoConferido).toBe(true);
    expect(ev!.round.motivoNaoConferido).toContain('altura');
  });

  it('reverterFamilia que lanca erro nao fica silencioso e omite revertidoPara', async () => {
    const estado = criarEstadoMovelTurno('Modele uma poltrona', [], null);
    estado.familiaId = 'fam_1';
    const rounds: ChatRefinementRound[] = [];
    let call = 0;

    // Rodada 1: boa (mas ainda nao aprovada por ter nota importante / < 8 em pecas)
    estado.alterouDesdeUltimaRodada = true;
    estado.ultimoSnapshot = { id: 'fam_1', versao: 1 };
    await avaliarRefinoMovel({
      threadId: 't4',
      estado,
      prefs: { ...CHAT_MOVEL_PREFS_DEFAULT, maxRounds: 3 },
      temVisao: true,
      model: 'openai/gpt-4o-mini',
      assistantText: 'v1',
      stopped: () => false,
      emit: (e) => {
        if (e.type === 'refinement') rounds.push(e.round);
      },
      executarAcaoLeitura: async (id) => {
        if (id === 'criador.conferir') return { avisos: [] };
        return { medidas: [], width: 360, height: 240, imagemBase64: PNG_1X1_B64 };
      },
      reverterFamilia: async () => {
        throw new Error('disco cheio');
      },
      chamarJson: async () => {
        call += 1;
        if (call === 1) {
          return {
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    notas: { silhueta: 8, vaosApoios: 8, volumes: 8, pecas: 7.5, materiais: 8 },
                    defeitos: [{ gravidade: 'importante', grupo: 'pecas', descricao: 'ajuste leve' }],
                    resumo: 'v1',
                  }),
                },
              },
            ],
            usage: { cost: 0.01 },
          };
        }
        return notasRuinsJson();
      },
    });

    // Rodada 2: piora, tenta reverter para v1 e falha!
    estado.alterouDesdeUltimaRodada = true;
    estado.ultimoSnapshot = { id: 'fam_1', versao: 2 };
    await avaliarRefinoMovel({
      threadId: 't4',
      estado,
      prefs: { ...CHAT_MOVEL_PREFS_DEFAULT, maxRounds: 3 },
      temVisao: true,
      model: 'openai/gpt-4o-mini',
      assistantText: 'v2',
      stopped: () => false,
      emit: (e) => {
        if (e.type === 'refinement') rounds.push(e.round);
      },
      executarAcaoLeitura: async (id) => {
        if (id === 'criador.conferir') return { avisos: [] };
        return { medidas: [], width: 360, height: 240, imagemBase64: PNG_1X1_B64 };
      },
      reverterFamilia: async () => {
        throw new Error('disco cheio');
      },
      chamarJson: async () => notasRuinsJson(),
    });

    expect(rounds).toHaveLength(2);
    expect(rounds[1]!.aprovado).toBe(false);
    expect(rounds[1]!.revertidoPara).toBeUndefined();
    expect(rounds[1]!.erroReversao).toContain('disco cheio');
  });
});
