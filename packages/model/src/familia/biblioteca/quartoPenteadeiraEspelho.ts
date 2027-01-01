import type { Peca } from '../tipos.ts';
import type { Corpo } from '../tiposCorpo.ts';
import { aro, corpoLivre, disco, frente, moldura } from './eletroFormas.ts';
import { DO_CORPO, painel, type Acabada } from './moveisChapa.ts';
import { veioEmPe, type PecaDeMadeira } from './moveisMadeira.ts';
import { bloco, contornoElipse, FITA_PVC, placaX, placaY } from './novosApoio.ts';
import { ACAB_DISCO } from './quartoPenteadeiraMovel.ts';

/*
 * Espelho da penteadeira: painel em pé atrás do móvel e, na frente dele, a moldura de réguas (sem luz), a caixa de luz de 40 mm
 * com a frente furada para os bocais ou com a fita em volta do espelho, ou o disco do espelho redondo, que com luz ganha um calço
 * e a fita por trás. Espelho de 4 mm colado. As luzes são só a forma, sem ponto elétrico. Medidas em mm.
 */

export const REDONDO = 'espelho == "redondo"';
export const LUZ = '(espelho == "retangular" && luz != "nenhuma")';
export const LAMPADAS = '(espelho == "retangular" && luz == "lampadas")';
export const FITA_LED = '(espelho == "retangular" && luz == "fita")';
const SEM_LUZ = 'espelho == "retangular" && luz == "nenhuma"';
const HALO = `${REDONDO} && luz != "nenhuma"`;

const ESPELHO = 'comp_espelho';
const ACESA = 'comp_lampada_acesa_4000';
const DIFUSOR = 'comp_difusor_branco';
const MOLDURA: Acabada = { corte: 'corpo', visual: ACAB_DISCO };
const DISCO: Acabada = { corte: 'mat_porta', visual: ACAB_DISCO, chapa: 'mdf15' };
const F4 = { n: FITA_PVC, s: FITA_PVC, l: FITA_PVC, o: FITA_PVC };
const EM_PE = { veio: 'b' as const, emPe: true };
const BORDA = { raio: '2', aresta: '1.5' };

/** Frente da caixa de luz e frente do disco (a face onde o espelho é colado). */
const Y_LUZ = 'yP - pCx - 15';
const Y_DISCO = `yP - (${HALO} ? esp : 0) - 15`;
const WI = 'wE - 2 * bE';
const HI = 'hE - 2 * bE';

const caixaDeLuz: PecaDeMadeira[] = [
  painel('luzH', 'Régua da caixa de luz, em cima e embaixo', 'z', ['xE', 'yP - pCx', 'i == 1 ? zE : A - esp'], ['wE', 'pCx', 'esp'], MOLDURA, { papel: 'travessa', fita: { l: FITA_PVC, o: FITA_PVC }, quando: LUZ, repetir: '2' }),
  painel('luzV', 'Régua da caixa de luz, lados', 'x', ['i == 1 ? xE : xE + wE - esp', 'yP - pCx', 'zE + esp'], ['esp', 'pCx', 'hE - 2 * esp'], MOLDURA, { papel: 'travessa', ...EM_PE, quando: LUZ, repetir: '2' }),
  painel('luzFrente', 'Frente da caixa de luz (com os furos dos bocais, na de lâmpadas)', 'y', ['xE', Y_LUZ, 'zE'], ['wE', '15', 'hE'], DISCO, { papel: 'painel', ...EM_PE, fita: F4, quando: LUZ, ...BORDA }),
];

const molduraDeReguas: PecaDeMadeira[] = [
  painel('molduraH', 'Moldura do espelho, em cima e embaixo', 'y', ['xE', 'yP - esp', 'i == 1 ? zE : A - bE'], ['wE', 'esp', 'bE'], MOLDURA, { papel: 'travessa', fita: F4, quando: SEM_LUZ, repetir: '2', ...BORDA }),
  painel('molduraV', 'Moldura do espelho, lados', 'y', ['i == 1 ? xE : xE + wE - bE', 'yP - esp', 'zE + bE'], ['bE', 'esp', HI], MOLDURA, { papel: 'travessa', ...EM_PE, fita: { l: FITA_PVC, o: FITA_PVC }, quando: SEM_LUZ, repetir: '2', ...BORDA }),
];

/** Disco de MDF do espelho redondo, com a fita na volta toda. */
const discoDoEspelho: PecaDeMadeira = {
  peca: placaY('disco', 'Disco do espelho redondo', 'painel', 'L / 2 - dE / 2', Y_DISCO, 'A - dE', 'dE', 'dE', '15', DISCO.corte, {
    chapa: DISCO.chapa!, fita: F4, veio: 'b', quando: REDONDO, contorno: contornoElipse('dE', 'dE'),
  }),
  corpo: veioEmPe({
    ...disco('discoCorpo', 'Disco do espelho redondo', 'L / 2', 'A - dE / 2', `${Y_DISCO} + 15`, 'dE', '15', '2', ACAB_DISCO, { quando: REDONDO }),
    forma: { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: 'dE', segmentos: '72' }, comprimento: '15', arredondarArestas: '2' },
  }),
};

