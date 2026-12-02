import { describe, expect, it } from 'vitest';
import type { Layer } from '@hestia/model';
import {
  camadaAlterada,
  COLUNAS_CAMADAS,
  editarCamada,
  indiceAlvoArrasto,
  inserirCamadaNova,
  FOLGA_LISTA_PX,
  FOLGA_SELO_PX,
  larguraMinFuncao,
  LARGURA_MIN_TABELA,
  LARGURA_MIN_TABELA_ENVOLVE,
  modoTabelaCamadas,
  moverCamada,
  removerCamada,
  reordenarCamada,
  trocarCamada,
  type TipoCamadas,
} from './camadasOps.ts';

const L = (materialId: string, fn: Layer['function'] = 'finish1', thickness = 0.01): Layer => ({ function: fn, materialId, thickness, wraps: false });
const base = (): Layer[] => [L('a'), L('b', 'structure', 0.15), L('c'), L('d')];
const ids = (ls: readonly Layer[] | null): string[] => (ls ?? []).map((l) => l.materialId);

describe('colunas por tipo de elemento', () => {
  it('só a parede tem a coluna Envolve', () => {
    const tipos = Object.keys(COLUNAS_CAMADAS) as TipoCamadas[];
    expect(tipos.filter((t) => COLUNAS_CAMADAS[t].envolve)).toEqual(['wall']);
  });
  it('selo de prioridade e núcleo: parede, piso e laje; telhado e forro não', () => {
    expect((['wall', 'floor', 'slab'] as const).every((t) => COLUNAS_CAMADAS[t].prioridade && COLUNAS_CAMADAS[t].nucleo)).toBe(true);
    expect((['roof', 'ceiling'] as const).some((t) => COLUNAS_CAMADAS[t].prioridade || COLUNAS_CAMADAS[t].nucleo)).toBe(false);
  });
  it('término na junção só em piso e laje', () => {
    expect((Object.keys(COLUNAS_CAMADAS) as TipoCamadas[]).filter((t) => COLUNAS_CAMADAS[t].termino)).toEqual(['floor', 'slab']);
  });
  it('espessura mínima: parede aceita zero; os outros 1 mm, salvo a membrana', () => {
    expect(COLUNAS_CAMADAS.wall.espessuraMin('finish1')).toBe(0);
    expect(COLUNAS_CAMADAS.floor.espessuraMin('finish1')).toBe(0.001);
    expect(COLUNAS_CAMADAS.roof.espessuraMin('membrane')).toBe(0);
  });
  it('ponto de "mais" muda por prioridade; por término só onde há término', () => {
    const comTermino = { ...L('a'), termino: { tipo: 'recuo' } } as unknown as Layer;
    expect(camadaAlterada({ ...L('a'), priority: 3 }, 'wall')).toBe(true);
    expect(camadaAlterada(comTermino, 'floor')).toBe(true);
    expect(camadaAlterada(comTermino, 'roof')).toBe(false);
    expect(camadaAlterada(L('a'), 'floor')).toBe(false);
  });
});

