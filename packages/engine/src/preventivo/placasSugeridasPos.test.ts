import { describe, expect, it } from 'vitest';
import type { ProjectStore } from '@hestia/model';
import { conteudoSetaParaDirecao } from '../componentes/placaPosicionamento.ts';
import { casaDeTresComodos } from './fixturePreventivo.ts';
import { sugerirPlacas } from './placasSugeridas.ts';

function casa(pontosMm: [number, number][]): ProjectStore {
  const s = casaDeTresComodos();
  s.exec({ type: 'addOpening', opening: { id: 'saida', kind: 'door', typeId: 'ot_p90', hostId: 'ext_0', offset: 4, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } });
  s.exec({ type: 'addRotaFuga', rota: { id: 'rf1', nivelId: 'lv_0', nome: 'Rota 1', pontos: pontosMm, saidaId: 'saida' } });
  return s;
}

describe('sugerirPlacas: posicionamento, tamanho e seta', () => {
  it('placa de saída sugerida usa montagem sobre_porta, o tamanho padrão da família e o vínculo à porta', () => {
    const r = sugerirPlacas(casa([[4000, 4000], [0, 4000]]).project, 'rf1');
    const saida = r.find((x) => x.familiaId === 'fam_inc_placa_saida')!;
    expect(saida.montagem).toBe('sobre_porta');
    expect(saida.L).toBe(300);
    expect(saida.A).toBe(150);
    expect(saida.hInstMm).toBe(2200);
    expect(saida.portaId).toBe('saida');
    expect(saida.hospedeiro).toMatchObject({ tipo: 'abertura', id: 'saida', posicao: 'sobre' });
  });

  it('rota longa continua com o tamanho padrão da família; o usuário escolhe o tamanho depois', () => {
    const r = sugerirPlacas(casa([[5000, 4000], [5000, 1000], [1000, 1000], [1000, 4000], [0, 4000]]).project, 'rf1');
    const saida = r.find((x) => x.familiaId === 'fam_inc_placa_saida')!;
    expect(saida.L).toBe(300);
    expect(saida.A).toBe(150);
    for (const s of r.filter((x) => x.familiaId === 'fam_inc_placa_seta')) {
      expect(s.L).toBe(300);
      expect(s.A).toBe(150);
    }
  });

  it('setas usam a montagem parede e o conteúdo direcional conforme a rota', () => {
    const r = sugerirPlacas(casa([[4000, 7000], [4000, 4000], [0, 4000]]).project, 'rf1');
    const setas = r.filter((x) => x.familiaId === 'fam_inc_placa_seta');
    expect(setas.length).toBeGreaterThanOrEqual(1);
    for (const s of setas) {
      expect(s.montagem).toBe('parede');
      expect(s.conteudo).toMatch(/^saida_/);
      expect(s.conteudo).not.toBe('saida_escada_subindo');
    }
    // Na face com rotação π (parede ao longo de X, sala em +Y), olhando para a placa: −X é a direita, +X é a esquerda.
    expect(conteudoSetaParaDirecao({ x: -1, y: 0 }, Math.PI)).toBe('saida_direita');
    expect(conteudoSetaParaDirecao({ x: 1, y: 0 }, Math.PI)).toBe('saida_esquerda');
    expect(conteudoSetaParaDirecao({ x: 0, y: -1 }, Math.PI)).toBe('saida_cima');
  });
});
