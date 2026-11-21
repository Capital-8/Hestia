import {
  criarFamiliaCaixaria,
  dividirVao,
  dividirVaoEmIguais,
  resolverVaosCaixaria,
  type Familia,
} from '@hestia/model';
import { beforeEach, describe, expect, it } from 'vitest';
import { confirmarFrente, marcarOuDesmarcar, tratarCliqueFrente } from './frente3dClique.ts';
import { useFamilia } from './familiaStore.ts';

const estado = () => useFamilia.getState();

/** Vãos folha em ordem: da esquerda para a direita e, na mesma coluna, de baixo para cima. */
function folhasOrdenadas(f: Familia) {
  return resolverVaosCaixaria(f, {})
    .filter((vao) => vao.folha)
    .sort((a, b) => a.min[0] - b.min[0] || a.min[2] - b.min[2]);
}
const folhas = () => folhasOrdenadas(estado().familia());

/**
 * Três vãos lado a lado (duas divisórias). Na grade de células, o vão 0 é a célula 0, o vão 1 a célula 2 e o vão 2 a
 * célula 4; as células 1 e 3 são as faixas das divisórias.
 */
function familiaTresColunas(): Familia {
  const base = criarFamiliaCaixaria();
  expect(dividirVaoEmIguais(base, 'raiz', 'x', 3, 0)).toBeNull();
  return base;
}

beforeEach(() => {
  estado().novaFamilia(familiaTresColunas());
  estado().set({ modo3d: 'frente', vaosMarcados: [] });
});

describe('marcarOuDesmarcar', () => {
  it('marca um vão numa lista vazia', () => {
    expect(marcarOuDesmarcar([], 'a')).toEqual(['a']);
  });

  it('acumula: a marcação nova vai ao fim, a ordem antiga fica', () => {
    expect(marcarOuDesmarcar(['a'], 'b')).toEqual(['a', 'b']);
  });

  it('marcar de novo o mesmo vão desmarca; os outros ficam na ordem', () => {
    expect(marcarOuDesmarcar(['a', 'b'], 'a')).toEqual(['b']);
  });

  it('desmarcar o último deixa a lista vazia', () => {
    expect(marcarOuDesmarcar(['a'], 'a')).toEqual([]);
  });
});

