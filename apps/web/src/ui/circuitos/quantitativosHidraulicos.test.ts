import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { QuantitativosHidraulicos } from '@hestia/engine';
import { csvQuantitativoHidraulico, linhasQuantitativoHidraulico, textoDaConexao, textoDoTubo } from './quantitativosHidraulicosTexto.ts';
import { QuantitativosHidraulicosDialog } from '../dialogs/QuantitativosHidraulicosDialog.tsx';
import { ACTIONS } from '../ribbon/actions.ts';
import { ICONES_MEP } from '../iconesMep.ts';

/* Ficha F6c, item 3: texto, CSV, diálogo e botão do quantitativo hidráulico. */

const Q: QuantitativosHidraulicos = {
  tubos: [{ familiaId: 'fam_x', nome: 'Tubo de esgoto Krona', bitola: 100, trechos: 2, comprimentoM: 9.92, comprimentoBarraM: 6, barras: 2, sobraM: 2.08, cortesM: [5.96, 3.96] }],
  conexoes: [
    { familiaId: 'fam_l', nome: 'Luva de esgoto', categoria: 'luva', bitola: 100, bitola2: null, quantidade: 1 },
    { familiaId: 'fam_r', nome: 'Redução excêntrica', categoria: 'reducao', bitola: 100, bitola2: 75, quantidade: 2 },
  ],
  luvasDeEmenda: 1,
  totalTubosM: 9.92,
  totalBarras: 2,
  totalSobraM: 2.08,
};

describe('linhas e CSV do quantitativo hidráulico', () => {
  const linhas = linhasQuantitativoHidraulico(Q);
  it('uma linha de tubo, uma de barra, uma por conexão e o total', () => {
    expect(linhas.map((l) => l.grupo)).toEqual(['Tubo', 'Barra', 'Luva (emenda)', 'Redução', 'Total']);
  });
  it('a linha de barra traz as barras reais e a sobra', () => {
    const b = linhas.find((l) => l.grupo === 'Barra')!;
    expect(b.quantidade).toBe(2);
    expect(b.sobra).toBeCloseTo(2.08, 9);
    expect(b.item).toContain('barra de 6 m');
  });
  it('textos: tubo com a bitola e redução com as duas bitolas', () => {
    expect(textoDoTubo(Q.tubos[0]!)).toBe('Tubo de esgoto Krona, DN 100');
    expect(textoDaConexao(Q.conexoes[1]!)).toBe('Redução excêntrica, DN 100 x DN 75');
  });
  it('CSV com cabeçalho, separador ; e decimal com vírgula', () => {
    const csv = csvQuantitativoHidraulico(linhas);
    const ls = csv.split('\n');
    expect(ls[0]).toBe('Grupo;Item;Quantidade;Medida (m);Sobra (m)');
    expect(ls).toHaveLength(linhas.length + 1);
    expect(ls[2]).toContain('2,08');
  });
  it('campo com ponto e vírgula vai entre aspas', () => {
    const csv = csvQuantitativoHidraulico([{ grupo: 'Tubo', item: 'a;b', quantidade: 1, medida: null, sobra: null }]);
    expect(csv.split('\n')[1]).toBe('Tubo;"a;b";1;;');
  });
  it('projeto sem tubo não gera linha', () => {
    expect(linhasQuantitativoHidraulico({ tubos: [], conexoes: [], luvasDeEmenda: 0, totalTubosM: 0, totalBarras: 0, totalSobraM: 0 })).toEqual([]);
  });
});

describe('botão e ícone', () => {
  it('o botão Quantitativos hidráulicos existe com ícone MEP próprio, diferente do elétrico', () => {
    const a = ACTIONS.quantitativosHidraulicos;
    expect(a.icon).toBe('mepQuantitativosHidraulicos');
    expect(ICONES_MEP.mepQuantitativosHidraulicos).toBeTruthy();
    expect(ICONES_MEP.mepQuantitativosHidraulicos).not.toBe(ICONES_MEP.mepQuantitativosEletricos);
  });
  it('o diálogo é um componente de função', () => {
    expect(typeof QuantitativosHidraulicosDialog).toBe('function');
    expect(typeof createElement).toBe('function');
    expect(typeof renderToStaticMarkup).toBe('function');
  });
});
