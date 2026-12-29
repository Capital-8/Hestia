import type { PecaResolvida } from '@hestia/engine';
import { resolverFamilia } from '@hestia/engine';
import { MODELOS_PARTIDA } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import {
  calcularArrasto,
  limiteTotalDaFace,
  type AlvoSnap,
  type EixoPeca3,
  type FaceDoArrasto,
} from './pecaArrasto.ts';
import { calcularPecaArrasto, rotuloPecaArrasto, type ArrastoPecaState } from './pecaArrastoPrevia.ts';

/*
 * D23: a seta de redimensionar de uma frente/peça no 3D não pode invadir a vizinha. O limite é o espaço livre até a
 * face da peça vizinha mais próxima (mesma coluna/linha), calculado uma vez ao iniciar o arrasto; quando corta o
 * movimento, o resultado fica marcado como travado e a cota mostra a trava.
 */

const mm = (v: number): number => v / 1000;

function pecaCaixa(id: string, minMm: [number, number, number], maxMm: [number, number, number]): PecaResolvida {
  const origem: [number, number, number] = [mm(minMm[0]), mm(minMm[1]), mm(minMm[2])];
  const extensao: [number, number, number] = [mm(maxMm[0] - minMm[0]), mm(maxMm[1] - minMm[1]), mm(maxMm[2] - minMm[2])];
  return {
    id, nome: id, indice: 0, papel: 'frente_gaveta', eixo: 'y', vazio: false,
    origem, tamanho: [extensao[0], extensao[2]], espessura: extensao[1], extensao,
    contorno: null, material: null, fita: null, veio: null, grupo: null, chapa: null, usinagens: [], deAninhado: null,
  };
}

function cenarioGavetas(): PecaResolvida[] {
  return [
    // Frente alvo: x 20..780 mm, y -18..0 mm, z 200..385,5 mm (altura 185,5 mm).
    pecaCaixa('alvo', [20, -18, 200], [780, 0, 385.5]),
    // Vizinha de baixo: topo em 198 mm → folga de 2 mm para a face de baixo do alvo (200 mm).
    pecaCaixa('baixo', [20, -18, 12.5], [780, 0, 198]),
    // Vizinha de cima: base em 387,5 mm → folga de 2 mm para a face de cima do alvo (385,5 mm).
    pecaCaixa('cima', [20, -18, 387.5], [780, 0, 573]),
    // Painel lateral: fora da coluna do alvo (x 0..18 mm), não pode travar.
    pecaCaixa('lateral', [0, 0, 0], [18, 560, 850]),
    // Peça distante na mesma altura, fora da largura do alvo.
    pecaCaixa('distante', [800, -18, 200], [900, 0, 500]),
  ];
}

