import type { Corpo } from '../tiposCorpo.ts';
import type { Simbolo2D } from '../tiposRepresentacao.ts';
import { CINZA, corpoLivre, CROMO, FINO, frente, FUME, MEDIO, PRETO } from './eletroFormas.ts';
import { aroDaPorta, cupula, dobradica, gabineteDeChapa, H_PAINEL, parafusos, pegaDaPorta, placaRecortada, plaqueta, ret, seletor, tambor, torneado, vidroDoPainel, visorETeclas, Y_TRAS, Z_PAINEL } from './eletroLavanderiaFormas.ts';
import { areaSuave, linha, retanguloSuave, simboloPlantaMovel } from './moveisSimbolos.ts';

/*
 * Lavadora de carga frontal. As medidas saem só de L, A e P, porque duas famílias usam os mesmos corpos (a de cozinha e serviço e a
 * de louças, com ligações de água e esgoto). Frente em y = 0 (cúpula da porta) e parede em y = P.
 */

const CX = 'L / 2';
const YF = '44';
/** Centro e raio da porta: o que couber entre o rodapé e o painel. */
const ZC = '(A - 38) / 2';
const R = '(min(L * 0.76, A - 320) / 2)';
const RI = `(${R} * 0.73)`;
const CZP = 'A - 83';
const W_GAV = 'L * 0.27';

export const corposMaquinaLavar = (): Corpo[] => [
  ...gabineteDeChapa(YF, `2 * (${RI} + 10)`, ZC),
  // Rodapé com o recorte da tampa do filtro, à direita.
  placaRecortada('rodape', 'Rodapé', '18', '80', '66', '20', [ret('L / 2 - 84', '0', '116', '54', '6')], '4'),
  frente('tampaFiltro', 'Tampa do filtro', 'L - 140.5', '32.5', '113', '51', '65', '17.5', '5', '0', 'acab', MEDIO),
  plaqueta('fendaFiltro', 'Tampa do filtro: fenda', 'L - 84', '76', '40', '4', '48.2', '1.4', PRETO, FINO),
  // Painel com o recorte da gaveta de sabão, à esquerda.
  placaRecortada('painelFrente', 'Painel de comando', Z_PAINEL, H_PAINEL, '63', '22', [ret(`(-L + ${W_GAV}) / 2 + 16`, '0', W_GAV, '78', '7')], '4'),
  placaGaveta(),
  frente('gavetaFundo', 'Gaveta de sabão: cava da pega', '26', 'A - 120', `${W_GAV} - 20`, '34', '60', '3', '3', '0', PRETO),
  ...vidroDoPainel('L * 0.4', 'L * 0.6 - 14', '41'),
  ...seletor(CX, CZP, '39'),
  ...visorETeclas('(L * 0.5 + 46)', '(L * 0.5 - 66)', CZP, '38'),
  // Junta sanfonada entre a chapa e a boca do tambor.
  torneado('guarnicao', 'Guarnição de borracha', CX, YF, ZC, [
    [`${RI} + 14`, '-5'], [`${RI} + 8`, '-5'], [`${RI} - 2`, '-9'], [`${RI} - 7`, '-15'], [`${RI} - 6`, '-22'], [`${RI} + 1`, '-27'], [`${RI} + 1`, '-33'],
    [`${RI} - 8`, '-38'], [`${RI} - 12`, '-46'], [`${RI} - 9`, '-54'], [`${RI} - 2`, '-60'], [`${RI} + 14`, '-60'],
  ], CINZA),
  ...tambor(CX, ZC, '102', 'P - 78', `${RI} - 4`, `(${R} * 1.05)`, 42, true),
  ...dobradica(CX, ZC, YF, R, -1),
  aroDaPorta(CX, ZC, YF, R, RI, 31, CROMO),
  torneado('frisoPorta', 'Porta: friso interno', CX, YF, ZC, [[`${RI} - 9`, '16'], [`${RI} + 3`, '16'], [`${RI} + 3`, '27'], [`${RI} - 3`, '28.5'], [`${RI} - 8`, '27'], [`${RI} - 9`, '24']], PRETO),
  cupula('vidroPorta', 'Porta: vidro em cúpula', CX, ZC, YF, `${RI} - 6`, 23, 42, FUME),
  pegaDaPorta(CX, ZC, YF, R, 38, 0, PRETO),
  ...traseiraLavadora(),
];

