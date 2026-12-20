import { eixoLocalYNoTeto } from './luminaria.ts';
import type { Component, HospedeiroDePecaPlaca, Project } from './types.ts';

/** Medida (mm) da peça por id (`L`, `A`...): instância, tipo ou padrão da família; `reserva` sem família. */
export function medidaMm(p: Project, c: Component, id: string, reserva: number): number {
  const valor = c.values?.[id];
  if (typeof valor === 'number' && Number.isFinite(valor) && valor > 0) return valor;
  const familia = p.componentFamilies?.[c.familyId];
  const tipo = familia?.tipos.find((x) => x.id === c.typeId);
  const doTipo = tipo?.valores[id];
  if (typeof doTipo === 'number' && Number.isFinite(doTipo) && doTipo > 0) return doTipo;
  const parametro = familia?.parametros.find((x) => x.id === id);
  const padrao = parametro?.padrao;
  return typeof padrao === 'number' && Number.isFinite(padrao) && padrao > 0 ? padrao : reserva;
}

/** Largura (mm) da peça: `L` da instância, do tipo ou o padrão da família; 80 mm sem família. */
export function larguraMm(p: Project, c: Component): number {
  return medidaMm(p, c, 'L', 80);
}

/** Medida numérica (mm) não negativa de um parâmetro existente na família: instância, tipo ou padrão. */
function medidaDoParametro(p: Project, c: Component, id: string): number | null {
  const familia = p.componentFamilies?.[c.familyId];
  if (!familia?.parametros.some((x) => x.id === id)) return null;
  const instancia = c.values?.[id];
  if (typeof instancia === 'number' && Number.isFinite(instancia) && instancia >= 0) return instancia;
  const tipo = familia.tipos.find((x) => x.id === c.typeId);
  const doTipo = tipo?.valores[id];
  if (typeof doTipo === 'number' && Number.isFinite(doTipo) && doTipo >= 0) return doTipo;
  const padrao = familia.parametros.find((x) => x.id === id)?.padrao;
  return typeof padrao === 'number' && Number.isFinite(padrao) && padrao >= 0 ? padrao : 0;
}

/** Faixa vertical local (mm) da peça de teto: em z (a partir de `hInst`) ou em y para caixas de geometria de parede. */
function medidasVerticaisDaPecaTeto(p: Project, c: Component): { minMm: number; maxMm: number } | null {
  const familia = p.componentFamilies?.[c.familyId];
  if (!familia?.montagemTeto) return null;
  const A = medidaDoParametro(p, c, 'A');
  if (A === null) {
    const doTipo = medidaMm(p, c, 'A', 0);
    if (!(doTipo > 0)) return null;
    if (eixoLocalYNoTeto(familia)) {
      const P = medidaDoParametro(p, c, 'P') ?? 0;
      return { minMm: 0, maxMm: P };
    }
    const base = medidaDoParametro(p, c, 'hInst') ?? 0;
    const extra = medidaDoParametro(p, c, 'HC') ?? 0;
    return { minMm: base, maxMm: base + doTipo + extra };
  }
  if (eixoLocalYNoTeto(familia)) {
    const P = medidaDoParametro(p, c, 'P') ?? A;
    return { minMm: 0, maxMm: P };
  }
  const base = medidaDoParametro(p, c, 'hInst') ?? 0;
  const extra = medidaDoParametro(p, c, 'HC') ?? 0;
  return { minMm: base, maxMm: base + A + extra };
}

export interface PoseTetoHospedada {
  z: number;
  inclinacao?: [number, number];
}

/**
 * Cota relativa ao nível e inclinação 3D da peça hospedada na face de laje/forro. Na face de baixo, a peça embutida
 * fica com a face inferior rente (corpo acima) e a sobreposta/pendurada encosta o topo; caixa de parede gira para o
 * eixo vertical (boca para baixo).
 */
export function poseDeTetoHospedada(
  p: Project,
  c: Component,
  h: HospedeiroDePecaPlaca,
  cota: number,
  elevacao: number,
  dentro: number,
): PoseTetoHospedada {
  const familia = p.componentFamilies?.[c.familyId];
  const montagem = familia?.montagemTeto;
  const inclinacao = familia && eixoLocalYNoTeto(familia) ? ([Math.PI / 2, Math.PI / 2] as [number, number]) : undefined;
  if (montagem && h.face === 'baixo') {
    const medidas = medidasVerticaisDaPecaTeto(p, c);
    const minMm = medidas?.minMm ?? 0;
    const maxMm = medidas?.maxMm ?? medidaMm(p, c, 'A', 0);
    const espessura = montagem.modo === 'embutida'
      ? (typeof montagem.espessuraMm === 'number' && Number.isFinite(montagem.espessuraMm) && montagem.espessuraMm >= 0 ? montagem.espessuraMm : 0)
      : 0;
    const deslocamentoMm = montagem.modo === 'embutida' ? minMm + espessura : maxMm;
    return {
      z: cota - elevacao - deslocamentoMm / 1000 + dentro,
      ...(inclinacao ? { inclinacao } : {}),
    };
  }
  if (montagem) {
    const medidas = medidasVerticaisDaPecaTeto(p, c);
    const minMm = medidas?.minMm ?? 0;
    return {
      z: cota - elevacao - minMm / 1000 - dentro,
      ...(inclinacao ? { inclinacao } : {}),
    };
  }
  return { z: (h.face === 'baixo' ? cota + dentro : cota - dentro) - elevacao };
}