describe('limite do redimensionamento por espaço livre (D23)', () => {
  it('calcula o total máximo até a face da vizinha de baixo e de cima, ignorando peças fora da coluna', () => {
    const pecas = cenarioGavetas();
    // 185,5 mm de altura + 2 mm de folga = 187,5 mm até encostar na vizinha.
    expect(limiteTotalDaFace(pecas, 'alvo', 2, 'min')).toBe(187.5);
    expect(limiteTotalDaFace(pecas, 'alvo', 2, 'max')).toBe(187.5);
    // No eixo X, a peça distante em 800 mm trava a face de 780 mm: 760 mm + 20 mm de folga = 780 mm.
    expect(limiteTotalDaFace(pecas, 'alvo', 0, 'max')).toBe(780);
    // Para o outro lado não há vizinha na mesma coluna: sem trava.
    expect(limiteTotalDaFace(pecas, 'alvo', 0, 'min')).toBe(Infinity);
  });

  it('calcularArrasto corta a invasão no espaço livre, marca travado e não cria alvo', () => {
    // Puxar a face de baixo 64,5 mm para baixo: sairia de 185,5 para 250 mm; o espaço livre só deixa 187,5 mm.
    const r = calcularArrasto({
      eixo: 2, face: 'min', extensaoMm: 185.5, faceMm: 200, brutoMm: -64.5, alvos: [],
      limitar: (total) => Math.min(total, 187.5),
    });
    expect(r.totalMm).toBe(187.5);
    expect(r.variacaoMm).toBe(2);
    expect(r.deltaMm).toBe(-2);
    expect(r.alvo).toBeNull();
    expect(r.travado).toBe(true);

    // Para dentro (encolher) o limite não atrapalha.
    const encolhe = calcularArrasto({
      eixo: 2, face: 'min', extensaoMm: 185.5, faceMm: 200, brutoMm: 30, alvos: [],
      limitar: (total) => Math.min(total, 187.5),
    });
    expect(encolhe.totalMm).toBe(160);
    expect(encolhe.variacaoMm).toBe(-25.5);
    expect(encolhe.travado).toBeUndefined();
  });

  it('a prévia ao vivo do arrasto usa o limite e o rótulo mostra a trava', () => {
    const arr: ArrastoPecaState = {
      pecaId: 'alvo', indice: 0, eixo: 2, face: 'min', mover: false, pid: 1,
      centro: { x: 0.4, y: -0.009, z: 0.2 }, p0: { x: 0.4, y: -0.009, z: 0.2 },
      faceMm: 200, box: { min: [0.02, -0.018, 0.2], max: [0.78, 0, 0.3855] },
      extensaoMm: 185.5, moverEixo: null, alvos: [] as AlvoSnap[], ctx: null, limiteTotalMm: 187.5,
      digitado: '250', brutoMm: -64.5,
      vivo: { valorMm: 0, totalMm: 185.5, variacaoMm: 0, alvo: null, faceDoAlvo: null },
    };
    const r = calcularPecaArrasto(arr, -64.5, { shiftKey: false, altKey: false });
    expect(r.totalMm).toBe(187.5);
    expect(r.variacaoMm).toBe(2);
    expect(r.travado).toBe(true);
    const tt = ((k: string) => k) as Parameters<typeof rotuloPecaArrasto>[4];
    const rotulo = rotuloPecaArrasto(arr, null, r, true, tt);
    expect(rotulo).toContain('famf_trava_vizinho');
  });

  it('no gaveteiro resolvido, a face de baixo da frente para na vizinha (não sobrepõe)', () => {
    const familia = MODELOS_PARTIDA.find((m) => m.id === 'fam_partida_gaveteiro')!.construir();
    const { pecas } = resolverFamilia(familia, {});
    const alvo = pecas.find((p) => p.id === 'cx_frente_gaveta_2_1');
    expect(alvo).toBeDefined();
    if (alvo === undefined) return;
    const eixo: EixoPeca3 = 2;
    const face: FaceDoArrasto = 'min';
    const ext = Math.round(alvo.extensao[eixo]! * 1000 * 1000) / 1000;
    const limite = limiteTotalDaFace(pecas, alvo.id, eixo, face);
    expect(Number.isFinite(limite)).toBe(true);
    expect(limite).toBeGreaterThanOrEqual(ext - 1e-6);
    // Puxar 64,5 mm além da altura atual ficaria limitado a no máximo o espaço até a vizinha.
    const r = calcularPecaArrasto({
      pecaId: alvo.id, indice: 0, eixo, face, mover: false, pid: 1,
      centro: { x: 0, y: 0, z: 0 }, p0: { x: 0, y: 0, z: 0 }, faceMm: 0,
      box: { min: [0, 0, 0], max: [0, 0, 0] }, extensaoMm: ext, moverEixo: null,
      alvos: [], ctx: null, limiteTotalMm: limite, digitado: '', brutoMm: 0,
      vivo: { valorMm: 0, totalMm: ext, variacaoMm: 0, alvo: null, faceDoAlvo: null },
    }, -64.5, { shiftKey: false, altKey: false });
    expect(r.totalMm).toBeLessThan(ext + 64.5);
    expect(r.totalMm).toBeLessThanOrEqual(limite + 1e-9);
  });
});
