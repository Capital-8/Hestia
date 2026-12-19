import { describe, expect, it } from 'vitest';
import {
  criarFamiliaCaixaria,
  dividirVao,
  dividirVaoEmIguais,
  garantirCaixaria,
  removerPecaCaixaria,
} from './caixaria.ts';
import { compilarFrentes } from './caixariaFrentesCompilar.ts';
import { sincronizarCaixaria } from './caixariaCompilar.ts';
import { tentar } from './expressao.ts';
import { ativarFrentesPorArea, definirFrente, type FrenteModulo } from './frentesModulo.ts';
import { definirMedidaFinal } from './medidasFinais.ts';
import type { Familia, Peca } from './tipos.ts';
import type { Caixaria, Vao } from './tiposCaixaria.ts';

/*
 * Cenário de montagem: guarda-roupa de 6 portas em 2 níveis (3 colunas × 2 níveis).
 *
 * Caixa L 800, A 720, P 560, espessura 18, sem rodapé e sem tampo.
 * Interior: x de 18 a 782 (luz 764) e z de 18 a 702 (luz 684).
 * Três colunas iguais em x: faces das divisórias em 260,667/278,667 e 521,333/539,333.
 * Uma prateleira em cada coluna, a 360 mm da face interna de baixo: faces em 378/396.
 * Grade: xs [0, 260.667, 278.667, 521.333, 539.333, 800] e zs [0, 378, 396, 720].
 *
 * Áreas por folha (colunas da grade 0, 2 e 4; linhas 0 e 2):
 * - coluna 0: baixo gavetas (3) e cima porta de giro de 1 folha;
 * - coluna 1: baixo porta de correr de 2 folhas e cima porta de giro duplo;
 * - coluna 2: baixo gavetas (3) e cima porta de giro de 1 folha.
 *
 * Peças de frente pela regra escrita: 1 (giro 1 folha) + 3 (gavetas) + 2 (giro duplo) + 2 (correr) +
 * 1 (giro 1 folha) + 3 (gavetas) = 12.
 */

const L = 800;
const A = 720;
const P = 560;
const ESP = 18;
const REF = { L, A, P, esp: ESP };

