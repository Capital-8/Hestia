import { describe, expect, it } from 'vitest';
import { createEmptyProject } from './defaults.ts';
import { DETALHES_PREVENTIVO, definicaoDoDetalhePreventivo, ehDetalhePreventivoId, valorDetalhePreventivoIssue, valoresDoDetalhePreventivo } from './detalhesPreventivo.ts';
import { viewSourceIssue } from './sheetCommands.ts';
import { LANGS } from './i18n.ts';

/* Detalhes construtivos do preventivo: definição, faixa dos valores (valor típico, conferir) e validação da fonte da vista. */

describe('definição dos detalhes', () => {
  it('são sete, com escala e parâmetros com padrão dentro da faixa', () => {
    expect(DETALHES_PREVENTIVO).toHaveLength(7);
    for (const d of DETALHES_PREVENTIVO) {
      expect(d.escala).toBeGreaterThan(0);
      expect(d.parametros.length).toBeGreaterThan(2);
      expect(new Set(d.parametros.map((q) => q.id)).size).toBe(d.parametros.length);
      for (const q of d.parametros) {
        expect(q.padrao, `${d.id}.${q.id}`).toBeGreaterThanOrEqual(q.min);
        expect(q.padrao, `${d.id}.${q.id}`).toBeLessThanOrEqual(q.max);
        expect(q.passo).toBeGreaterThan(0);
      }
    }
  });

  it('valores: padrão sem edição, o editado dentro da faixa, limite na faixa e chave desconhecida ignorada', () => {
    const base = valoresDoDetalhePreventivo('abrigo-gas');
    expect(base.abrigoLargura).toBe(1200);
    expect(valoresDoDetalhePreventivo('abrigo-gas', { abrigoLargura: 1500 }).abrigoLargura).toBe(1500);
    expect(valoresDoDetalhePreventivo('abrigo-gas', { abrigoLargura: 99999 }).abrigoLargura).toBe(2000);
    expect(valoresDoDetalhePreventivo('abrigo-gas', { abrigoLargura: Number.NaN }).abrigoLargura).toBe(1200);
    expect(Object.keys(valoresDoDetalhePreventivo('abrigo-gas', { outraCoisa: 1 }))).toEqual(Object.keys(base));
  });

  it('ehDetalhePreventivoId e definicaoDoDetalhePreventivo', () => {
    expect(ehDetalhePreventivoId('registro-recalque')).toBe(true);
    expect(ehDetalhePreventivoId('x')).toBe(false);
    expect(definicaoDoDetalhePreventivo('registro-recalque').escala).toBe(10);
  });
});

describe('validação da fonte da vista', () => {
  const p = createEmptyProject('t');
  const lv = p.levels[0]!.id;

  it('aceita detalhe com valores na faixa e plano de emergência de nível existente', () => {
    expect(viewSourceIssue(p, { kind: 'detalhePreventivo', detalhe: 'abrigo-gas', valores: { abrigoLargura: 1500 } })).toBeNull();
    expect(viewSourceIssue(p, { kind: 'planoEmergencia', levelId: lv })).toBeNull();
  });

  it('recusa detalhe desconhecido, parâmetro desconhecido, valor fora da faixa e nível inexistente, no idioma pedido', () => {
    expect(viewSourceIssue(p, { kind: 'detalhePreventivo', detalhe: 'nada' as never })).toBeTruthy();
    expect(viewSourceIssue(p, { kind: 'detalhePreventivo', detalhe: 'abrigo-gas', valores: { xyz: 1 } })).toBeTruthy();
    expect(viewSourceIssue(p, { kind: 'detalhePreventivo', detalhe: 'abrigo-gas', valores: { abrigoLargura: 5 } })).toBeTruthy();
    expect(viewSourceIssue(p, { kind: 'planoEmergencia', levelId: 'nao_existe' })).toBeTruthy();
    const mensagens = new Set(LANGS.map((l) => valorDetalhePreventivoIssue('abrigo-gas', 'abrigoLargura', 5, l)));
    expect(mensagens.size).toBeGreaterThanOrEqual(6); // um texto por idioma (alguns idiomas podem repetir o termo)
    for (const m of mensagens) expect(m).toMatch(/abrigoLargura/);
  });
});
