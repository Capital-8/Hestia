import type { ProjectStore } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { casaDeTresComodos } from './fixturePreventivo.ts';
import { anelDaPlaca, sugerirPlacas } from './placasSugeridas.ts';

/* Ficha M98: placas sugeridas. Uma de saída sobre a porta, setas nos vértices e a cada metade da distância máxima; nada elétrico. */

function casa(pontosMm: [number, number][]): ProjectStore {
  const s = casaDeTresComodos();
  s.exec({ type: 'addOpening', opening: { id: 'saida', kind: 'door', typeId: 'ot_p90', hostId: 'ext_0', offset: 4, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } });
  s.exec({ type: 'addRotaFuga', rota: { id: 'rf1', nivelId: 'lv_0', nome: 'Rota 1', pontos: pontosMm, saidaId: 'saida' } });
  return s;
}

describe('sugerirPlacas', () => {
  it('rota reta: uma placa de saída sobre a porta, na parede oeste, voltada para dentro da sala', () => {
    const r = sugerirPlacas(casa([[4000, 4000], [0, 4000]]).project, 'rf1');
    const saida = r.filter((x) => x.familiaId === 'fam_inc_placa_saida');
    expect(saida).toHaveLength(1);
    expect(saida[0]!.parede).toBe('ext_0');
    expect(Math.abs(saida[0]!.posicao.x)).toBeLessThan(0.05);
    expect(saida[0]!.hInstMm).toBe(2200);
    // A frente (−Y local) olha para +x (para dentro da sala): rotação = atan2(−d.y, −d.x) com d = (0, −1), ou seja π/2.
    expect(Math.sin(saida[0]!.rotation)).toBeGreaterThan(0.99);
  });

  it('seta num vértice com mudança de direção, na parede mais próxima', () => {
    const r = sugerirPlacas(casa([[4000, 7000], [4000, 4000], [0, 4000]]).project, 'rf1');
    const setas = r.filter((x) => x.familiaId === 'fam_inc_placa_seta');
    expect(setas.length).toBeGreaterThanOrEqual(1);
    expect(r.filter((x) => x.familiaId === 'fam_inc_placa_saida')).toHaveLength(1);
  });

  it('distância entre setas segue a metade da nota de distância máxima', () => {
    const s = casa([[4500, 1000], [4500, 7000], [500, 7000], [500, 4000], [0, 4000]]);
    const poucas = sugerirPlacas(s.project, 'rf1').filter((x) => x.familiaId === 'fam_inc_placa_seta').length;
    s.exec({ type: 'setNotaProjeto', chave: 'incendio.fuga.distanciaMax', valor: 4000 });
    const muitas = sugerirPlacas(s.project, 'rf1').filter((x) => x.familiaId === 'fam_inc_placa_seta').length;
    expect(muitas).toBeGreaterThan(poucas);
  });

  it('só famílias de sinalização: nada elétrico nem de emergência', () => {
    const r = sugerirPlacas(casa([[4000, 7000], [4000, 4000], [0, 4000]]).project, 'rf1');
    for (const x of r) expect(['fam_inc_placa_saida', 'fam_inc_placa_seta']).toContain(x.familiaId);
  });

  it('rota inexistente devolve lista vazia e a prévia tem 4 vértices', () => {
    expect(sugerirPlacas(casa([[4000, 4000], [0, 4000]]).project, 'nao_existe')).toEqual([]);
    const r = sugerirPlacas(casa([[4000, 4000], [0, 4000]]).project, 'rf1');
    expect(anelDaPlaca(r[0]!)).toHaveLength(4);
  });
});