describe('operações sobre a lista de camadas', () => {
  it('moverCamada troca vizinhas e para nos limites (mesmo resultado do botão de antes)', () => {
    expect(ids(moverCamada(base(), 1, -1))).toEqual(['b', 'a', 'c', 'd']);
    expect(ids(moverCamada(base(), 1, 1))).toEqual(['a', 'c', 'b', 'd']);
    expect(moverCamada(base(), 0, -1)).toBeNull();
    expect(moverCamada(base(), 3, 1)).toBeNull();
  });
  it('não altera a lista original', () => {
    const ls = base();
    moverCamada(ls, 0, 1);
    reordenarCamada(ls, 0, 3);
    removerCamada(ls, 0);
    expect(ids(ls)).toEqual(['a', 'b', 'c', 'd']);
  });
  it('removerCamada tira uma e nunca deixa o tipo vazio', () => {
    expect(ids(removerCamada(base(), 2))).toEqual(['a', 'b', 'd']);
    expect(removerCamada([L('a')], 0)).toBeNull();
    expect(removerCamada(base(), 9)).toBeNull();
  });
  it('reordenarCamada leva a camada para a posição (arrasto), para cima e para baixo', () => {
    expect(ids(reordenarCamada(base(), 0, 2))).toEqual(['b', 'c', 'a', 'd']);
    expect(ids(reordenarCamada(base(), 3, 0))).toEqual(['d', 'a', 'b', 'c']);
    expect(ids(reordenarCamada(base(), 1, 2))).toEqual(['a', 'c', 'b', 'd']);
  });
  it('reordenarCamada de uma vizinha dá o mesmo que moverCamada', () => {
    expect(reordenarCamada(base(), 1, 0)).toEqual(moverCamada(base(), 1, -1));
    expect(reordenarCamada(base(), 1, 2)).toEqual(moverCamada(base(), 1, 1));
  });
  it('reordenarCamada sem mudança ou fora dos limites devolve null (nenhum comando)', () => {
    expect(reordenarCamada(base(), 2, 2)).toBeNull();
    expect(reordenarCamada(base(), -1, 2)).toBeNull();
    expect(reordenarCamada(base(), 0, 4)).toBeNull();
  });
  it('editarCamada e trocarCamada só mexem na camada pedida', () => {
    const e = editarCamada(base(), 2, { thickness: 0.05, wraps: true });
    expect(e[2]).toMatchObject({ materialId: 'c', thickness: 0.05, wraps: true });
    expect(e[1]).toEqual(base()[1]);
    const next = L('z');
    expect(trocarCamada(base(), 0, next)[0]).toBe(next);
  });
  it('inserir em parede: reboco de 1 cm que envolve, logo depois do núcleo', () => {
    const out = inserirCamadaNova('wall', base(), ['m1']);
    expect(out).toHaveLength(5);
    expect(out[2]).toEqual({ function: 'substrate', materialId: 'mat_reboco', thickness: 0.01, wraps: true });
    expect(ids(out)).toEqual(['a', 'b', 'mat_reboco', 'c', 'd']);
  });
  it('inserir em piso, laje, telhado e forro: argamassa de 2 cm no fim, com o primeiro material do projeto', () => {
    for (const t of ['floor', 'slab', 'roof', 'ceiling'] as const) {
      const out = inserirCamadaNova(t, base(), ['m1', 'm2']);
      expect(out.at(-1)).toEqual({ function: 'substrate', materialId: 'm1', thickness: 0.02, wraps: false });
      expect(out).toHaveLength(5);
    }
    expect(inserirCamadaNova('floor', [], []).at(-1)?.materialId).toBe('mat_argamassa');
  });
});

describe('arrasto', () => {
  const fundos = [30, 60, 90, 120];
  it('o destino é a linha sob o cursor, limitado à primeira e à última', () => {
    expect(indiceAlvoArrasto(fundos, -50)).toBe(0);
    expect(indiceAlvoArrasto(fundos, 10)).toBe(0);
    expect(indiceAlvoArrasto(fundos, 45)).toBe(1);
    expect(indiceAlvoArrasto(fundos, 119)).toBe(3);
    expect(indiceAlvoArrasto(fundos, 500)).toBe(3);
    expect(indiceAlvoArrasto([], 5)).toBe(0);
  });
  it('arrastar a primeira camada até a linha 3 equivale a reordenar 0 -> 2', () => {
    const para = indiceAlvoArrasto(fundos, 80);
    expect(ids(reordenarCamada(base(), 0, para))).toEqual(['b', 'c', 'a', 'd']);
  });
});

describe('layout por largura do contêiner', () => {
  it('sem medida (0) fica no layout largo', () => {
    expect(modoTabelaCamadas(0)).toBe('largo');
  });
  it('abaixo do mínimo vira cartões; no mínimo ou acima, grade larga', () => {
    expect(modoTabelaCamadas(LARGURA_MIN_TABELA - 1)).toBe('estreito');
    expect(modoTabelaCamadas(LARGURA_MIN_TABELA)).toBe('largo');
  });
  it('a coluna Envolve exige mais largura', () => {
    expect(LARGURA_MIN_TABELA_ENVOLVE).toBeGreaterThan(LARGURA_MIN_TABELA);
    expect(modoTabelaCamadas(LARGURA_MIN_TABELA, true)).toBe('estreito');
    expect(modoTabelaCamadas(LARGURA_MIN_TABELA_ENVOLVE, true)).toBe('largo');
  });
});

describe('coluna Função da tabela de camadas', () => {
  const rotulos = ['Estrutura', 'Substrato', 'Isolamento', 'Membrana', 'Acabamento 1', 'Acabamento 2'];
  it('largura mínima pelo maior rótulo (12 caracteres), com folga da lista e do selo de prioridade', () => {
    expect(larguraMinFuncao(rotulos, false)).toBe(`calc(12ch + ${FOLGA_LISTA_PX}px)`);
    expect(larguraMinFuncao(rotulos, true)).toBe(`calc(12ch + ${FOLGA_LISTA_PX + FOLGA_SELO_PX}px)`);
  });
  it('acompanha o idioma: rótulos mais longos pedem mais coluna', () => {
    expect(larguraMinFuncao(['Insulation', 'Finish 2'], false)).toBe(`calc(10ch + ${FOLGA_LISTA_PX}px)`);
  });
});
