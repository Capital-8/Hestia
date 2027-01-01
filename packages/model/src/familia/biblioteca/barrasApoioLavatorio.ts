import type { Familia } from '../tipos.ts';
import type { Corpo, Ponto3 } from '../tiposCorpo.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { ACAB, acabamento, aviso, conferirDiametro, diametroDoTubo, ENTRA, fixacaoRedonda, foraDe, peca, raioNaParede, tipoDeFixacao, tubo } from './barrasApoioFormas.ts';
import { comForma } from './eletroFormas.ts';
import { linha } from './moveisSimbolos.ts';
import { bloco, comprimento, derivado, enumerado, nova } from './novosApoio.ts';

/*
 * Barras de apoio do lavatório, em três modelos:
 *
 * - Par de alças laterais, uma de cada lado: Deca Conforto 2373 de 30 cm (315 mm de saliência, 260 mm de altura). Outro tamanho de
 *   catálogo: 251 mm de saliência, 303 mm de altura e canopla de 79 mm (caderno do DER-ES); a Levevida vende de 20 a 40 cm.
 * - U em volta do lavatório: Sicmol 680 × 220 × 480 mm, tubo de 31,75 mm, quatro fixações; cada lado tem um pé que sai da fixação de
 *   baixo e sobe até o tubo. Raio das curvas e lugar do pé: estimativa pela foto.
 * - Par de barras verticais de 40 cm na parede, como as da barra reta.
 *
 * Norma: ABNT NBR 9050:2020, item 7.8.1 (uma barra de cada lado, horizontal ou vertical).
 */

const ALCAS = 'modelo == "alcas"';
const VERTICAL = 'modelo == "vertical"';
const FRONTAL = 'modelo == "frontal"';

const ZC = 'hInst + A - dC / 2';
const ZB = 'hInst + dC / 2';
const PAREDE = `P - ${ENTRA}`;
const LADOS: ReadonlyArray<readonly [string, string, string]> = [['E', 'esquerda', 'dC / 2'], ['D', 'direita', 'L - dC / 2']];

function corposLavatorio(): Corpo[] {
  const saida: Corpo[] = [];
  for (const [s, rotulo, x] of LADOS) {
    saida.push(
      tubo(`alca${s}`, `Alça ${rotulo}`, [[x, PAREDE, ZC], [x, 'D / 2', ZC], [x, 'D / 2', ZB], [x, PAREDE, ZB]], ['rAlca', 'rAlca'], { quando: ALCAS }),
      tubo(`vertical${s}`, `Barra vertical ${rotulo}`, [[x, PAREDE, ZB], [x, 'P - pV + D / 2', ZB], [x, 'P - pV + D / 2', ZC], [x, PAREDE, ZC]], ['rVert', 'rVert'], { quando: VERTICAL }),
      tubo(`pe${s}`, `Pé ${rotulo}`, [[x, PAREDE, ZB], [x, 'yPe', ZB], [x, 'yPe', `${ZC} - D / 4`]], ['rPe'], { quando: FRONTAL }),
      peca(`uniao${s}`, `Parafuso de união do pé ${rotulo}`, { tipo: 'revolucao', angulo: '360', segmentos: '20', perfil: { tipo: 'poligono', pontos: [['0', '0'], ['5', '0'], ['5', '1.6'], ['3.6', '3.2'], ['1.6', '4'], ['0', '4.1']] } },
        [x, 'yPe', `${ZC} + D / 2 - 0.8`], undefined, { quando: FRONTAL, material: 'comp_inox_escovado' }),
      ...fixacaoRedonda(`cima${s}`, `de cima, ${rotulo}`, x, ZC, 'dC', 'P'),
      ...fixacaoRedonda(`baixo${s}`, `de baixo, ${rotulo}`, x, ZB, 'dC', 'P'),
    );
  }
  const u: Ponto3[] = [['dC / 2', PAREDE, ZC], ['dC / 2', 'D / 2', ZC], ['L - dC / 2', 'D / 2', ZC], ['L - dC / 2', PAREDE, ZC]];
  saida.push(tubo('barraU', 'Tubo de inox em U', u, ['rU', 'rU'], { quando: FRONTAL }));
  return saida;
}

const canoplaPlanta = (x: string): Primitivo2D => ({ tipo: 'mascara', pontos: [[`${x} - dC / 2`, 'P - 12'], [`${x} + dC / 2`, 'P - 12'], [`${x} + dC / 2`, 'P'], [`${x} - dC / 2`, 'P']], borda: true });
const canoplas = (): Primitivo2D[] => LADOS.map(([, , x]) => canoplaPlanta(x));

