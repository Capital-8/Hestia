import type { Component, Project } from './types.ts';
import type { CorCondutorQuadro } from './quadroTipos.ts';
import { corDoFioQuadro, type FuncaoFioQuadro } from './quadroFiacao.ts';
import { vistaFrontalDaFiacao, type LinhaListaFiacao } from './quadroFiacaoVista.ts';

/*
 * Lista de ligações da fiação do quadro (ficha elet-quadro-fiacao): rótulos das funções, CSV exportável e lista
 * tabular com a mesma rota do 3D. Pura, determinística e sem dependência de interface.
 */

export const FUNCOES_FIO_ROTULO_PT: Readonly<Record<FuncaoFioQuadro, string>> = {
  faseR: 'Fase R', faseS: 'Fase S', faseT: 'Fase T', neutro: 'Neutro', terra: 'Terra', comando: 'Comando', sinal: 'Sinal',
};

export function funcaoFioRotulo(funcao: FuncaoFioQuadro): string {
  return FUNCOES_FIO_ROTULO_PT[funcao] ?? funcao;
}

function celulaCsv(v: string | number | undefined): string {
  const s = v === undefined ? '' : String(v);
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Lista de ligações em CSV (nº/etiqueta, de, para, função, seção, cor, comprimento aproximado, circuito). */
export function exportarListaDeLigacoesCsv(p: Pick<Project, 'componentFamilies' | 'circuitosEletricos'>, c: Component, portas: Readonly<Record<string, string>> = {}): string {
  const vista = vistaFrontalDaFiacao(p, c, portas);
  const cabecalho = ['Nº do fio', 'De', 'Para', 'Função', 'Seção (mm²)', 'Cor', 'Comprimento aproximado (m)', 'Circuito']; // units-ok: cabeçalho do CSV de ligações, com valores em SI na unidade escrita
  const linhas = vista.lista.map((l) => [
    l.etiqueta, l.deNome, l.paraNome, funcaoFioRotulo(l.funcao), l.secaoMm2, l.cor,
    l.comprimentoAproximadoM, l.circuitoNome ?? l.circuitoId ?? '',
  ]);
  return [cabecalho, ...linhas].map((linha) => linha.map(celulaCsv).join(',')).join('\r\n');
}

/** Exporta a lista de ligações a partir das linhas já calculadas (útil para prancha/testes). */
export function listaDeLigacoesParaCsv(linhas: readonly LinhaListaFiacao[]): string {
  const cabecalho = ['Nº do fio', 'De', 'Para', 'Função', 'Seção (mm²)', 'Cor', 'Comprimento aproximado (m)', 'Circuito']; // units-ok: cabeçalho do CSV de ligações, com valores em SI na unidade escrita
  const corpo = linhas.map((l) => [
    l.etiqueta, l.deNome, l.paraNome, funcaoFioRotulo(l.funcao), l.secaoMm2, l.cor,
    l.comprimentoAproximadoM, l.circuitoNome ?? l.circuitoId ?? '',
  ]);
  return [cabecalho, ...corpo].map((linha) => linha.map(celulaCsv).join(',')).join('\r\n');
}

/** Lista de ligações (tabela exportável) da instância. */
export function listaDeLigacoesDoQuadro(p: Pick<Project, 'componentFamilies' | 'circuitosEletricos'>, c: Component): LinhaListaFiacao[] {
  return vistaFrontalDaFiacao(p, c).lista;
}

/** Cor padrão para uso externo (ex.: UI) sem precisar da instância. */
export function corPadraoDaFuncaoFio(funcao: FuncaoFioQuadro): CorCondutorQuadro {
  return corDoFioQuadro(funcao, undefined);
}

