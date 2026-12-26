import { describe, expect, it } from 'vitest';
import {
  barrasDoElemento, chavePosicaoBarra, createEmptyProject, estatisticasTabelaFerros, makeBeam, makeSlab, posicoesDoElemento, ProjectStore,
} from '@hestia/model';
import { detalharArmacaoDoNivel } from './lajeNivel.ts';

function projeto(boundary: { x: number; y: number }[]): ProjectStore {
  const p = createEmptyProject('variavel');
  p.slabTypes.ls_mac12 = {
    ...p.slabTypes.ls_mac12!,
    estrutural: true,
    recobrimentoMm: 20,
    armadura: [
      { papel: 'malha', face: 'inferior', direcao: 'x', bitolaMm: 8, espacamentoCm: 15 },
      { papel: 'malha', face: 'inferior', direcao: 'y', bitolaMm: 6.3, espacamentoCm: 20 },
    ],
  };
  const s = new ProjectStore(p);
  for (let i = 0; i < boundary.length; i++) {
    s.exec({ type: 'addBeam', beam: makeBeam({ id: `v${i}`, typeId: 'bt_conc_20x50', levelId: 'lv_0', a: boundary[i]!, b: boundary[(i + 1) % boundary.length]! }) });
  }
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'L1', typeId: 'ls_mac12', levelId: 'lv_0', boundary, marca: 'L1' }) });
  return s;
}

const trapezio = [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }];
const chamadas = (s: ProjectStore): string[] =>
  detalharArmacaoDoNivel(s.project, 'lv_0', { lang: 'pt' }).desenhos.filter((d) => d.id.startsWith('nivel-positiva')).flatMap((d) => {
    // Chamada longa sai em duas linhas seguidas ("quantidade N ø" e "c/ C="): junta antes de conferir.
    const t = d.lista.labels.map((l) => l.text);
    return t.flatMap((x, i) => (/N\d+ ø/.test(x) ? [t[i + 1]?.startsWith('c/') ? `${x} ${t[i + 1]}` : x] : []));
  });

describe('laje com borda inclinada: posição de comprimento variável', () => {
  it('as barras que variam são uma posição por direção, com uma chamada do menor ao maior, e o total fecha', () => {
    const s = projeto(trapezio);
    const variaveis = posicoesDoElemento(s.project, 'L1').filter((p) => p.faixaCm);
    // Uma nas barras em X (todas cortadas pela borda inclinada) e outra no trecho inclinado das barras em Y.
    expect(variaveis.map((v) => v.bitolaMm)).toEqual([6.3, 8]);
    const textos = chamadas(s);
    for (const v of variaveis) {
      const barras = barrasDoElemento(s.project, 'L1').filter((b) => chavePosicaoBarra(b) === v.chave);
      expect(barras).toHaveLength(v.quantidade);
      expect(v.faixaCm![1]).toBeGreaterThan(v.faixaCm![0]);
      expect(v.comprimentoTotalM).toBeCloseTo(barras.reduce((t, b) => t + b.comprimentoM, 0), 1);
      expect(textos.filter((t) => t.includes(`N${v.numero} `))).toEqual([expect.stringMatching(new RegExp(`C=${v.faixaCm![0]}-${v.faixaCm![1]}$`))]);
    }
  });

  it('laje retangular não tem posição variável', () => {
    const s = projeto([{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 3 }, { x: 0, y: 3 }]);
    expect(posicoesDoElemento(s.project, 'L1').filter((p) => p.faixaCm)).toHaveLength(0);
  });

  it('a segunda geração da planta não recalcula armadura nem desenho', () => {
    const s = projeto(trapezio);
    const primeira = detalharArmacaoDoNivel(s.project, 'lv_0', { lang: 'pt' });
    const antes = estatisticasTabelaFerros().geracoes;
    const segunda = detalharArmacaoDoNivel(s.project, 'lv_0', { lang: 'pt' });
    expect(estatisticasTabelaFerros().geracoes).toBe(antes);
    expect(segunda).toBe(primeira);
  });
});
