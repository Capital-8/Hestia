import { describe, expect, it } from 'vitest';
import {
  comRegraDeVariante, conjuntoPadraoDoPrograma, criarConjuntoSimbolos, criarVarianteSimbolo, desenhoDaFamilia,
  desvincularSimbolo, duplicarSimboloPadrao, normalizarConjunto, normalizarRegrasVariantes, renomearSimbolo,
  restaurarSimboloPadrao, semRegraDeVariante, varianteDaRegra, varianteDoConjunto, vincularSimbolo,
  type ConjuntoSimbolos, type RegraVarianteSimbolo,
} from './index.ts';

const regras = (): RegraVarianteSimbolo[] => [
  { id: 'r1', familiaId: 'fam_x', variante: 'parede', tipoId: 'parede' },
  { id: 'r2', familiaId: 'fam_x', variante: 'teto', situacao: 'teto' },
  { id: 'r3', familiaId: 'fam_x', variante: 'baixa', alturaMinMm: 0, alturaMaxMm: 800 },
  { id: 'r4', familiaId: 'fam_x', variante: 'emergencia', situacao: 'emergencia' },
  { id: 'r5', familiaId: 'fam_x', variante: 'duas-teclas', tipoId: 'duplo' },
];

const conjunto = (id: string, extra: Partial<ConjuntoSimbolos> = {}): ConjuntoSimbolos => ({
  id, nome: id, origem: 'escritorio', escala: 'papel', desenhos: {}, ...extra,
});

describe('regras de variante do símbolo', () => {
  it('escolhe a primeira regra que combina por situação, tipo ou faixa de altura', () => {
    const r = regras();
    expect(varianteDaRegra(r, 'fam_x', { tipoId: 'parede' })).toBe('parede');
    expect(varianteDaRegra(r, 'fam_x', { situacao: 'teto' })).toBe('teto');
    expect(varianteDaRegra(r, 'fam_x', { alturaMm: 300 })).toBe('baixa');
    expect(varianteDaRegra(r, 'fam_x', { alturaMm: 1200 })).toBeUndefined();
    expect(varianteDaRegra(r, 'fam_x', { situacao: 'emergencia' })).toBe('emergencia');
    expect(varianteDaRegra(r, 'fam_x', { tipoId: 'duplo' })).toBe('duas-teclas');
    expect(varianteDaRegra(r, 'fam_y', { tipoId: 'parede' })).toBeUndefined();
  });

  it('valida regras, adiciona, troca e remove; regra inválida é recusada', () => {
    expect(normalizarRegrasVariantes([{ id: 'a', familiaId: 'f', variante: 'v', situacao: 'teto' }])).toHaveLength(1);
    expect(normalizarRegrasVariantes([{ id: 'a', familiaId: 'f', variante: 'v', situacao: 'invalida' }])).toBeNull();
    expect(normalizarRegrasVariantes([{ id: 'a', familiaId: 'f', variante: 'v', alturaMinMm: 200, alturaMaxMm: 100 }])).toBeNull();
    expect(normalizarRegrasVariantes([{ id: 'a', familiaId: 'f', variante: 'v' }])).toEqual([{ id: 'a', familiaId: 'f', variante: 'v' }]);
    let c = conjunto('c');
    expect(comRegraDeVariante(c, { id: 'r1', familiaId: 'f', variante: 'teto' })).not.toBeNull();
    c = comRegraDeVariante(c, { id: 'r1', familiaId: 'f', variante: 'teto' })!;
    c = comRegraDeVariante(c, { id: 'r2', familiaId: 'f', variante: 'piso', tipoId: 'piso' })!;
    expect(c.regrasVariantes?.map((r) => r.id)).toEqual(['r1', 'r2']);
    c = semRegraDeVariante(c, 'r1');
    expect(c.regrasVariantes?.map((r) => r.id)).toEqual(['r2']);
    expect(semRegraDeVariante(c, 'nao')).toBe(c);
    expect(semRegraDeVariante(c, 'r2').regrasVariantes).toBeUndefined();
  });

  it('a cadeia de fallback do conjunto encontra as regras do conjunto base', () => {
    const base = conjunto('base', { regrasVariantes: regras() });
    const filho = conjunto('filho', { fallbackId: 'base' });
    expect(varianteDoConjunto({ conjuntosSimbolos: [base, filho] }, filho, 'fam_x', { situacao: 'teto' })).toBe('teto');
  });

  it('a regra também vale para um desenho vinculado a outra família/tipo', () => {
    const c = vincularSimbolo(
      conjunto('c', {
        desenhos: { 'fam_origem#med': { id: 'd1', nome: 'D1', vistas: ['planta'], plano: 'xy', primitivos: [{ tipo: 'linha', de: [0, 0], ate: [1, 0] }] } },
      }),
      'fam_origem#med',
      { familiaId: 'fam_outra', tipoId: 'parede' },
    );
    const p = { conjuntosSimbolos: [c] };
    expect(desenhoDaFamilia(p, c.id, 'fam_outra', 'parede')?.id).toBe('d1');
    expect(desenhoDaFamilia(p, c.id, 'fam_outra')).toBeUndefined();
    expect(desenhoDaFamilia(p, c.id, 'fam_outra', 'outro')).toBeUndefined();
    const sem = desvincularSimbolo(c, 'fam_origem#med', 'fam_outra', 'parede');
    expect(desenhoDaFamilia({ conjuntosSimbolos: [sem] }, sem.id, 'fam_outra', 'parede')).toBeUndefined();
  });
});