/** Frente da gaveta: placa com a cava da pega recortada embaixo. */
function placaGaveta(): Corpo {
  return corpoLivre('gaveta', 'Gaveta de sabão', {
    tipo: 'extrusao', comprimento: '16', arredondarArestas: '2.5',
    perfil: { tipo: 'contorno', externo: ret('0', '0', `${W_GAV} - 3`, '75', '6'), furos: [ret('0', '-20', `${W_GAV} - 36`, '20', '7')] },
  }, [`16 + ${W_GAV} / 2`, '56', CZP], 'acab', ['90', '0', '0']);
}

/** Atrás: tampa do motor, duas entradas de água de 3/4", mangueira de esgoto presa no alto e saída do cabo. */
function traseiraLavadora(): Corpo[] {
  const entrada = (id: string, nome: string, x: string, cor: string): Corpo[] => [
    torneado(id, nome, x, Y_TRAS, 'A - 74', [['0', '-2'], ['21', '-2'], ['21', '8'], ['19', '10'], ['13.2', '10'], ['13.2', '32'], ['12', '34'], ['8', '34'], ['8', '20'], ['0', '20']], 'comp_branco_eletrico', '24', MEDIO, true),
    torneado(`${id}Anel`, `${nome}: anel de cor`, x, Y_TRAS, 'A - 74', [['12', '11'], ['16.5', '11'], ['16.5', '15'], ['12', '15']], cor, '24', FINO, true),
  ];
  return [
    corpoLivre('tampaTras', 'Tampa traseira do motor', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'L * 0.56', altura: 'A * 0.46', raioCanto: '60' }, comprimento: '9', arredondarArestas: '4' }, ['L * 0.56', `${Y_TRAS} + 1`, 'A * 0.42'], 'comp_aco_galv', ['-90', '0', '0']),
    ...parafusos('L * 0.33', 'L * 0.79', 'A * 0.24', 'A * 0.6'),
    ...entrada('aguaFria', 'Entrada de água fria', 'L * 0.75', 'comp_pvc_azul'),
    ...entrada('aguaQuente', 'Entrada de água quente', 'L * 0.75 - 62', 'comp_modulo_vermelho'),
    corpoLivre('mangueira', 'Mangueira de esgoto', {
      tipo: 'varredura', perfil: { tipo: 'anel', diametroExterno: '25', diametroInterno: '19', segmentos: '12' },
      caminho: { pontos: [['72', `${Y_TRAS} + 1`, '96'], ['72', 'P - 18', '96'], ['72', 'P - 18', 'A - 62'], ['L * 0.3 + 12', 'P - 18', 'A - 62'], ['L * 0.3 + 12', 'P - 18', 'A - 190']], raios: ['14', '30', '30'], segmentosPorCurva: '6' },
    }, ['0', '0', '0'], CINZA),
    plaqueta('presilha', 'Presilha da mangueira', '72', 'A - 203', '36', '14', 'P - 3.5', '32', PRETO, MEDIO),
    plaqueta('cabo', 'Saída do cabo de força', 'L - 71', 'A - 148', '34', '24', 'P - 22', '18', PRETO, MEDIO),
  ];
}

