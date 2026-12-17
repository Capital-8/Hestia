import { describe, expect, it } from 'vitest';
import type { ProjectStore } from '@hestia/model';
import { conteudoSetaParaDirecao } from '../componentes/placaPosicionamento.ts';
import { casaDeTresComodos } from './fixturePreventivo.ts';
import { sugerirPlacas, tamanhoPlacaParaDistancia } from './placasSugeridas.ts';

function casa(pontosMm: [number, number][]): ProjectStore {
  const s = casaDeTresComodos();
  s.exec({ type: 'addOpening', opening: { id: 'saida', kind: 'door', typeId: 'ot_p90', hostId: 'ext_0', offset: 4, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } });
  s.exec({ type: 'addRotaFuga', rota: { id: 'rf1', nivelId: 'lv_0', nome: 'Rota 1', pontos: pontosMm, saidaId: 'saida' } });
  return s;
}

describe('sugerirPlacas: posicionamento, tamanho e seta', () => {
  it('tabela de distância de visualização: escolhe o menor tamanho que atende e usa o maior acima do limite', () => {
    expect(tamanhoPlacaParaDistancia(3)).toEqual({ largura: 200, altura: 100 });
    expect(tamanhoPlacaParaDistancia(6.3)).toEqual({ largura: 200, altura: 100 });
    expect(tamanhoPlacaParaDistancia(6.4)).toEqual({ largura: 240, altura: 120 });
    expect(tamanhoPlacaParaDistancia(7.6)).toEqual({ largura: 240, altura: 120 });
    expect(tamanhoPlacaParaDistancia(7.7)).toEqual({ largura: 300, altura: 150 });
    expect(tamanhoPlacaParaDistancia(9.6)).toEqual({ largura: 400, altura: 200 });
    expect(tamanhoPlacaParaDistancia(12.6)).toEqual({ largura: 400, altura: 200 });
    expect(tamanhoPlacaParaDistancia(12.7)).toEqual({ largura: 600, altura: 300 });
    expect(tamanhoPlacaParaDistancia(19)).toEqual({ largura: 600, altura: 300 });
    expect(tamanhoPlacaParaDistancia(19.1)).toEqual({ largura: 700, altura: 350 });
    expect(tamanhoPlacaParaDistancia(22.1)).toEqual({ largura: 700, altura: 350 });
    expect(tamanhoPlacaParaDistancia(22.2)).toEqual({ largura: 1000, altura: 500 });
    expect(tamanhoPlacaParaDistancia(31.6)).toEqual({ largura: 1000, altura: 500 });
    expect(tamanhoPlacaParaDistancia(40)).toEqual({ largura: 1000, altura: 500 });
  });

  it('placa de saída sugerida usa montagem sobre_porta, tamanho pela distância e vínculo à porta', () => {
    const r = sugerirPlacas(casa([[4000, 4000], [0, 4000]]).project, 'rf1');
    const saida = r.find((x) => x.familiaId === 'fam_inc_placa_saida')!;
    expect(saida.montagem).toBe('sobre_porta');
    expect(saida.L).toBe(200);
    expect(saida.A).toBe(100);
    expect(saida.hInstMm).toBe(2200);
    expect(saida.portaId).toBe('saida');
    expect(saida.hospedeiro).toMatchObject({ tipo: 'abertura', id: 'saida', posicao: 'sobre' });
  });

  it('rota longa aumenta o tamanho da placa sugerida pela distância de visualização', () => {
    const r = sugerirPlacas(casa([[5000, 4000], [5000, 1000], [1000, 1000], [1000, 4000], [0, 4000]]).project, 'rf1');
    const saida = r.find((x) => x.familiaId === 'fam_inc_placa_saida')!;
    // Comprimento literal da rota: 3 + 4 + 3 + 1 = 11 m -> menor tamanho com alcance ≥ 11 m: 400 × 200 (12,6 m).
    expect(saida.L).toBe(400);
    expect(saida.A).toBe(200);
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