describe('biblioteca do usuário: duplicar, renomear, restaurar e variantes', () => {
  it('duplica um símbolo do conjunto padrão sem compartilhar objetos', () => {
    const c = conjunto('c');
    const dup = duplicarSimboloPadrao(c, 'fam_inc_extintor_pqs', 'Extintor meu');
    expect(dup).not.toBeNull();
    const d = dup!.desenhos.fam_inc_extintor_pqs!;
    const padrao = conjuntoPadraoDoPrograma().desenhos.fam_inc_extintor_pqs!;
    expect(d.nome).toBe('Extintor meu');
    expect(d.id).not.toBe(padrao.id);
    expect(d.primitivos).toEqual(padrao.primitivos);
    expect(d.primitivos).not.toBe(padrao.primitivos);
    expect(d.primitivos[0]).not.toBe(padrao.primitivos[0]);
    expect(duplicarSimboloPadrao(c, 'fam_nao_existe')).toBeNull();
  });

  it('renomeia pelo id do desenho e ignora nome vazio ou id inexistente', () => {
    const dup = duplicarSimboloPadrao(conjunto('c'), 'fam_caixa_4x2', 'Caixa')!;
    const d = dup.desenhos.fam_caixa_4x2!;
    const r = renomearSimbolo(dup, d.id, '  Caixa nova  ');
    expect(r.desenhos.fam_caixa_4x2?.nome).toBe('Caixa nova');
    expect(renomearSimbolo(r, d.id, '   ')).toBe(r);
    expect(renomearSimbolo(r, 'nao_existe', 'X')).toBe(r);
  });

  it('restaura o padrão da chave e remove do usuário quando não há padrão', () => {
    const dup = duplicarSimboloPadrao(conjunto('c'), 'fam_inc_extintor_pqs', 'Meu')!;
    const restaurado = restaurarSimboloPadrao(dup, 'fam_inc_extintor_pqs');
    expect(restaurado.desenhos.fam_inc_extintor_pqs).toEqual(conjuntoPadraoDoPrograma().desenhos.fam_inc_extintor_pqs);
    const comCustom: ConjuntoSimbolos = { ...dup, desenhos: { ...dup.desenhos, fam_custom: { id: 'dc', nome: 'Custom', vistas: ['planta'], plano: 'xy', primitivos: [{ tipo: 'linha', de: [0, 0], ate: [1, 0] }] } } };
    const sem = restaurarSimboloPadrao(comCustom, 'fam_custom');
    expect(sem.desenhos.fam_custom).toBeUndefined();
  });

  it('cria variante copiando o desenho base e preserva regras na normalização do conjunto', () => {
    const c = criarConjuntoSimbolos('c', 'C', 'papel');
    const v = criarVarianteSimbolo(c, 'fam_interruptor_simples', 'tres-teclas', 'Interruptor 3 teclas');
    expect(v).not.toBeNull();
    expect(v!.desenhos['fam_interruptor_simples#tres-teclas']?.nome).toBe('Interruptor 3 teclas');
    expect(v!.desenhos['fam_interruptor_simples#tres-teclas']?.id).toContain('tres-teclas');
    const mesmo = criarVarianteSimbolo(v!, 'fam_interruptor_simples', 'tres-teclas');
    expect(mesmo).toBe(v);
    const comRegras = comRegraDeVariante(v!, { id: 'r1', familiaId: 'fam_interruptor_simples', variante: 'tres-teclas', situacao: 'tres-teclas' })!;
    const norm = normalizarConjunto(comRegras);
    expect(norm).toEqual(comRegras);
  });
});