/** Planta da lavadora: contorno, linha do painel, gaveta de sabão e o tambor. */
export const simbolosMaquinaLavar = (): Simbolo2D[] => [simboloPlantaMovel(retanguloSuave('0', '0', 'L', 'P', '20'), [
  linha('0', 'P * 0.17', 'L', 'P * 0.17'),
  areaSuave('L * 0.05', 'P * 0.045', 'L * 0.26', 'P * 0.08', '8'),
  { tipo: 'circulo', centro: [CX, 'P * 0.585'], raio: 'min(L, P) * 0.33' },
  { tipo: 'circulo', centro: [CX, 'P * 0.585'], raio: 'min(L, P) * 0.05' },
])];


/*
 * Secadora de carga frontal: mesmo gabinete, porta maior e mais plana (vidro ou cega), tambor maior com batedores altos, filtro de
 * fiapos na boca, grade de entrada de ar no rodapé e saída de ar quente atrás.
 */
const YS = '36';
const CINZA_ESCURO = 'comp_grafite';
const ZS = '(A - 38) / 2';
const RS = '(min(L * 0.82, A - 264) / 2)';
const RIS = `(${RS} * 0.8)`;
const RT = `(min(L / 2 - 22, ${RS} * 1.08))`;

export const corposSecadora = (): Corpo[] => [
  ...gabineteDeChapa(YS, `2 * (${RIS} + 8)`, ZS).map((c) => (c.id.startsWith('peF') || c.id.startsWith('peT') ? { ...c, quando: 'montagem == "piso"' } : c)),
  placaRecortada('rodape', 'Rodapé', '18', '80', '58', '20', [ret('0', '0', 'L - 160', '46', '10')], '4'),
  // Persiana da entrada de ar: lâminas inclinadas em matriz (a forma `grelha` demora demais para resolver).
  plaqueta('gradeFundo', 'Grade de ar: fundo escuro', CX, '58', 'L - 156', '50', '57', '3', PRETO),
  corpoLivre('gradeAr', 'Grade de ar: lâminas', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'L - 158', altura: '2.4' }, comprimento: '12' },
    [CX, '53', '39'], CINZA_ESCURO, ['65', '0', '0'], { ...MEDIO, matriz: { tipo: 'linear', quantidade: '5', passo: ['0', '0', '9'] } }),
  corpoLivre('gradeTravessa', 'Grade de ar: travessas', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '5', altura: '48' }, comprimento: '14' },
    [`${CX} - (L - 160) / 4`, '55', '58'], CINZA_ESCURO, ['90', '0', '0'], { ...MEDIO, matriz: { tipo: 'linear', quantidade: '3', passo: ['(L - 160) / 4', '0', '0'] } }),
  placaRecortada('painelFrente', 'Painel de comando', Z_PAINEL, H_PAINEL, '55', '22', [], '4'),
  ...vidroDoPainel('14', 'L - 28', '33'),
  ...seletor(CX, CZP, '31'),
  ...visorETeclas('(L * 0.5 + 46)', '(L * 0.5 - 66)', CZP, '30'),
  // Boca: anel de plástico com o alojamento do filtro de fiapos embaixo.
  torneado('boca', 'Boca do tambor', CX, YS, ZS, [
    [`${RIS} + 14`, '-5'], [`${RIS} + 8`, '-5'], [`${RIS} - 3`, '-10'], [`${RIS} - 5`, '-16'], [`${RIS} - 5`, '-50'], [`${RIS} + 14`, '-50'],
  ], 'comp_branco_eletrico'),
  frente('filtro', 'Filtro de fiapos: pega', `${CX} - ${RIS} * 0.42`, `${ZS} - ${RIS} * 0.93`, `${RIS} * 0.84`, '30', `${YS} + 46`, '30', '9', '2.5', CINZA, MEDIO),
  plaqueta('filtroTela', 'Filtro de fiapos: rasgos da tela', `${CX} - ${RIS} * 0.33`, `${ZS} - ${RIS} * 0.93 + 15`, '4', '17', `${YS} + 17`, '2', PRETO, { ...FINO, matriz: { tipo: 'linear', quantidade: '13', passo: [`${RIS} * 0.055`, '0', '0'] } }),
  ...tambor(CX, ZS, '87', 'P - 78', `${RIS} - 1`, RT, 70, false),
  ...dobradica(CX, ZS, YS, RS, 1),
  aroDaPorta(CX, ZS, YS, RS, RIS, 25, 'acab'),
  torneado('frisoPorta', 'Porta: friso cromado', CX, YS, ZS, [[`${RIS} - 5`, '13'], [`${RIS} + 3`, '13'], [`${RIS} + 3`, '22'], [`${RIS} - 1`, '23.4'], [`${RIS} - 4`, '22'], [`${RIS} - 5`, '20']], CROMO),
  { ...cupula('vidroPorta', 'Porta: vidro', CX, ZS, YS, `${RIS} - 2`, 20, 27, FUME), quando: 'porta == "vidro"' },
  { ...cupula('chapaPorta', 'Porta: chapa cega', CX, ZS, YS, `${RIS} - 2`, 20, 25, 'acab'), quando: 'porta == "cega"' },
  pegaDaPorta(CX, ZS, YS, RS, 32, 180, CINZA),
  ...traseiraSecadora(),
];

