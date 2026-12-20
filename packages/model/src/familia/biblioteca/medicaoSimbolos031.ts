import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';

/*
 * Símbolos 2D de planta das peças de entrada de energia e medição (ficha elet-medicao). Grafismo próprio, em
 * coordenadas da família (mm), com `substituiGeometria: true`. Formas simples para o desenho não ficar pesado.
 */

function simboloPlanta(nome: string, primitivos: Primitivo2D[]): Simbolo2D {
  return { id: 'planta', nome, vistas: ['planta'], plano: 'xy', substituiGeometria: true, primitivos };
}

function retangulo(x0: string, y0: string, x1: string, y1: string): Primitivo2D {
  return { tipo: 'polilinha', pontos: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], fechada: true };
}

/** Caixa de medição: contorno na profundidade real (segue a montagem sobrepor/embutir), tampa interna e sigla. */
export function simboloCaixaMedicao031(): Simbolo2D {
  return simboloPlanta('Caixa de medição (planta)', [
    { tipo: 'mascara', pontos: [['0', 'yFront'], ['L', 'yFront'], ['L', 'yFront + P'], ['0', 'yFront + P']], borda: true },
    retangulo('L * 0.12', 'yFront + P * 0.12', 'L * 0.88', 'yFront + P * 0.88'),
    { tipo: 'linha', de: ['0', 'yFront'], ate: ['L', 'yFront + P'] },
    { tipo: 'texto', posicao: ['L / 2', 'yFront + P / 2'], texto: '"CM"', altura: 'min(L, P) * 0.22' },
  ]);
}

/** Caixa de passagem de entrada (sobrepor): face da parede em y = 0 e corpo até y = −P. */
export function simboloCaixaPassagemEntrada031(): Simbolo2D {
  return simboloPlanta('Caixa de passagem de entrada (planta)', [
    { tipo: 'mascara', pontos: [['0', '0 - P'], ['L', '0 - P'], ['L', '0'], ['0', '0']], borda: true },
    retangulo('L * 0.12', '0 - P * 0.88', 'L * 0.88', '0 - P * 0.12'),
    { tipo: 'linha', de: ['0', '0'], ate: ['L', '0 - P'] },
    { tipo: 'linha', de: ['0', '0 - P'], ate: ['L', '0'] },
    { tipo: 'texto', posicao: ['L / 2', '0 - P / 2'], texto: '"CE"', altura: 'min(L, P) * 0.22' },
  ]);
}

/** Disjuntor de entrada (sobrepor): face da parede em y = 0 e bloco na sala (y = −P..0), com alavanca diagonal. */
export function simboloDisjuntorEntrada031(): Simbolo2D {
  return simboloPlanta('Disjuntor de entrada (planta)', [
    { tipo: 'mascara', pontos: [['0', '0'], ['L', '0'], ['L', '0 - P'], ['0', '0 - P']], borda: true },
    { tipo: 'linha', de: ['L * 0.25', '0 - P * 0.78'], ate: ['L * 0.75', '0 - P * 0.22'] },
    { tipo: 'texto', posicao: ['L / 2', '0 - P / 2'], texto: '"D"', altura: 'min(L, P) * 0.35' },
  ]);
}

/** Caixa de inspeção de aterramento: quadrado com símbolo de terra e sigla. */
export function simboloCaixaAterramento031(): Simbolo2D {
  return simboloPlanta('Caixa de inspeção de aterramento (planta)', [
    { tipo: 'mascara', pontos: [['0', '0'], ['L', '0'], ['L', 'P'], ['0', 'P']], borda: true },
    retangulo('L * 0.12', 'P * 0.12', 'L * 0.88', 'P * 0.88'),
    { tipo: 'linha', de: ['L * 0.30', 'P * 0.52'], ate: ['L * 0.70', 'P * 0.52'] },
    { tipo: 'linha', de: ['L * 0.38', 'P * 0.42'], ate: ['L * 0.62', 'P * 0.42'] },
    { tipo: 'linha', de: ['L * 0.45', 'P * 0.32'], ate: ['L * 0.55', 'P * 0.32'] },
    { tipo: 'linha', de: ['L / 2', 'P * 0.52'], ate: ['L / 2', 'P * 0.74'] },
    { tipo: 'texto', posicao: ['L / 2', 'P * 0.18'], texto: '"AT"', altura: 'min(L, P) * 0.12' },
  ]);
}

/** Haste de aterramento: círculo da seção com as barras do símbolo de terra. */
export function simboloHasteAterramento031(): Simbolo2D {
  const cx = 'L / 2';
  const cy = 'P / 2';
  const r = 'min(L, P) * 0.32';
  return simboloPlanta('Haste de aterramento (planta)', [
    { tipo: 'circulo', centro: [cx, cy], raio: r },
    { tipo: 'linha', de: [`${cx} - ${r} * 0.8`, cy], ate: [`${cx} + ${r} * 0.8`, cy] },
    { tipo: 'linha', de: [`${cx} - ${r} * 0.5`, `(${cy}) + ${r} * 0.35`], ate: [`${cx} + ${r} * 0.5`, `(${cy}) + ${r} * 0.35`] },
    { tipo: 'linha', de: [`${cx} - ${r} * 0.2`, `(${cy}) + ${r} * 0.7`], ate: [`${cx} + ${r} * 0.2`, `(${cy}) + ${r} * 0.7`] },
  ]);
}

/** Pontalete de entrada: seção circular com eixo. */
export function simboloPontaleteEntrada031(): Simbolo2D {
  const cx = 'L / 2';
  const cy = 'P / 2';
  const r = 'min(L, P) * 0.35';
  return simboloPlanta('Pontalete de entrada (planta)', [
    { tipo: 'circulo', centro: [cx, cy], raio: r },
    { tipo: 'linha', de: [`${cx} - ${r}`, cy], ate: [`${cx} + ${r}`, cy] },
    { tipo: 'linha', de: [cx, `${cy} - ${r}`], ate: [cx, `${cy} + ${r}`] },
  ]);
}

/** Curva de entrada: caixa da curva (raio + raio do tubo) e o trecho central. */
export function simboloCurvaEntrada031(): Simbolo2D {
  const x0 = '0 - P / 2';
  const x1 = 'Rc';
  const y0 = '0 - P / 2';
  const y1 = 'P / 2';
  return simboloPlanta('Curva de entrada (planta)', [
    { tipo: 'mascara', pontos: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], borda: true },
    { tipo: 'linha', de: ['0', '0'], ate: ['Rc', '0'] },
    { tipo: 'linha', de: ['0', '0'], ate: ['0', `${y1}`] },
  ]);
}

/** Ponteira de entrada: círculo com bico lateral. */
export function simboloPonteiraEntrada031(): Simbolo2D {
  const cx = 'L / 2';
  const cy = 'P / 2';
  const r = 'min(L, P) * 0.4';
  return simboloPlanta('Ponteira de entrada (planta)', [
    { tipo: 'circulo', centro: [cx, cy], raio: r },
    { tipo: 'circulo', centro: [cx, cy], raio: 'min(L, P) * 0.2' },
    { tipo: 'linha', de: [cx, `${cy} - ${r}`], ate: [cx, 'P * 0.1'] },
  ]);
}
