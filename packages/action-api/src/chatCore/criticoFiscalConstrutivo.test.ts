import { describe, expect, it } from 'vitest';
import type { ChatCriticReport } from '../chat.ts';
import { avaliarPosRespostaFiscal, MAX_CRITICO_ROUNDS, mensagemDoFiscal, normalizarRelatorioCritico, temAchadosAcionaveis } from './criticoFiscal.ts';

const relatorio = (nivel: 'grave' | 'observacao'): ChatCriticReport => ({
  notaGeral: nivel === 'grave' ? 6.5 : 9.5,
  grave: nivel === 'grave' ? 1 : 0,
  importante: 0,
  observacao: nivel === 'grave' ? 0 : 1,
  porPavimento: [{ pavimentoId: 'lv_0', nome: 'Térreo', nota: 8, grave: nivel === 'grave' ? 1 : 0, importante: 0, observacao: nivel === 'grave' ? 0 : 1 }],
  achados: [
    {
      regraId: 'constr.porta_externa',
      familia: 'construtivo',
      nivel,
      pavimentoId: 'lv_0',
      pavimentoNome: 'Térreo',
      titulo: 'Porta externa abrindo para dentro',
      mensagem: 'Há porta externa de giro abrindo para o interior: AB-10.',
      sugestao: 'Inverter o sentido de abertura da porta externa.',
      elementoIds: ['AB-10'],
    },
  ],
});

describe('fiscal automático × achados construtivos', () => {
  it('normaliza e considera acionável o achado construtivo grave', () => {
    const rel = normalizarRelatorioCritico({
      notaGeral: 6.5,
      grave: 1,
      importante: 0,
      observacao: 0,
      porPavimento: [],
      achados: relatorio('grave').achados,
    });
    expect(rel).not.toBeNull();
    expect(rel!.achados[0]).toMatchObject({ regraId: 'constr.porta_externa', familia: 'construtivo', nivel: 'grave' });
    expect(temAchadosAcionaveis(rel!)).toBe(true);
    expect(mensagemDoFiscal(rel!, 1)).toContain('Porta externa abrindo para dentro');
  });

  it('pede correção até 2 rodadas para achado construtivo grave e para depois', async () => {
    const emitidos: ChatCriticReport[] = [];
    const d1 = await avaliarPosRespostaFiscal({
      criticar: async () => relatorio('grave'),
      aplicouDesdeCritico: true,
      rodadaCritico: 0,
      stopped: () => false,
      emitCritic: (r) => emitidos.push(r),
      assistantText: 'Apliquei.',
    });
    expect(d1.acao).toBe('corrigir');
    if (d1.acao === 'corrigir') {
      expect(d1.rodadaCritico).toBe(1);
      const texto = String(d1.extraMessages.at(-1)?.content);
      expect(texto).toContain('Porta externa abrindo para dentro');
      expect(texto).toContain('Inverter o sentido de abertura da porta externa');
    }
    const d2 = await avaliarPosRespostaFiscal({
      criticar: async () => relatorio('grave'),
      aplicouDesdeCritico: true,
      rodadaCritico: 1,
      stopped: () => false,
      emitCritic: () => {},
      assistantText: 'Corrigi.',
    });
    expect(d2.acao).toBe('corrigir');
    const dMax = await avaliarPosRespostaFiscal({
      criticar: async () => relatorio('grave'),
      aplicouDesdeCritico: true,
      rodadaCritico: MAX_CRITICO_ROUNDS,
      stopped: () => false,
      emitCritic: () => {},
      assistantText: 'Corrigi.',
    });
    expect(dMax.acao).toBe('done');
  });

  it('achado construtivo de aviso (observação) não dispara correção', async () => {
    const r = relatorio('observacao');
    expect(temAchadosAcionaveis(r)).toBe(false);
    const d = await avaliarPosRespostaFiscal({
      criticar: async () => r,
      aplicouDesdeCritico: true,
      rodadaCritico: 0,
      stopped: () => false,
      emitCritic: () => {},
      assistantText: 'Apliquei.',
    });
    expect(d.acao).toBe('done');
  });
});
