import {
  criarFamiliaCaixaria,
  definirFrente,
  dividirVaoEmIguais,
  encontrarVao,
  resolverVaosCaixaria,
  type Familia,
} from '@hestia/model';
import type { CliqueVao3D } from '@hestia/render';
import { beforeEach, describe, expect, it } from 'vitest';
import { tratarCliquePortaGavetas } from './frente3dTipo.ts';
import { useFamilia } from './familiaStore.ts';

const estado = () => useFamilia.getState();

/** Duas folhas lado a lado (divisória no meio): a folha 0 é a coluna 0 da grade, a folha 1 a coluna 2. */
function familiaDuasColunas(): Familia {
  const base = criarFamiliaCaixaria();
  expect(dividirVaoEmIguais(base, 'raiz', 'x', 2)).toBeNull();
  return base;
}

/** Ids das folhas, da esquerda para a direita (o vão de cada coluna). */
function folhasEsquerdaDireita(f: Familia): string[] {
  return resolverVaosCaixaria(f, {})
    .filter((vao) => vao.folha)
    .sort((a, b) => a.min[0] - b.min[0])
    .map((vao) => vao.id);
}

/** Clique no 3D com os campos que o handler usa (vão, lado e posição). */
function clique(vaoId: string, ladoHorizontal: 'esquerda' | 'direita'): CliqueVao3D {
  return {
    vaoId,
    posicaoNormalizada: 0.5,
    medidaInicioMm: 0,
    medidaFimMm: 0,
    eixo: 'z',
    clientX: 0,
    clientY: 0,
    ladoHorizontal,
  };
}

/** Grava uma frente 'nenhuma' cobrindo as duas colunas (c0 0, c1 2) num passo de desfazer, como o Enter do modo Frente. */
function ativarFrenteDuasColunas(): void {
  const erro = estado().executar('Criar frente', (f) => {
    const cx = f.caixaria!;
    cx.frentes = { linhasExtras: [], frentes: [] };
    return definirFrente(cx, { id: 'tudo', area: { id: 'tudo', c0: 0, c1: 2, r0: 0, r1: 0 }, tipo: 'nenhuma' }, 3, 1);
  });
  expect(erro).toBeNull();
}

beforeEach(() => {
  estado().novaFamilia(familiaDuasColunas());
  estado().set({ modo3d: 'porta', vaosMarcados: [], folhasPorta: 1, correrPorta: false, qtdGavetas: 1 });
});