/** Atrás: bocal do duto de ar quente, tampa de serviço, cabo e, na montagem suspensa, as réguas presas na parede. */
function traseiraSecadora(): Corpo[] {
  const naParede = { quando: 'montagem == "parede"' };
  return [
    corpoLivre('tampaTras', 'Tampa traseira de serviço', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'L * 0.62', altura: 'A * 0.42', raioCanto: '40' }, comprimento: '9', arredondarArestas: '4' }, [CX, `${Y_TRAS} + 1`, 'A * 0.58'], 'comp_aco_galv', ['-90', '0', '0']),
    ...parafusos('L * 0.23', 'L * 0.77', 'A * 0.41', 'A * 0.75'),
    torneado('bocalAr', 'Saída de ar quente: bocal do duto', CX, Y_TRAS, '130', [['47', '-2'], ['62', '-2'], ['62', '7'], ['60', '9'], ['50', '9'], ['50', '27'], ['51.5', '29'], ['51.5', '33'], ['50', '35'], ['47', '35']], 'comp_branco_eletrico', '40', {}, true),
    torneado('bocalFundo', 'Saída de ar quente: vão', CX, Y_TRAS, '130', [['0', '-2'], ['48', '-2'], ['48', '6'], ['0', '6']], PRETO, '32', {}, true),
    plaqueta('cabo', 'Saída do cabo de força', 'L - 71', 'A * 0.18', '34', '24', 'P - 22', '18', PRETO, MEDIO),
    ...([['Sup', 'A - 100'], ['Inf', 'A * 0.36']] as const).map(([s, z]) => plaqueta(`regua${s}`, 'Régua de aço da parede', CX, z, 'L - 80', '38', 'P', '26', 'comp_aco_galv', naParede)),
  ];
}

/** Planta da secadora: contorno, linha do painel, círculo do tambor com os três batedores e a saída de ar atrás. */
export const simbolosSecadora = (): Simbolo2D[] => [simboloPlantaMovel(retanguloSuave('0', '0', 'L', 'P', '20'), [
  linha('0', 'P * 0.15', 'L', 'P * 0.15'),
  { tipo: 'circulo', centro: [CX, 'P * 0.54'], raio: 'min(L, P) * 0.34' },
  ...[90, 210, 330].map((g) => linha(`${CX} + min(L, P) * 0.34 * cos(${g})`, `P * 0.54 + min(L, P) * 0.34 * sin(${g})`, `${CX} + min(L, P) * 0.22 * cos(${g})`, `P * 0.54 + min(L, P) * 0.22 * sin(${g})`)),
  linha(`${CX} - 50`, 'P - 30', `${CX} + 50`, 'P - 30'),
  linha(`${CX} - 50`, 'P - 30', `${CX} - 50`, 'P'),
  linha(`${CX} + 50`, 'P - 30', `${CX} + 50`, 'P'),
])];