/** Quina do U em planta: arco de raio `r` com centro a `rU` das duas faces (k = 1 à esquerda, −1 à direita). */
const quina = (xEixo: string, k: 1 | -1, r: string): Array<[string, string]> => [180, 195, 210, 225, 240, 255, 270].map((g) => [`${xEixo} + ${k} * (rU + (${r}) * cos(${g}))`, `D / 2 + rU + (${r}) * sin(${g})`]);

const SIMBOLOS: Simbolo2D[] = [
  {
    id: 'planta', nome: 'Planta: alças', vistas: ['planta'], plano: 'xy', substituiGeometria: true, quando: ALCAS,
    primitivos: [
      ...LADOS.map(([, , x]): Primitivo2D => ({ tipo: 'mascara', pontos: [[`${x} - D / 2`, 'P - 12'], [`${x} - D / 2`, 'D / 2'], [`${x} - D * 0.35`, 'D * 0.15'], [x, '0'], [`${x} + D * 0.35`, 'D * 0.15'], [`${x} + D / 2`, 'D / 2'], [`${x} + D / 2`, 'P - 12']], borda: true })),
      ...canoplas(),
    ],
  },
  {
    id: 'plantaVertical', nome: 'Planta: barras verticais', vistas: ['planta'], plano: 'xy', substituiGeometria: true, quando: VERTICAL,
    primitivos: [
      ...canoplas(),
      ...LADOS.flatMap(([, , x]): Primitivo2D[] => [
        linha(`${x} - D / 2`, 'P - pV + D / 2', `${x} - D / 2`, 'P - 12'), linha(`${x} + D / 2`, 'P - pV + D / 2', `${x} + D / 2`, 'P - 12'),
        { tipo: 'circulo', centro: [x, 'P - pV + D / 2'], raio: 'D / 2' },
      ]),
    ],
  },
  {
    id: 'plantaU', nome: 'Planta: U', vistas: ['planta'], plano: 'xy', substituiGeometria: true, quando: FRONTAL,
    primitivos: [
      { tipo: 'polilinha', pontos: [['dC / 2 - D / 2', 'P - 12'], ...quina('dC / 2', 1, 'rU + D / 2'), ...quina('L - dC / 2', -1, 'rU + D / 2').reverse(), ['L - dC / 2 + D / 2', 'P - 12']] },
      { tipo: 'polilinha', pontos: [['dC / 2 + D / 2', 'P - 12'], ...quina('dC / 2', 1, 'rU - D / 2'), ...quina('L - dC / 2', -1, 'rU - D / 2').reverse(), ['L - dC / 2 - D / 2', 'P - 12']] },
      ...canoplas(),
    ],
  },
];