describe('clique do modo Frente no 3D', () => {
  it('um clique marca o vão e não cria frente', () => {
    const vao = folhas()[0]!;
    expect(tratarCliqueFrente({ vaoId: vao.id, posicaoNormalizada: 0.5 }, {})).toBeNull();
    expect(estado().vaosMarcados).toEqual([vao.id]);
    expect(estado().familia().caixaria?.frentes?.frentes ?? []).toHaveLength(0);
  });

  it('clicar em outro vão acumula; clicar de novo num vão marcado desmarca só ele', () => {
    const [a, b] = folhas();
    tratarCliqueFrente({ vaoId: a!.id, posicaoNormalizada: 0.5 }, {});
    tratarCliqueFrente({ vaoId: b!.id, posicaoNormalizada: 0.5 }, {});
    expect(estado().vaosMarcados).toEqual([a!.id, b!.id]);
    tratarCliqueFrente({ vaoId: a!.id, posicaoNormalizada: 0.5 }, {});
    expect(estado().vaosMarcados).toEqual([b!.id]);
  });

  it('Alt+clique cria a linha horizontal, não marca o vão e não cria frente', () => {
    const vao = folhas()[0]!;
    expect(tratarCliqueFrente({ vaoId: vao.id, posicaoNormalizada: 0.5, alt: true }, {})).toBeNull();
    expect(estado().vaosMarcados).toEqual([]);
    expect(estado().familia().caixaria?.frentes?.linhasExtras).toHaveLength(1);
    expect(estado().familia().caixaria?.frentes?.frentes ?? []).toHaveLength(0);
  });

  it('Enter com v0, v1 e v2 marcados (a linha inteira) cria 1 frente nenhuma cobrindo c0 0 a c4, limpa a marcação e vira um passo de desfazer', () => {
    const [v0, v1, v2] = folhas();
    tratarCliqueFrente({ vaoId: v0!.id, posicaoNormalizada: 0.5 }, {});
    tratarCliqueFrente({ vaoId: v1!.id, posicaoNormalizada: 0.5 }, {});
    tratarCliqueFrente({ vaoId: v2!.id, posicaoNormalizada: 0.5 }, {});
    expect(confirmarFrente({})).toBeNull();
    const frentes = estado().familia().caixaria?.frentes?.frentes ?? [];
    expect(frentes).toHaveLength(1);
    expect(frentes[0]?.tipo).toBe('nenhuma');
    expect(frentes[0]?.area).toEqual({ id: 'area-c0-r0', c0: 0, c1: 4, r0: 0, r1: 0 });
    expect(estado().vaosMarcados).toEqual([]);
    expect(estado().historico.rotuloDesfazer).toBe('Criar frente');
    expect(estado().desfazer()).toBe(true);
    expect(estado().familia().caixaria?.frentes).toBeUndefined();
  });

  it('Enter com v0 e v2 marcados e o do meio (v1) de fora recusa: o v1 cai inteiro na caixa e não está marcado', () => {
    const [v0, , v2] = folhas();
    tratarCliqueFrente({ vaoId: v0!.id, posicaoNormalizada: 0.5 }, {});
    tratarCliqueFrente({ vaoId: v2!.id, posicaoNormalizada: 0.5 }, {});
    expect(confirmarFrente({})).toBe('os vãos marcados não formam um retângulo');
    expect(estado().familia().caixaria?.frentes?.frentes ?? []).toHaveLength(0);
    expect(estado().vaosMarcados).toEqual([v0!.id, v2!.id]);
  });

  it('Enter com um vão em diagonal marcado recusa com o aviso, não cria frente e mantém a marcação', () => {
    // Coluna do meio dividida em duas linhas: o vão de cima da coluna do meio fica em outra linha e outra coluna.
    const base = familiaTresColunas();
    const meio = folhasOrdenadas(base)[1]!;
    expect(dividirVao(base, meio.id, 'z', 'proporcional', 0.5, 0)).toBeNull();
    estado().novaFamilia(base);
    const doMeio = folhas().filter((vao) => vao.min[0] === meio.min[0]);
    const topo = doMeio.reduce((a, b) => (b.min[2] > a.min[2] ? b : a));
    const esquerda = folhas()[0]!;

    tratarCliqueFrente({ vaoId: esquerda.id, posicaoNormalizada: 0.5 }, {});
    tratarCliqueFrente({ vaoId: topo.id, posicaoNormalizada: 0.5 }, {});
    expect(confirmarFrente({})).toBe('os vãos marcados não formam um retângulo');
    expect(estado().familia().caixaria?.frentes?.frentes ?? []).toHaveLength(0);
    expect(estado().vaosMarcados).toEqual([esquerda.id, topo.id]);
  });

  it('Enter sem nenhum vão marcado não faz nada', () => {
    expect(confirmarFrente({})).toBeNull();
    expect(estado().familia().caixaria?.frentes?.frentes ?? []).toHaveLength(0);
    expect(estado().historico.rotuloDesfazer).not.toBe('Criar frente');
  });

  it('Escape (limpar) esvazia a marcação sem criar frente', () => {
    const [v0, v1] = folhas();
    tratarCliqueFrente({ vaoId: v0!.id, posicaoNormalizada: 0.5 }, {});
    tratarCliqueFrente({ vaoId: v1!.id, posicaoNormalizada: 0.5 }, {});
    estado().limparMarcados();
    expect(estado().vaosMarcados).toEqual([]);
    expect(estado().familia().caixaria?.frentes?.frentes ?? []).toHaveLength(0);
  });
});
