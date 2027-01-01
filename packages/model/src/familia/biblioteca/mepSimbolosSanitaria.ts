import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { simboloComMascara } from './mepCorposLoucas.ts';

/*
 * Símbolos 2D arquitetônicos limpos para tanque de lavar e louças sanitárias em planta baixa.
 */

function arcoOval(cx: string, cy: string, rx: string, ry: string, deRad: number, ateRad: number, passos: number): [string, string][] {
  const pts: [string, string][] = [];
  for (let i = 0; i <= passos; i++) {
    const a = deRad + ((ateRad - deRad) * i) / passos;
    const c = Math.cos(a).toFixed(4); // units-ok: expressão geométrica paramétrica
    const s = Math.sin(a).toFixed(4); // units-ok: expressão geométrica paramétrica
    pts.push([`(${cx}) + (${rx}) * ${c}`, `(${cy}) + (${ry}) * ${s}`]);
  }
  return pts;
}

/** Retângulo de cantos chanfrados/suavizados para representar cubas em planta. */
function poligonoCubaSuave(x0: string, y0: string, x1: string, y1: string, r: string): Primitivo2D {
  const pts: [string, string][] = [
    [`(${x0}) + (${r})`, y0],
    [`(${x1}) - (${r})`, y0],
    [x1, `(${y0}) + (${r})`],
    [x1, `(${y1}) - (${r})`],
    [`(${x1}) - (${r})`, y1],
    [`(${x0}) + (${r})`, y1],
    [x0, `(${y1}) - (${r})`],
    [x0, `(${y0}) + (${r})`],
  ];
  return { tipo: 'polilinha', pontos: pts, fechada: true };
}

/** Válvula de escoamento concêntrica com cruzamento interno discreto. */
function valvula(cx: string, cy: string, rExt: string, rInt: string): Primitivo2D[] {
  return [
    { tipo: 'circulo', centro: [cx, cy], raio: rExt },
    { tipo: 'circulo', centro: [cx, cy], raio: rInt },
    { tipo: 'linha', de: [`(${cx}) - (${rInt})`, cy], ate: [`(${cx}) + (${rInt})`, cy] },
    { tipo: 'linha', de: [cx, `(${cy}) - (${rInt})`], ate: [cx, `(${cy}) + (${rInt})`] },
  ];
}

/** Tanque de lavar roupa em planta: contorno, cuba ampla, frisos de esfregador, válvula concêntrica e torneira traseira. */
export function simboloTanqueLavarPlanta(): Simbolo2D {
  const x0 = 'L * 0.10';
  const x1 = 'L * 0.90';
  const y0 = 'P * 0.10';
  const y1 = 'P * 0.80';
  const extra: Primitivo2D[] = [
    poligonoCubaSuave(x0, y0, x1, y1, '26'),
    ...valvula('L / 2', 'P * 0.473', '28', '13'),
    { tipo: 'circulo', centro: ['L / 2', 'P * 0.90'], raio: '16' },
    { tipo: 'linha', de: ['L / 2', 'P * 0.90'], ate: ['L / 2', 'P * 0.67'] },
  ];
  for (const f of ['0.14', '0.19', '0.24', '0.29']) {
    extra.push({ tipo: 'linha', de: ['L * 0.18', `P * ${f}`], ate: ['L * 0.82', `P * ${f}`] });
  }
  return simboloComMascara([['0', '0'], ['L', '0'], ['L', 'P'], ['0', 'P']], extra);
}

/** Bacia sanitária com caixa acoplada em planta: bojo frontal arredondado suave, abertura interna, dreno e caixa traseira. */
export function simboloBaciaSanitariaPlanta(fatorCaixaY: string, comBotao = false): Simbolo2D {
  const yCaixa = `P * ${fatorCaixaY}`;
  const cyBojo = `(${yCaixa}) * 0.56`;
  const rx = 'L * 0.48';
  const ry = `(${yCaixa}) * 0.54`;
  const contorno: [string, string][] = [
    ['0', 'P'],
    ['L', 'P'],
    ['L', yCaixa],
    ...arcoOval('L / 2', cyBojo, rx, ry, 0, -Math.PI, 24),
    ['0', yCaixa],
  ];
  const bojoInternoPts = arcoOval('L / 2', `(${yCaixa}) * 0.49`, 'L * 0.34', `(${yCaixa}) * 0.38`, 0, 2 * Math.PI * (23 / 24), 23);
  const extra: Primitivo2D[] = [
    { tipo: 'polilinha', pontos: [['0', yCaixa], ['L', yCaixa], ['L', 'P'], ['0', 'P']], fechada: true },
    { tipo: 'polilinha', pontos: bojoInternoPts, fechada: true },
    { tipo: 'circulo', centro: ['L / 2', `(${yCaixa}) * 0.44`], raio: 'L * 0.14' },
  ];
  if (comBotao) {
    extra.push({ tipo: 'circulo', centro: ['L / 2', `(${yCaixa} + P) / 2`], raio: '18' });
  }
  return simboloComMascara(contorno, extra);
}

/** Lavatório de parede em planta: contorno frontal chanfrado, cuba oval proporcional, válvula e torneira com bica. */
export function simboloLavatorioPlanta(): Simbolo2D {
  const contorno: [string, string][] = [
    ['0', 'P'],
    ['L', 'P'],
    ['L', 'P * 0.22'],
    ['L * 0.86', '0'],
    ['L * 0.14', '0'],
    ['0', 'P * 0.22'],
  ];
  const cubaPts = arcoOval('L / 2', 'P * 0.44', 'L * 0.38', 'P * 0.31', 0, 2 * Math.PI * (23 / 24), 23);
  return simboloComMascara(contorno, [
    { tipo: 'polilinha', pontos: cubaPts, fechada: true },
    ...valvula('L / 2', 'P * 0.44', '20', '9'),
    { tipo: 'circulo', centro: ['L / 2', 'P * 0.87'], raio: '16' },
    { tipo: 'linha', de: ['L / 2', 'P * 0.87'], ate: ['L / 2', 'P * 0.69'] },
  ]);
}

/** Pia de cozinha em planta: tampo, aba e fundo da cuba suavizados, válvula americana concêntrica, torneira e escorredor lateral. */
export function simboloPiaCozinhaPlanta(): Simbolo2D {
  const x0 = '(L - cL) / 2';
  const x1 = '(L + cL) / 2';
  const y0 = 'mf';
  const y1 = 'mf + cP';
  const extra: Primitivo2D[] = [
    poligonoCubaSuave(x0, y0, x1, y1, '24'),
    poligonoCubaSuave(`(${x0}) + 24`, `(${y0}) + 24`, `(${x1}) - 24`, `(${y1}) - 24`, '16'),
    ...valvula('L / 2', 'mf + cP / 2', '32', '15'),
    { tipo: 'circulo', centro: ['L / 2', 'P - 38'], raio: '18' },
    { tipo: 'linha', de: ['L / 2', 'P - 38'], ate: ['L / 2', 'mf + cP - 28'] },
  ];
  for (let k = 0; k < 5; k++) {
    const f = (0.14 + k * 0.18).toFixed(2); // units-ok: expressão geométrica paramétrica
    extra.push({
      tipo: 'linha',
      de: ['55', `mf + cP * ${f}`],
      ate: ['(L - cL) / 2 - 45', `mf + cP * ${f}`],
    });
  }
  return simboloComMascara([['0', '0'], ['L', '0'], ['L', 'P'], ['0', 'P']], extra);
}
