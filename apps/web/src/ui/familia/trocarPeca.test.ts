import { BIBLIOTECA_BASE, FAMILIA_ARMARIO, type Familia } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { aplicarPecaDaBiblioteca, pecasDaBiblioteca } from './trocarPeca.ts';

const clone = <T,>(x: T): T => structuredClone(x);
const SOFA = BIBLIOTECA_BASE.find((f) => f.id === 'fam_sofa')!;

describe('peças da biblioteca para troca', () => {
  it('lista uma entrada por família + peça, com chave estável', () => {
    const lista = pecasDaBiblioteca([SOFA, FAMILIA_ARMARIO]);
    expect(lista.length).toBe(SOFA.pecas.length + FAMILIA_ARMARIO.pecas.length);
    expect(lista[0]!.chave).toBe(`${SOFA.id}/${SOFA.pecas[0]!.id}`);
    expect(lista.every((o) => o.familiaId === SOFA.id || o.familiaId === FAMILIA_ARMARIO.id)).toBe(true);
  });
});

describe('aplicar peça da biblioteca', () => {
  it('copia a peça escolhida e mantém id e origem da peça atual', () => {
    const familia: Familia = clone(FAMILIA_ARMARIO);
    const alvo = familia.pecas.find((p) => p.id === 'latE')!;
    const origem = [...alvo.origem] as [string, string, string];
    const opcao = pecasDaBiblioteca([SOFA])[0]!;
    expect(aplicarPecaDaBiblioteca(familia, 'latE', opcao)).toBe('ok');
    const nova = familia.pecas.find((p) => p.id === 'latE')!;
    expect(nova.id).toBe('latE');
    expect(nova.origem).toEqual(origem);
    expect(nova.nome).toBe(opcao.peca.nome);
    expect(nova.papel).toBe(opcao.peca.papel);
    expect(nova.tamanho).toEqual(opcao.peca.tamanho);
  });

  it('não troca peça inexistente e devolve o motivo', () => {
    const familia: Familia = clone(FAMILIA_ARMARIO);
    const opcao = pecasDaBiblioteca([SOFA])[0]!;
    expect(aplicarPecaDaBiblioteca(familia, 'nao_existe', opcao)).toBe('nao_encontrada');
  });

  it('peça da caixaria é desvinculada antes da troca, para não ser sobrescrita', () => {
    const familia: Familia = clone(FAMILIA_ARMARIO);
    const id = familia.pecas[0]!.id;
    familia.pecas[0]!.id = `cx_${id}`;
    const opcao = pecasDaBiblioteca([SOFA])[0]!;
    expect(aplicarPecaDaBiblioteca(familia, `cx_${id}`, opcao)).toBe('ok');
    expect(familia.caixaria?.pecasDesvinculadas).toContain(`cx_${id}`);
  });

  it('trocar peça fora da caixaria não cria caixaria na família', () => {
    const familia: Familia = clone(FAMILIA_ARMARIO);
    delete familia.caixaria;
    familia.pecas[0]!.id = 'peca_manual';
    const opcao = pecasDaBiblioteca([SOFA])[0]!;
    expect(aplicarPecaDaBiblioteca(familia, 'peca_manual', opcao)).toBe('ok');
    expect(familia.caixaria).toBeUndefined();
    expect(familia.pecas[0]!.id).toBe('peca_manual');
    expect(familia.pecas[0]!.nome).toBe(opcao.peca.nome);
  });
});