describe('Porta no 3D com frentes', () => {
  it('d) clique num vão coberto por frente de 2 colunas define o tipo dela como porta, sem mexer na árvore', () => {
    ativarFrenteDuasColunas();
    const [esq] = folhasEsquerdaDireita(estado().familia());
    const arvoreAntes = JSON.stringify(estado().familia().caixaria!.raiz);

    tratarCliquePortaGavetas(clique(esq!, 'direita'), {}, 'porta');

    const cx = estado().familia().caixaria!;
    expect(cx.frentes!.frentes).toEqual([
      { id: 'tudo', area: { id: 'tudo', c0: 0, c1: 2, r0: 0, r1: 0 }, tipo: 'porta', folhas: 1, abre: 'direita' },
    ]);
    expect(JSON.stringify(cx.raiz)).toBe(arvoreAntes);
    expect(JSON.stringify(cx.raiz)).not.toContain('preenchimento');
  });

  it('d) é um passo de desfazer: desfazer devolve a frente ao tipo anterior', () => {
    ativarFrenteDuasColunas();
    const [esq] = folhasEsquerdaDireita(estado().familia());
    tratarCliquePortaGavetas(clique(esq!, 'direita'), {}, 'porta');
    expect(estado().familia().caixaria!.frentes!.frentes[0]!.tipo).toBe('porta');
    estado().desfazer();
    expect(estado().familia().caixaria!.frentes!.frentes[0]!.tipo).toBe('nenhuma');
  });

  it('usa as folhas e o correr escolhidos na faixa', () => {
    ativarFrenteDuasColunas();
    const [esq] = folhasEsquerdaDireita(estado().familia());
    estado().set({ folhasPorta: 3, correrPorta: true });
    tratarCliquePortaGavetas(clique(esq!, 'esquerda'), {}, 'porta');
    expect(estado().familia().caixaria!.frentes!.frentes[0]).toMatchObject({ tipo: 'porta', folhas: 3, correr: true });
  });

  it('f) vão sem frente: cria a frente automática com a área do vão e o tipo (gavetas com a quantidade da faixa)', () => {
    const erro = estado().executar('Vazio', (f) => {
      f.caixaria!.frentes = { linhasExtras: [], frentes: [] };
      return null;
    });
    expect(erro).toBeNull();
    const [, dir] = folhasEsquerdaDireita(estado().familia());
    estado().set({ modo3d: 'gavetas', qtdGavetas: 4 });

    tratarCliquePortaGavetas(clique(dir!, 'esquerda'), {}, 'gavetas');

    expect(estado().familia().caixaria!.frentes!.frentes).toEqual([
      { id: 'area-c2-r0', area: { id: 'area-c2-r0', c0: 2, c1: 2, r0: 0, r1: 0 }, tipo: 'gavetas', quantidade: 4 },
    ]);
  });

  it('e) sem frentes, o clique segue o sistema antigo: preenche o vão com a porta', () => {
    const [esq] = folhasEsquerdaDireita(estado().familia());
    tratarCliquePortaGavetas(clique(esq!, 'esquerda'), {}, 'porta');
    const vao = encontrarVao(estado().familia().caixaria!.raiz, esq!)?.vao;
    expect(vao?.preenchimento).toBeDefined();
    expect(estado().familia().caixaria?.frentes).toBeUndefined();
  });
});

describe('N portas no 3D (estilo N folhas lado a lado)', () => {
  it('sem frentes: o clique põe N folhas de giro no espaço clicado (2 e 3 portas)', () => {
    const [esq, dir] = folhasEsquerdaDireita(estado().familia());
    estado().set({ estiloPorta: 'giro_n', nPortas: 3 });
    tratarCliquePortaGavetas(clique(esq!, 'esquerda'), {}, 'porta');
    expect(estado().familia().pecas.filter((p) => p.papel === 'porta' && p.grupo === esq)).toHaveLength(3);
    estado().set({ nPortas: 5 });
    tratarCliquePortaGavetas(clique(dir!, 'esquerda'), {}, 'porta');
    expect(estado().familia().pecas.filter((p) => p.papel === 'porta' && p.grupo === dir)).toHaveLength(5);
    expect(estado().familia().pecas.filter((p) => p.papel === 'porta')).toHaveLength(8);
  });

  it('é um passo de desfazer', () => {
    const [esq] = folhasEsquerdaDireita(estado().familia());
    estado().set({ estiloPorta: 'giro_n', nPortas: 4 });
    tratarCliquePortaGavetas(clique(esq!, 'esquerda'), {}, 'porta');
    estado().desfazer();
    expect(estado().familia().pecas.filter((p) => p.papel === 'porta')).toHaveLength(0);
  });

  it('com frentes: a frente do espaço ganha N folhas de giro', () => {
    ativarFrenteDuasColunas();
    const [esq] = folhasEsquerdaDireita(estado().familia());
    estado().set({ estiloPorta: 'giro_n', folhasPorta: 4, correrPorta: false });
    tratarCliquePortaGavetas(clique(esq!, 'esquerda'), {}, 'porta');
    expect(estado().familia().caixaria!.frentes!.frentes[0]).toMatchObject({ tipo: 'porta', folhas: 4, correr: false });
    expect(estado().familia().pecas.filter((p) => p.papel === 'porta')).toHaveLength(4);
  });
});
