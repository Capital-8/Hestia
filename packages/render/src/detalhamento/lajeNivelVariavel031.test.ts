import { describe, expect, it } from 'vitest';
import {
  barrasDoElemento, chavePosicaoBarra, createEmptyProject, estatisticasTabelaFerros, makeBeam, makeSlab, posicoesDoElemento, ProjectStore, type Slab,
} from '@hestia/model';
import { detalharArmacaoDoNivel } from './lajeNivel.ts';

const armadura = { bitolaMm: 8, espacamentoCm: 15 };

function projeto(boundary: { x: number; y: number }[]): ProjectStore {
  const s = new ProjectStore(createEmptyProject({ name: 'variavel' }));
  for (let i = 0; i < boundary.length; i++) {
    s.exec({ type: 'addBeam', beam: makeBeam({ id: `v${i}`, typeId: 'bt_conc_20x50', levelId: 'lv_0', a: boundary[i]!, b: boundary[(i + 1) % boundary.length]! }) });
  }
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'L1', typeId: 'ls_mac12', levelId: 'lv_0', boundary, marca: 'L1', armadura: { inferiorX: armadura, inferiorY: armadura } as Slab['armadura'] }) });
  return s;
}

const trapezio = [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }];
const chamadas = (s: ProjectStore): string[] =>
  detalharArmacaoDoNivel(s.project, 'lv_0', { lang: 'pt' }).desenhos.filter((d) => d.id.startsWith('nivel-positiva')).flatMap((d) => d.lista.labels.map((l) => l.text)).filter((t) => /N\d+ ø/.test(t));

describe('laje com borda inclinada: posição de comprimento variável', () => {
  it('as barras que variam são uma posição, com uma chamada do menor ao maior, e o total fecha com as barras', () => {
    const s = projeto(trapezio);
    const posicoes = posicoesDoElemento(s.project, 'L1');
    const variaveis = posicoes.filter((p) => p.faixaCm);
    expect(variaveis).toHaveLength(1);
    const [v] = variaveis;
    const barras = barrasDoElemento(s.project, 'L1').filter((b) => chavePosicaoBarra(b) === v!.chave);
    expect(barras).toHaveLength(v!.quantidade);
    expect(v!.faixaCm![1]).toBeGreaterThan(v!.faixaCm![0]);
    expect(v!.comprimentoTotalM).toBeCloseTo(barras.reduce((t, b) => t + b.comprimentoM, 0), 1);
    expect(chamadas(s).filter((t) => t.includes(`N${v!.numero} `))).toEqual([expect.stringMatching(new RegExp(`C=${v!.faixaCm![0]}-${v!.faixaCm![1]}$`))]);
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