export const partesDoEspelho: PecaDeMadeira[] = [
  painel('painelE', 'Painel de trás do espelho (parafusado na travessa e na parede)', 'y', ['xE', 'yP', 'zCx'], ['wE', 'esp', `(${REDONDO} ? A - dE * 0.2 : A) - zCx`], DO_CORPO, { papel: 'painel', ...EM_PE, fita: F4 }),
  ...caixaDeLuz,
  ...molduraDeReguas,
  discoDoEspelho,
  painel('calco', 'Calço do espelho redondo', 'y', ['L / 2 - 100', 'yP - esp', 'A - dE * 0.7'], ['200', 'esp', 'dE * 0.4'], DO_CORPO, { papel: 'bloco', ...EM_PE, quando: HALO }),
];

/** Eixos das lâmpadas: subindo dos dois lados, canto a canto, e entre os cantos de cima. */
const xLados = (x: string): string => `xE + (i <= nV ? bE / 2 : wE - bE / 2)${x}`;
const zLados = (z: string): string => `zE + bE / 2 + (i - (i <= nV ? 1 : nV + 1)) * (hE - bE) / (nV - 1)${z}`;
const xCima = (x: string): string => `xE + bE / 2 + i * (wE - bE) / (nH + 1)${x}`;
const lampada = (id: string, nome: string, x: string, z: string, n: string): Peca =>
  bloco(id, nome, x, `${Y_LUZ} - 58`, z, '50', '58', '50', ACESA, { quando: LAMPADAS, repetir: n });

export const pecasDoEspelho: Peca[] = [
  placaY('espelhoQ', 'Espelho de 4 mm, colado', 'painel', 'xE + bE', `(${LUZ} ? ${Y_LUZ} : yP) - 4`, 'zE + bE', WI, HI, '4', ESPELHO, { quando: 'espelho == "retangular"' }),
  placaY('espelhoR', 'Espelho redondo de 4 mm, colado', 'painel', 'L / 2 - dE / 2 + 15', `${Y_DISCO} - 4`, 'A - dE + 15', 'dE - 30', 'dE - 30', '4', ESPELHO, { quando: REDONDO, contorno: contornoElipse('(dE - 30)', '(dE - 30)') }),
  lampada('lampadaL', 'Lâmpada globo com bocal, lados', xLados(' - 25'), zLados(' - 25'), '2 * nV'),
  lampada('lampadaC', 'Lâmpada globo com bocal, em cima', xCima(' - 25'), 'A - bE / 2 - 25', 'nH'),
  placaY('ledH', 'Perfil de LED, em cima e embaixo', 'generica', 'xE + bE - 16', `${Y_LUZ} - 4`, 'i == 1 ? zE + bE - 16 : A - bE + 4', `${WI} + 32`, '12', '4', DIFUSOR, { quando: FITA_LED, repetir: '2' }),
  placaX('ledV', 'Perfil de LED, lados', 'generica', 'i == 1 ? xE + bE - 16 : xE + wE - bE + 4', `${Y_LUZ} - 4`, 'zE + bE - 4', '4', `${HI} + 8`, '12', DIFUSOR, { quando: FITA_LED, repetir: '2' }),
];

/** Globo de 50 mm no bocal: revolução em torno do eixo que sai da frente. */
function corpoLampada(id: string, x: string, z: string, n: string): Corpo[] {
  const raio = (a: number): [string, string] => [String(Math.round(25 * Math.cos((a * Math.PI) / 180) * 100) / 100), String(Math.round((33 + 25 * Math.sin((a * Math.PI) / 180)) * 100) / 100)];
  const globo: Array<[string, string]> = [['0', '9'], ['13', '9'], ...[-58, -40, -20, 0, 20, 40, 60, 78].map(raio), ['0', '58']];
  const q = { quando: LAMPADAS, repetir: n };
  return [
    corpoLivre(`${id}Bocal`, 'Bocal da lâmpada', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '44', segmentos: '24' }, comprimento: '12', arredondarArestas: '3' }, [x, `${Y_LUZ} + 1`, z], 'comp_branco_eletrico', ['90', '0', '0'], q),
    corpoLivre(`${id}Globo`, 'Lâmpada globo', { tipo: 'revolucao', angulo: '360', segmentos: '20', perfil: { tipo: 'poligono', pontos: globo } }, [x, Y_LUZ, z], ACESA, ['90', '0', '0'], q),
  ];
}

export const corposDoEspelho: Corpo[] = [
  frente('espelhoQCorpo', 'Espelho', 'xE + bE', 'zE + bE', WI, HI, `${LUZ} ? ${Y_LUZ} + 0.5 : yP + 0.5`, '4.5', '1', '1', ESPELHO, { quando: 'espelho == "retangular"' }),
  disco('espelhoRCorpo', 'Espelho redondo', 'L / 2', 'A - dE / 2', `${Y_DISCO} + 0.5`, 'dE - 30', '4.5', '1', ESPELHO, { quando: REDONDO }),
  ...corpoLampada('lampadaL', xLados(''), zLados(''), '2 * nV'),
  ...corpoLampada('lampadaC', xCima(''), 'A - bE / 2', 'nH'),
  moldura('ledCorpo', 'Perfil de LED em volta do espelho', 'xE + bE - 16', 'zE + bE - 16', `${WI} + 32`, `${HI} + 32`, '12', `${Y_LUZ} + 0.5`, '4.5', '3', '1', DIFUSOR, { quando: FITA_LED }),
  aro('haloCorpo', 'Fita de LED atrás do espelho redondo', 'L / 2', 'A - dE / 2', 'yP - 2', 'dE - 50', 'dE - 74', 'esp - 4', '0', DIFUSOR, { quando: HALO }),
];
