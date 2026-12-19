import { describe, expect, it } from 'vitest';
import {
  criarFamiliaCaixaria,
  dividirVao,
  dividirVaoEmIguais,
  garantirCaixaria,
  removerDivisao,
  sincronizarCaixaria,
  type Familia,
} from './index.ts';
import { desenharPortaNaFachada, retanguloFinalDaFrente } from './fachada.ts';
import { desenharGavetasNaFachada } from './fachadaGaveta.ts';
import { HistoricoFamilia } from './historico.ts';
import { definirMedidaFinal } from './medidasFinais.ts';

/*
 * D1: dividir/remover depois de desenhar a porta mantém a frente na MESMA região física.
 * Estante 800 × 2100 × 560, 6 partes: grade z = [0, 347, 365, 694, 712, 1041, 1059, 1388, 1406, 1735, 1753, 2100].
 * Valores em mm conferidos à mão a partir das faces das prateleiras (esp 18, folga 2, sobreposta).
 */

const P = 560;
const ESP = 18;
const M = { L: 800, A: 2100, esp: ESP };

function estanteSeisPartes(): Familia {
  const f = criarFamiliaCaixaria({ L: 800, A: 720, P });
  expect(definirMedidaFinal(f, 'A', 2100)).toBeNull();
  expect(dividirVaoEmIguais(f, 'raiz', 'z', 6)).toBeNull();
  return f;
}

function portaAlta(f: Familia): string {
  const r = desenharPortaNaFachada(f.caixaria!, { x0: 0, x1: 800, z0: 347, z1: 1735 }, { folhas: 1 }, M);
  expect(r.erro).toBeNull();
  sincronizarCaixaria(f);
  return r.id!;
}

function retDaFrente(f: Familia, id: string, medidas = M) {
  const frente = f.caixaria!.frentes!.frentes.find((x) => x.id === id)!;
  return retanguloFinalDaFrente(f.caixaria!, frente, medidas);
}

describe('D1: frentes preservadas ao mudar as divisões', () => {
  it('porta alta de 796 × 1386 em 357..1743 continua igual depois de acrescentar uma prateleira', () => {
    const f = estanteSeisPartes();
    const id = portaAlta(f);
    expect(retDaFrente(f, id)).toEqual({ x0: 2, x1: 798, z0: 357, z1: 1743 });

    expect(dividirVao(f, 'raiz', 'z', 'proporcional', 0.5)).toBeNull();
    expect(retDaFrente(f, id)).toEqual({ x0: 2, x1: 798, z0: 357, z1: 1743 });
  });

  it('prateleira acrescentada no vão abaixo da porta não desloca nem encolhe a porta', () => {
    const f = estanteSeisPartes();
    const id = portaAlta(f);
    const baixo = f.caixaria!.raiz.filhos![0]!.id;
    expect(dividirVao(f, baixo, 'z', 'proporcional', 0.5)).toBeNull();
    expect(retDaFrente(f, id)).toEqual({ x0: 2, x1: 798, z0: 357, z1: 1743 });
  });

  it('prateleira antes de desenhar a porta e mais uma depois mantêm a porta alta 796 × 1386', () => {
    const f = estanteSeisPartes();
    expect(dividirVao(f, 'raiz', 'z', 'proporcional', 0.75)).toBeNull();
    const id = portaAlta(f);
    expect(retDaFrente(f, id)).toEqual({ x0: 2, x1: 798, z0: 354, z1: 1734 });
    expect(dividirVao(f, 'raiz', 'z', 'proporcional', 0.25)).toBeNull();
    expect(retDaFrente(f, id)).toEqual({ x0: 2, x1: 798, z0: 354, z1: 1734 });
  });

  it('porta alta continua igual depois de "4 partes" e depois de remover a divisão', () => {
    const f = estanteSeisPartes();
    const id = portaAlta(f);
    expect(dividirVaoEmIguais(f, 'raiz', 'z', 4)).toBeNull();
    expect(retDaFrente(f, id)).toEqual({ x0: 2, x1: 798, z0: 357, z1: 1743 });
    expect(removerDivisao(f, 'raiz')).toBeNull();
    expect(retDaFrente(f, id)).toEqual({ x0: 2, x1: 798, z0: 357, z1: 1743 });
  });

  it('divisória acrescentada no vão acima não corta a largura da porta (continua 796 mm)', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 800, P });
    const m800 = { L: 800, A: 800, esp: ESP };
    expect(dividirVaoEmIguais(f, 'raiz', 'z', 2)).toBeNull();
    const r = desenharPortaNaFachada(f.caixaria!, { x0: 0, x1: 800, z0: 0, z1: 391 }, {}, m800);
    expect(r.erro).toBeNull();
    const id = r.id!;
    sincronizarCaixaria(f);
    expect(retDaFrente(f, id, m800)).toEqual({ x0: 2, x1: 798, z0: 2, z1: 399 });

    const cima = f.caixaria!.raiz.filhos![1]!.id;
    expect(dividirVaoEmIguais(f, cima, 'x', 2)).toBeNull();
    expect(retDaFrente(f, id, m800)).toEqual({ x0: 2, x1: 798, z0: 2, z1: 399 });
  });

  it('frente de gaveta também mantém a mesma região depois de dividir o móvel', () => {
    const f = estanteSeisPartes();
    const r = desenharGavetasNaFachada(f.caixaria!, { x0: 0, x1: 800, z0: 0, z1: 694 }, { quantidade: 1 }, M);
    expect(r.erro).toBeNull();
    const id = r.ids![0]!;
    sincronizarCaixaria(f);
    expect(retDaFrente(f, id)).toEqual({ x0: 2, x1: 798, z0: 2, z1: 702 });
    expect(dividirVao(f, 'raiz', 'z', 'proporcional', 0.5)).toBeNull();
    expect(retDaFrente(f, id)).toEqual({ x0: 2, x1: 798, z0: 2, z1: 702 });
  });

  it('desfazer volta ao estado anterior da árvore e das frentes', () => {
    const f = estanteSeisPartes();
    const id = portaAlta(f);
    const h = new HistoricoFamilia<Familia>(f);
    const antes = JSON.stringify(h.atual);
    h.exec('acrescentar prateleira', (rascunho) => {
      expect(dividirVao(rascunho as Familia, 'raiz', 'z', 'proporcional', 0.5)).toBeNull();
    });
    expect(JSON.stringify(h.atual)).not.toBe(antes);
    expect(retDaFrente(h.atual, id)).toEqual({ x0: 2, x1: 798, z0: 357, z1: 1743 });
    expect(h.desfazer()).toBe(true);
    expect(JSON.stringify(h.atual)).toBe(antes);
    expect(retDaFrente(h.atual, id)).toEqual({ x0: 2, x1: 798, z0: 357, z1: 1743 });
  });

  it('área inválida avisa com mensagem clara e a operação não altera a árvore', () => {
    const f = estanteSeisPartes();
    const id = portaAlta(f);
    const cx = garantirCaixaria(f);
    const arvoreAntes = JSON.stringify(cx.raiz);
    cx.frentes!.frentes[0]!.area = { id: 'x', c0: 0, c1: 99, r0: 0, r1: 0 };
    const erro = dividirVaoEmIguais(f, 'raiz', 'z', 4);
    expect(erro).toMatch(/não foi possível manter as frentes/);
    expect(JSON.stringify(cx.raiz)).toBe(arvoreAntes);
    expect(cx.raiz.filhos).toHaveLength(6);
    expect(cx.frentes!.frentes[0]!.id).toBe(id);
  });
});
