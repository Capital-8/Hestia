import { describe, expect, it } from 'vitest';
import {
  MAX_CRITICO_ROUNDS,
  aplicacaoEfetiva,
  avaliarPosRespostaFiscal,
  mensagemDoFiscal,
  normalizarRelatorioCritico,
  temAchadosAcionaveis,
} from './criticoFiscal.ts';
import type { ChatCriticReport } from '../chat.ts';

describe('criticoFiscal', () => {
  it('normaliza relatório válido e ignora saídas inválidas', () => {
    expect(normalizarRelatorioCritico(null)).toBeNull();
    expect(normalizarRelatorioCritico({ notaGeral: 'x' })).toBeNull();

    const rel = normalizarRelatorioCritico(
      {
        notaGeral: 7.4,
        grave: 1,
        importante: 1,
        observacao: 0,
        porPavimento: [
          { pavimentoId: 'lv_0', nome: 'Térreo', nota: 8.5, grave: 0, importante: 1, observacao: 0 },
          { pavimentoId: 'lv_1', nome: 'Pavimento 2', nota: 6.2, grave: 1, importante: 0, observacao: 0 },
        ],
        achados: [
          {
            regraId: 'vert.sem_ligacao',
            familia: 'verticais',
            nivel: 'grave',
            pavimentoId: 'lv_1',
            pavimentoNome: 'Pavimento 2',
            titulo: 'Pavimentos sem ligação vertical',
            mensagem: 'Pavimento 2 não tem escada.',
            sugestao: 'Incluir escada.',
            elementoIds: ['st_1'],
          },
        ],
      },
      1,
    );
    expect(rel).toMatchObject({
      notaGeral: 7.4,
      grave: 1,
      importante: 1,
      rodada: 1,
    });
    expect(rel?.porPavimento).toHaveLength(2);
    expect(temAchadosAcionaveis(rel!)).toBe(true);
  });

  it('reconhece apenas mutações efetivamente aplicadas', () => {
    expect(aplicacaoEfetiva('hestia_query', { result: { applied: true } })).toBe(false);
    expect(aplicacaoEfetiva('hestia_action', { result: { dryRun: true, applied: false } })).toBe(false);
    expect(aplicacaoEfetiva('hestia_action', { result: { applied: false, discarded: true } })).toBe(false);
    expect(aplicacaoEfetiva('hestia_action', { result: { applied: true } })).toBe(true);
    expect(aplicacaoEfetiva('hestia_undo', { result: { undone: true } })).toBe(true);
  });

  it('monta mensagem internacionalizada sem citar norma', () => {
    const rel: ChatCriticReport = {
      notaGeral: 6.5,
      grave: 1,
      importante: 0,
      observacao: 1,
      porPavimento: [
        { pavimentoId: 'lv_0', nome: 'Térreo', nota: 9, grave: 0, importante: 0, observacao: 1 },
        { pavimentoId: 'lv_1', nome: 'Superior', nota: 5, grave: 1, importante: 0, observacao: 0 },
      ],
      achados: [
        {
          regraId: 'vert.sem_ligacao',
          familia: 'verticais',
          nivel: 'grave',
          pavimentoId: 'lv_1',
          pavimentoNome: 'Superior',
          titulo: 'Pavimentos sem ligação vertical',
          mensagem: 'Superior tem ambientes sem ligação ao Térreo.',
          sugestao: 'Criar escada.',
          elementoIds: [],
        },
      ],
    };
    const msg = mensagemDoFiscal(rel, 1, MAX_CRITICO_ROUNDS);
    expect(msg).toContain('rodada 1/2');
    expect(msg).toContain('Superior');
    expect(msg).not.toMatch(/\b(norma|nbr|abnt)\b/i);
  });

  it('limita o ciclo automático ao teto de 2 rodadas e encerra sem pendências acionáveis', async () => {
    const emitidos: ChatCriticReport[] = [];
    const dec1 = await avaliarPosRespostaFiscal({
      criticar: async () => ({
        notaGeral: 9.8,
        grave: 0,
        importante: 0,
        observacao: 1,
        porPavimento: [],
        achados: [],
      }),
      aplicouDesdeCritico: true,
      rodadaCritico: 0,
      stopped: () => false,
      emitCritic: (r) => emitidos.push(r),
      assistantText: 'Pronto.',
    });
    expect(dec1.acao).toBe('done');
    expect(emitidos).toHaveLength(1);

    const decMax = await avaliarPosRespostaFiscal({
      criticar: async () => ({
        notaGeral: 6.0,
        grave: 1,
        importante: 0,
        observacao: 0,
        porPavimento: [],
        achados: [],
      }),
      aplicouDesdeCritico: true,
      rodadaCritico: MAX_CRITICO_ROUNDS,
      stopped: () => false,
      emitCritic: (r) => emitidos.push(r),
      assistantText: 'Ajustado.',
    });
    expect(decMax.acao).toBe('done');
    expect(emitidos).toHaveLength(2);
  });
});