interface LinhaFrente {
  y: number;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

/** Avalia uma fórmula das peças com as medidas indicadas. */
function avaliar(src: string, ref: { L: number; A: number; P: number; esp: number; i?: number } = REF): number {
  const r = tentar(src, { i: 1, ...ref });
  if (!r.ok) throw new Error(r.erro.message);
  return Number(r.valor);
}

/** Retângulo (mm) de uma peça de frente: x e z da origem, largura e altura; y é o plano da frente. */
function retangulo(p: Peca, ref: { L: number; A: number; P: number; esp: number } = REF): LinhaFrente & { id: string } {
  const x0 = avaliar(p.origem[0]!, ref);
  const y = avaliar(p.origem[1]!, ref);
  const z0 = avaliar(p.origem[2]!, ref);
  return {
    id: p.id,
    y,
    x0,
    x1: x0 + avaliar(p.tamanho[0]!, ref),
    z0,
    z1: z0 + avaliar(p.tamanho[1]!, ref),
  };
}

const pecasDeFrente = (f: Familia): Peca[] => f.pecas.filter((p) => p.id.startsWith('cx_frente_'));

/** Monta a árvore de 3 colunas × 2 níveis e ativa uma frente por folha (6 áreas). */
function cenario(): { f: Familia; cx: Caixaria; colunas: Vao[] } {
  const f = criarFamiliaCaixaria({ L, A, P });
  expect(dividirVaoEmIguais(f, 'raiz', 'x', 3)).toBeNull();
  const raiz = garantirCaixaria(f).raiz;
  for (const coluna of raiz.filhos!) {
    expect(dividirVao(f, coluna.id, 'z', 'fixo_inicio', 360)).toBeNull();
  }
  const cx = garantirCaixaria(f);
  expect(ativarFrentesPorArea(cx, { L, A })).toBeNull();
  return { f, cx, colunas: cx.raiz.filhos! };
}

/** Tipos das 6 áreas na ordem da árvore (coluna 0 baixo/cima, coluna 1 baixo/cima, coluna 2 baixo/cima). */
const TIPOS: readonly Partial<FrenteModulo>[] = [
  { tipo: 'gavetas', quantidade: 3 },
  { tipo: 'porta', abre: 'esquerda' },
  { tipo: 'porta', folhas: 2, correr: true },
  { tipo: 'porta', folhas: 2 },
  { tipo: 'gavetas', quantidade: 3 },
  { tipo: 'porta', abre: 'direita' },
];

/** Aplica os tipos às 6 áreas já ativadas e recompila as peças da família. */
function preencher(f: Familia, cx: Caixaria): void {
  cx.frentes!.frentes.forEach((base, k) => {
    expect(definirFrente(cx, { ...base, ...TIPOS[k]! }, 5, 3)).toBeNull();
  });
  sincronizarCaixaria(f);
}

describe('cenário de 6 portas em 2 níveis', () => {
  it('6 áreas por folha, 12 peças de frente e nenhum cruzamento de frentes no mesmo plano', () => {
    const { f, cx } = cenario();

    // A faixa de cada divisória/prateleira não é vão: colunas 1 e 3 e linha 1 ficam sem área.
    expect(cx.frentes!.frentes.map((x) => [x.area.c0, x.area.c1, x.area.r0, x.area.r1])).toEqual([
      [0, 0, 0, 0],
      [0, 0, 2, 2],
      [2, 2, 0, 0],
      [2, 2, 2, 2],
      [4, 4, 0, 0],
      [4, 4, 2, 2],
    ]);

    preencher(f, cx);
    const pecas = compilarFrentes(cx, L, A, P, ESP);
    // 12 frentes + 8 puxadores com forma (E10): 1 por porta de giro (2 nas de 2 folhas), 2 na de correr, 1 repetido por gavetas;
    // + 2 peças do trilho (inferior e superior) da porta de correr.
    expect(pecas).toHaveLength(22);

    // Contagem por área (literal da regra): 1 + 3 + 2 + 2 + 1 + 3.
    expect(cx.frentes!.frentes.map((x) => pecas.filter((p) => p.grupo === x.area.id).length)).toEqual([3, 1, 2, 2, 3, 1]);

    // Frentes no mesmo plano (mesmo y) não se cruzam: podem compartilhar x (gavetas empilhadas), mas então
    // os intervalos em z ficam separados. A ficha pedia x disjunto, o que não vale para gavetas da mesma coluna.
    const retangulos = pecas.map((p) => retangulo(p));
    for (let i = 0; i < retangulos.length; i++) {
      for (let j = i + 1; j < retangulos.length; j++) {
        const a = retangulos[i]!;
        const b = retangulos[j]!;
        if (a.y !== b.y) continue;
        const sobrepoeX = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 1e-6;
        const sobrepoeZ = Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > 1e-6;
        expect(sobrepoeX && sobrepoeZ, `${a.id} cruza ${b.id}`).toBe(false);
      }
    }
  });

  it('folga entre as frentes vizinhas das colunas 0 e 1 é 2 mm: borda direita em 268,667 e próxima em 270,667', () => {
    const { cx, colunas } = cenario();
    const [, c0Cima] = colunas[0]!.filhos!;
    const [, c1Cima] = colunas[1]!.filhos!;
    const frenteC0 = cx.frentes!.frentes.find((x) => x.id === `folha-${c0Cima!.id}`)!;
    const frenteC1 = cx.frentes!.frentes.find((x) => x.id === `folha-${c1Cima!.id}`)!;
    expect(definirFrente(cx, { ...frenteC0, tipo: 'porta', abre: 'esquerda' }, 5, 3)).toBeNull();
    expect(definirFrente(cx, { ...frenteC1, tipo: 'porta', folhas: 2 }, 5, 3)).toBeNull();

    const pecas = compilarFrentes(cx, L, A, P, ESP);
    const esquerda = retangulo(pecas.find((p) => p.grupo === frenteC0.area.id)!);
    const direita = retangulo(
      pecas
        .filter((p) => p.grupo === frenteC1.area.id)
        .sort((a, b) => avaliar(a.origem[0]!) - avaliar(b.origem[0]!))[0]!,
    );
    // O coeficiente 1/3 fica gravado com 6 decimais (0,333333), então a fórmula avalia 268,666406; o literal
    // calculado à mão é 268,667. A tolerância de 2 decimais cobre só esse arredondamento da fórmula.
    expect(esquerda.x1).toBeCloseTo(268.667, 2);
    expect(direita.x0).toBeCloseTo(270.667, 2);
    expect(direita.x0 - esquerda.x1).toBeCloseTo(2, 6);
  });

  it('com L 1200 as 12 peças continuam existindo e acompanham a medida', () => {
    const { f, cx } = cenario();
    preencher(f, cx);
    expect(pecasDeFrente(f)).toHaveLength(12);

    expect(definirMedidaFinal(f, 'L', 1200)).toBeNull();
    expect(pecasDeFrente(f)).toHaveLength(12);
    expect(f.parametros.find((p) => p.id === 'L')?.padrao).toBe(1200);
  });

  it('remover a prateleira de uma coluna funde os níveis da árvore sem deixar frente órfã: continuam 12', () => {
    const { f, cx } = cenario();
    preencher(f, cx);
    expect(pecasDeFrente(f)).toHaveLength(12);
    expect(f.pecas.filter((p) => p.id.startsWith('cx_prat_')).map((p) => p.id)).toEqual([
      'cx_prat_d3',
      'cx_prat_d4',
      'cx_prat_d5',
    ]);

    // Remove a prateleira da coluna 0 (d3). A árvore funde os dois níveis dessa coluna, mas as outras duas
    // colunas mantêm a prateleira: a grade em z continua [0, 378, 396, 720] e as duas áreas da coluna 0
    // continuam válidas. O registro de frentes não é remapeado nem apagado → 12 peças, nenhuma órfã.
    expect(removerPecaCaixaria(f, 'cx_prat_d3')).toBeNull();
    expect(cx.raiz.filhos![0]!.divisao).toBeUndefined();
    expect(cx.raiz.filhos![0]!.filhos).toBeUndefined();
    expect(cx.frentes!.frentes).toHaveLength(6);
    expect(pecasDeFrente(f)).toHaveLength(12);
  });
});