export const FAMILIA_BARRA_APOIO_LAVATORIO: Familia = {
  ...comForma(nova({
    id: 'fam_barra_apoio_lavatorio',
    nome: 'Barra de apoio para lavatório',
    categoria: 'loucas',
    disciplina: 'arquitetura',
    descricao: 'Barras de apoio do lavatório acessível: par de alças horizontais, uma de cada lado, U que contorna a frente, ou par de barras verticais de 40 cm na parede. O lavatório fica no meio da largura `L`. A NBR 9050:2020 (item 7.8.1) pede uma barra de cada lado: nas horizontais, a face de CIMA do tubo entre 780 e 800 mm do piso, na altura do lavatório; nas verticais, 900 mm do piso ao eixo de baixo, 400 mm de comprimento e no máximo 500 mm até o eixo do lavatório. `hInst` é a base da canopla de baixo; `hTopo` e `hEixo`, calculados, mostram as alturas da norma. Ao trocar o modelo, use o tipo pronto ou acerte a altura. A parede fica em y = P.',
    hospedagem: 'parede',
    etiqueta: 'louca',
    parametros: [
      comprimento('L', 'Largura total do conjunto', 680, 400, 1100, 5),
      comprimento('P', 'Saliência das alças ou do U', 315, 200, 560, 1),
      comprimento('A', 'Altura total', 260, 200, 700, 1),
      comprimento('hInst', 'Altura de instalação (base da canopla de baixo)', 560, 200, 1000, 5),
      enumerado('modelo', 'Modelo', 'alcas', [['alcas', 'Par de alças laterais'], ['frontal', 'U em volta do lavatório'], ['vertical', 'Par de barras verticais']]),
      comprimento('pV', 'Saliência das barras verticais', 95, 75, 130, 1),
      comprimento('frenteLavatorio', 'Da parede à frente do lavatório, para conferir', 450, 250, 650, 5),
      comprimento('dC', 'Diâmetro da canopla', 90, 75, 95, 1),
      diametroDoTubo(),
      tipoDeFixacao(),
      acabamento(),
      derivado('eT', 'Distância entre as fixações de cima e de baixo', 'A - dC'),
      derivado('hTopo', 'Altura da face de cima do tubo horizontal', 'hInst + A - dC / 2 + D / 2'),
      derivado('hEixo', 'Altura do eixo de baixo', 'hInst + dC / 2'),
      derivado('vao', 'Vão livre entre a barra vertical e a parede', 'pV - D'),
      derivado('doEixo', 'Do eixo do lavatório ao eixo da barra', '(L - dC) / 2'),
      derivado('daFrente', 'Da frente do lavatório à ponta da barra', 'frenteLavatorio - (P - D / 2)'),
      derivado('rAlca', 'Raio da curva da alça', 'min(0.44 * eT, P * 0.55)'),
      derivado('rVert', 'Raio das curvas da barra vertical', `min(${raioNaParede('pV')}, eT / 2 - 1)`),
      derivado('rU', 'Raio da curva do U', 'min(3 * D, (L - dC) / 2 - 5, yPe - D / 2)'),
      derivado('yPe', 'Eixo do pé do U', 'P * 0.56'),
      derivado('rPe', 'Raio da curva do pé', 'min(1.6 * D, eT - D / 2 - 6)'),
      derivado('pReal', 'Profundidade ocupada', `${VERTICAL} ? pV : P`),
    ],
    pecas: [
      { ...bloco('nominal', 'Caixa nominal', '0', '0', 'hInst', 'L', 'P', 'A', ACAB), detalhe3d: ['grosso'], quando: FRONTAL },
      { ...bloco('nominalPar', 'Caixa nominal de cada lado', '(i - 1) * (L - dC)', 'P - pReal', 'hInst', 'dC', 'pReal', 'A', ACAB), detalhe3d: ['grosso'], repetir: '2', quando: `!(${FRONTAL})` },
    ],
    tipos: [
      { id: 'alcas30', nome: 'Par de alças de 30 cm', valores: { L: 680, P: 315, A: 260, dC: 90, hInst: 560, modelo: 'alcas' } },
      { id: 'alcas25', nome: 'Par de alças de 25 cm', valores: { L: 680, P: 251, A: 303, dC: 79, hInst: 510, frenteLavatorio: 400, modelo: 'alcas' } },
      { id: 'u68', nome: 'U de 68 × 48 cm', valores: { L: 680, P: 480, A: 220, dC: 80, hInst: 595, modelo: 'frontal' } },
      { id: 'verticais40', nome: 'Par de barras verticais de 40 cm', valores: { L: 780, P: 315, A: 480, dC: 80, hInst: 860, modelo: 'vertical' } },
    ],
    tipoPadrao: 'alcas30',
    ifc: { classe: 'IFCFURNITURE' },
  }), corposLavatorio(), SIMBOLOS),
  verificacoes: [
    conferirDiametro(),
    aviso('vaoLivre', `${VERTICAL} && vao < 40`, 'Vão livre de {vao} mm entre a barra e a parede: a NBR 9050:2020 pede no mínimo 40 mm (item 7.6).'),
    aviso('alturaHorizontal', `!(${VERTICAL}) && (hTopo < 779 || hTopo > 801)`, 'Face de cima do tubo a {hTopo} mm do piso: na barra horizontal do lavatório são 780 a 800 mm (NBR 9050:2020, item 7.8.1).'),
    aviso('distanciaFrente', `!(${VERTICAL}) && daFrente > 200`, 'A barra para {daFrente} mm antes da frente do lavatório: o máximo da NBR 9050:2020 é 200 mm (item 7.8.1).'),
    aviso('alturaVertical', `${VERTICAL} && ${foraDe('hEixo', 900)}`, 'Eixo de baixo a {hEixo} mm do piso: a barra vertical do lavatório fica a 900 mm (NBR 9050:2020, item 7.8.1).'),
    aviso('comprimentoVertical', `${VERTICAL} && eT < 399.5`, 'Barra vertical de {eT} mm entre eixos: o mínimo da NBR 9050:2020 é 400 mm (item 7.8.1).'),
    aviso('distanciaEixo', `${VERTICAL} && doEixo > 500`, 'Barra vertical a {doEixo} mm do eixo do lavatório: o máximo da NBR 9050:2020 é 500 mm (item 7.8.1).'),
  ],
};
