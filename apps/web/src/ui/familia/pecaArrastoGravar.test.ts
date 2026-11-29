import { resolverFamilia } from '@hestia/engine';
import { criarFamiliaCaixaria, dividirVao, definirMedidaFinal, resolverVaosCaixaria, ajusteDaPeca } from '@hestia/model';
import { beforeEach, describe, expect, it } from 'vitest';
import { useFamilia } from './familiaStore.ts';
import {
  contextoDaDivisao,
  gravarEspacoDaDivisao,
  gravarFaceDaPeca,
  gravarFixarMedida,
  gravarMedidaDaPeca,
  gravarSoltarAjuste,
} from './pecaArrastoGravar.ts';

const estado = () => useFamilia.getState();
const resolver = () => resolverFamilia(estado().familia(), {});
const prat = () => resolver().pecas.find((p) => p.id.startsWith('cx_prat_'))!;
const largura = (): number => Math.round(prat().extensao[0]! * 1e6) / 1e3;

beforeEach(() => {
  const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
  dividirVao(f, 'raiz', 'z', 'proporcional', 0.5);
  estado().novaFamilia(f);
  estado().ocultar();
});

describe('gravação do arraste: um passo de desfazer cada', () => {
  it('soltar o arraste de uma face grava ajuste relativo e desfaz de uma vez', () => {
    const id = prat().id;
    expect(largura()).toBe(764);
    expect(gravarFaceDaPeca(id, 0, 'max', 36, 764)).toBeNull();
    expect(largura()).toBe(800);
    expect(estado().historico.rotuloDesfazer).toBe('Redimensionar peça');
    estado().desfazer();
    expect(largura()).toBe(764);
    expect(ajusteDaPeca(estado().familia(), id)).toBeUndefined();
  });

  it('o ajuste relativo sobrevive a mudar L do móvel', () => {
    const id = prat().id;
    gravarFaceDaPeca(id, 0, 'max', 50, 764);
    expect(estado().executar('Medidas finais', (f) => definirMedidaFinal(f, 'L', 1000))).toBeNull();
    expect(largura()).toBe(1000 - 36 + 50);
  });

  it('medida digitada (Enter) leva a peça ao total exato', () => {
    expect(gravarMedidaDaPeca(prat().id, 0, 'max', 600, 764)).toBeNull();
    expect(largura()).toBe(600);
  });

  it('fixar medida: a peça deixa de acompanhar o módulo; voltar ao automático solta', () => {
    const id = prat().id;
    gravarFaceDaPeca(id, 0, 'max', 50, 764);
    expect(gravarFixarMedida(prat())).toBeNull();
    estado().executar('Medidas finais', (f) => definirMedidaFinal(f, 'L', 1000));
    expect(largura()).toBe(814);
    expect(gravarSoltarAjuste(id)).toBeNull();
    expect(largura()).toBe(1000 - 36);
  });

  it('mover divisória: contexto e cota gravados em um passo', () => {
    const p = prat();
    const f = estado().familia();
    const vaos = resolverVaosCaixaria(f, {});
    const c = contextoDaDivisao(f, p.id, p, vaos)!;
    expect(c.eixo).toBe('z');
    expect(c.spanMm).toBeCloseTo(684, 3);
    expect(c.espacoMm).toBeCloseTo(333, 3);
    expect(gravarEspacoDaDivisao(c, 250)).toBeNull();
    const depois = prat();
    expect(depois.origem[2]! * 1000).toBeCloseTo(18 + 250, 2);
    estado().desfazer();
    expect(prat().origem[2]! * 1000).toBeCloseTo(18 + 333, 2);
  });
});
