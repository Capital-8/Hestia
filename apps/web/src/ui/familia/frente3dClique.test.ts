import { criarFamiliaCaixaria, dividirVao, resolverVaosCaixaria } from '@hestia/model';
import { beforeEach, describe, expect, it } from 'vitest';
import { tratarCliqueFrente } from './frente3dClique.ts';
import { useFamilia } from './familiaStore.ts';

const estado = () => useFamilia.getState();
const folhas = () => resolverVaosCaixaria(estado().familia(), {}).filter((vao) => vao.folha);

beforeEach(() => {
  const base = criarFamiliaCaixaria();
  expect(dividirVao(base, 'raiz', 'x', 'proporcional', 0.5, 0)).toBeNull();
  estado().novaFamilia(base);
  estado().set({ modo3d: 'frente', frenteVaoInicio: null });
});

describe('clique do modo Frente no 3D', () => {
  it('um clique numa família com divisória cria 1 frente nenhuma e um passo de desfazer', () => {
    const vao = folhas()[0]!;
    expect(tratarCliqueFrente({ vaoId: vao.id, posicaoNormalizada: 0.5 }, {})).toBeNull();
    const frentes = estado().familia().caixaria?.frentes?.frentes ?? [];
    expect(frentes).toHaveLength(1);
    expect(frentes[0]?.tipo).toBe('nenhuma');
    expect(estado().historico.rotuloDesfazer).toBe('Criar frente');
    expect(estado().desfazer()).toBe(true);
    expect(estado().familia().caixaria?.frentes).toBeUndefined();
  });

  it('dois cliques em vãos diferentes cobrem o meio com uma única frente', () => {
    const [a, b] = folhas();
    expect(a).toBeDefined();
    expect(b).toBeDefined();
    expect(tratarCliqueFrente({ vaoId: a!.id, posicaoNormalizada: 0.5 }, {})).toBeNull();
    expect(tratarCliqueFrente({ vaoId: b!.id, posicaoNormalizada: 0.5 }, {})).toBeNull();
    const frentes = estado().familia().caixaria?.frentes?.frentes ?? [];
    expect(frentes).toHaveLength(1);
    expect(frentes[0]?.area.c1).toBeGreaterThan(frentes[0]!.area.c0);
    expect(estado().frenteVaoInicio).toBeNull();
  });
});
