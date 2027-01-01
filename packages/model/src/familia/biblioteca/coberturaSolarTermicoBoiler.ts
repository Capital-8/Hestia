import type { Corpo, FormaCorpo, Perfil, Ponto2, Ponto3 } from '../tiposCorpo.ts';
import type { Simbolo2D } from '../tiposRepresentacao.ts';
import { CINZA, CROMO, FINO, GRAFITE, INOX, MEDIO, PRETO, corpoLivre, gabinete } from './eletroFormas.ts';
import { linha, simboloPlantaMovel } from './moveisSimbolos.ts';

/*
 * Reservatório térmico horizontal (boiler): capa de chapa, calotas de polímero, aros, duas cintas com pé de 40 mm e as bocas de
 * rosca de 1" nos topos. O eixo corre em X: topo de trás em x = 0 (entrada de água fria embaixo, retorno dos coletores no meio) e
 * topo da frente em x = L (consumo em cima, caixa da resistência no meio, saída para os coletores embaixo). Cotas do desenho de
 * catálogo para Ø700: pés com 656, altura 736, bocas de baixo a 95 do piso, de cima a 675 e retorno a 485.
 */

const LATAO = 'comp_latao';
const COBRE = 'comp_cobre';
const GALV = 'comp_aco_galv';

const R = '(P / 2)';
const YC = '(P / 2)';
/** Altura do eixo acima do apoio dos pés; nunca menos que o raio com 16 mm de folga. */
const EIXO = '(max(A, P + 16) - P / 2)';
export const ZC = `(hInst + ${EIXO})`;
/** Faces da capa, entre as calotas; `ponta` é o quanto cada topo avança além dela. */
const X0 = 'ponta';
const X1 = '(L - ponta)';
/** Cotas verticais das bocas, a partir do eixo do cilindro. */
export const Z_CIMA = `(${ZC} + ${R} - 61)`;
export const Z_BAIXO = `(${ZC} - ${R} + 59)`;
export const Z_RETORNO = `(${ZC} + ${R} * 0.283)`;
/** Linha de nível: o consumo sai logo abaixo da resistência. CONFERIR a cota (o manual só mostra o esquema). */
export const Z_NIVEL = `(${ZC} - ${R} * 0.5)`;
/** Pés sem passar do meio quando o corpo é curto. */
const RECUO = '(min(recuo, (L - 2 * ponta) / 2 - 70))';
const xPe = `(i == 1 ? ponta + ${RECUO} : L - ponta - ${RECUO} - 40)`;

export const COM_TE = 'linha == "padrao" && teRespiro';
/** Prensa-cabo e eletroduto embaixo da caixa da resistência. */
export const ELETRODUTO: Ponto3 = ['L - 22', `${YC} + 60`, `${ZC} - 152`];
export const PONTA_RESPIRO: Ponto3 = ['L + 24', YC, `${Z_CIMA} + 52`];
export const PONTA_DRENO: Ponto3 = ['-24', `${YC} - 118`, Z_BAIXO];

const EM_X: Ponto3 = ['90', '0', '90'];
const PARA_FRENTE: Ponto3 = ['0', '90', '0'];
const PARA_TRAS: Ponto3 = ['0', '-90', '0'];
const LADO_Y: Ponto3 = ['90', '0', '0'];
const ateOnde = (d: string | number, segmentos = 24): Perfil => ({ tipo: 'circulo', diametro: String(d), segmentos: String(segmentos) });
const anel = (externo: string | number, interno: string | number, segmentos = 24): Perfil => ({ tipo: 'anel', diametroExterno: String(externo), diametroInterno: String(interno), segmentos: String(segmentos) });
const extrusao = (perfil: Perfil, comprimento: string | number, arredondarArestas?: string): FormaCorpo => ({ tipo: 'extrusao', perfil, comprimento: String(comprimento), ...(arredondarArestas ? { arredondarArestas } : {}) });
const sextavado = (d: number): Perfil => ({ tipo: 'poligono', pontos: ([[0.5, 0], [0.25, 0.433], [-0.25, 0.433], [-0.5, 0], [-0.25, -0.433], [0.25, -0.433]] as const).map(([u, v]): Ponto2 => [String(u * d), String(v * d)]) });
const giro = (pontos: Ponto2[], segmentos: number): FormaCorpo => ({ tipo: 'revolucao', angulo: '360', segmentos: String(segmentos), perfil: { tipo: 'poligono', pontos } });

/** Capa com emenda no meio, aros das pontas, cintas dos pés e calotas termoformadas (borda, rampa e centro plano). */
const corposTanque = (): Corpo[] => {
  const calota = (id: string, nome: string, x: string, rotacao: Ponto3): Corpo => corpoLivre(id, nome, giro([
    ['0', '-3'], [`${R} - 9`, '-3'], [`${R} - 9`, '5'], [`${R} - 13`, '11'], [`${R} * 0.9`, 'ponta * 0.2'], [`${R} * 0.78`, 'ponta * 0.36'],
    [`${R} * 0.66`, 'ponta * 0.47'], [`${R} * 0.55`, 'ponta * 0.54'], [`${R} * 0.5`, 'ponta * 0.56'], ['0', 'ponta * 0.56'],
  ], 72), [x, YC, ZC], GRAFITE, rotacao);
  const faixa = (id: string, nome: string, x: string, comp: string, folga: number, material: string, extra: Partial<Corpo> = {}): Corpo =>
    corpoLivre(id, nome, extrusao(anel(`P - ${folga}`, 'P - 20', 72), comp, '1'), [x, YC, ZC], material, EM_X, extra);
  return [
    corpoLivre('capa', 'Capa externa de chapa', extrusao(ateOnde('P - 6', 72), 'L - 2 * ponta'), [X0, YC, ZC], 'acab', EM_X),
    faixa('emenda', 'Emenda da capa', 'L / 2 - 9', '18', 3, 'acab', MEDIO),
    faixa('aro', 'Aro de fechamento da calota', `i == 1 ? ${X0} - 4 : ${X1} - 22`, '26', 0.6, GRAFITE, { repetir: '2' }),
    faixa('cinta', 'Cinta do pé', xPe, '40', 0, GRAFITE, { repetir: '2' }),
    calota('calotaTras', 'Calota de trás', X0, PARA_TRAS),
    calota('calotaFrente', 'Calota da frente', X1, PARA_FRENTE),
  ];
};

/** Pé: chapa de 40 mm com o berço na curva da cinta e vazados em triângulo. */
const PE: Perfil = (() => {
  const f = (v: number): string => `${R} * ${(v / 350).toFixed(4)}`; // units-ok: fração do raio
  // Os vértices de cima dos vazados descem junto quando o berço fica mais baixo que os 36 mm de catálogo.
  const desce = `max(0, 36 + ${R} - ${EIXO})`;
  const livre = (pontos: ReadonlyArray<readonly [number, number]>) => ({ tipo: 'pontos' as const, curva: false, pontos: pontos.map(([u, v]): Ponto2 => [f(u), v > 18 ? `${f(v)} - ${desce}` : f(v)]) });
  const berco = Array.from({ length: 13 }, (_, k): Ponto2 => {
    const a = 60 - k * 10;
    return [`(${R} - 1) * sin(${a < 0 ? `0 - ${-a}` : a})`, `${EIXO} - (${R} - 1) * cos(${a})`];
  });
  const espelhado = (pontos: ReadonlyArray<readonly [number, number]>) => [livre(pontos), livre([...pontos].reverse().map(([u, v]) => [-u, v] as const))];
  return {
    tipo: 'contorno',
    externo: { tipo: 'pontos', curva: false, pontos: [[f(-328), '0'], [f(328), '0'], [f(328), f(150)], ...berco, [f(-328), f(150)]] },
    furos: [...espelhado([[252, 18], [310, 18], [310, 128]]), ...espelhado([[150, 18], [230, 18], [288, 128], [215, 92], [150, 52]])],
  };
})();

const corposPe = (): Corpo[] => [
  corpoLivre('pe', 'Pé com berço', extrusao({ ...PE }, '39'), [`${xPe} + 0.5`, YC, 'hInst'], GRAFITE, EM_X, { repetir: '2' }),
];

/** Boca de rosca de 1" (33,4 mm): relevo plano da calota, sextavado e niple com os filetes. `sentido` +1 = topo da frente. */
function boca(id: string, nome: string, sentido: 1 | -1, z: string, dist: string, encaixe: 'acima' | 'abaixo' | 'nenhum', quando?: string): Corpo[] {
  const extra = quando === undefined ? {} : { quando };
  const face = sentido === 1 ? X1 : X0;
  const rot = sentido === 1 ? PARA_FRENTE : PARA_TRAS;
  const x = (d: string): string => (sentido === 1 ? `${face} + ${d}` : `${face} - ${d}`);
  const compr = `(ponta - ${dist})`;
  const dentes = Array.from({ length: 7 }, (_, k): Ponto2[] => [['15.5', `${compr} - ${3 + k * 3}`], ['16.7', `${compr} - ${4.5 + k * 3}`]]).flat();
  const meio = encaixe === 'acima' ? 1 : -1;
  // Nicho em arco até a borda (como no desenho de topo); o perfil usa u = y e v = z.
  const nicho: Ponto2[] = [
    ...Array.from({ length: 13 }, (_, k): Ponto2 => { const a = (k * Math.PI) / 12; return [String(Math.round(4400 * Math.cos(a)) / 100), String(Math.round(-meio * 4400 * Math.sin(a)) / 100)]; }), // units-ok: contorno fixo em mm
    ['-44', `${meio} * 38`], ['44', `${meio} * 38`],
  ];
  return [
    ...(encaixe === 'nenhum' ? [] : [corpoLivre(`${id}Nicho`, `${nome}: nicho da calota`, extrusao({ tipo: 'poligono', pontos: meio === 1 ? [...nicho].reverse() : nicho }, 'ponta * 0.32'), [sentido === 1 ? face : `${face} - ponta * 0.32`, YC, z], GRAFITE, EM_X, { ...MEDIO, ...extra })]),
    corpoLivre(`${id}Sextavado`, `${nome}: sextavado`, extrusao(sextavado(46), '11', '1.5'), [x(dist), YC, z], LATAO, rot, { ...MEDIO, ...extra }),
    corpoLivre(id, `${nome}: niple de rosca 1"`, giro([['12.5', '0'], ['15.5', '0'], ...[...dentes].reverse().map(([u, v]): Ponto2 => [u, v]), ['15.5', `${compr} - 1`], ['15', compr], ['12.5', compr]], 28), [x(dist), YC, z], LATAO, rot, extra),
  ];
}

const corposBocas = (): Corpo[] => [
  ...boca('entradaFria', 'Entrada de água fria', -1, Z_BAIXO, 'ponta * 0.3', 'abaixo'),
  ...boca('retorno', 'Retorno dos coletores', -1, Z_RETORNO, 'ponta * 0.54', 'nenhum'),
  ...boca('saidaCima', 'Saída de cima (consumo ou respiro)', 1, Z_CIMA, 'ponta * 0.3', 'acima'),
  ...boca('saidaColetor', 'Saída para os coletores', 1, Z_BAIXO, 'ponta * 0.3', 'abaixo'),
  ...boca('saidaNivel', 'Saída para consumo (nível)', 1, Z_NIVEL, 'ponta * 0.52', 'nenhum', 'linha == "nivel"'),
  // Tampa cega de trás, simétrica à da resistência.
  gabinete('tampaTras', 'Tampa de trás', 'ponta * 0.3', `${YC} - 102`, `${ZC} - 162`, 'ponta * 0.26', '204', '228', '8', '2', GRAFITE, MEDIO),
];

/** Caixa da resistência elétrica: base, tampa parafusada, botão do termostato, prensa-cabo e toco de eletroduto. */
const corposResistencia = (): Corpo[] => {
  const quadrado = (lado: number, raio: string): Perfil => ({ tipo: 'retangulo', largura: String(lado), altura: String(lado), raioCanto: raio });
  const naFrente = (id: string, nome: string, perfil: Perfil, x: string, comp: string, aresta: string, material: string, y = '0', z = '0', extra: Partial<Corpo> = {}): Corpo =>
    corpoLivre(id, nome, extrusao(perfil, comp, aresta), [x, `${YC} + ${y}`, `${ZC} + ${z}`], material, EM_X, extra);
  const q = '(i == 1 || i == 2 ? 1 : 0 - 1)';
  const w = '(i == 1 || i == 3 ? 1 : 0 - 1)';
  return [
    naFrente('caixaResistencia', 'Caixa da resistência elétrica', quadrado(200, '12'), `${X1} + ponta * 0.5`, 'ponta * 0.5 - 9', '3', GRAFITE),
    naFrente('tampaResistencia', 'Tampa da caixa da resistência', quadrado(184, '9'), 'L - 10', '5', '1.5', CINZA),
    naFrente('parafusoTampa', 'Parafuso da tampa', ateOnde(9, 16), 'L - 5.5', '2.5', '0.8', CROMO, `${q} * 80`, `${w} * 80`, { ...FINO, repetir: '4' }),
    naFrente('espelhoTermostato', 'Espelho do termostato', ateOnde(62, 36), 'L - 5.5', '1.6', '0.5', INOX, '0', '0', MEDIO),
    naFrente('termostato', 'Botão do termostato', ateOnde(34, 28), 'L - 4.5', '4.5', '1.5', PRETO),
    corpoLivre('prensaCabo', 'Prensa-cabo', extrusao(sextavado(32), '16', '1.5'), ['L - 22', `${YC} + 60`, `${ZC} - 115.5`], PRETO, undefined, MEDIO),
    corpoLivre('eletroduto', 'Eletroduto da alimentação', extrusao(anel(25, 21), '38'), ELETRODUTO, PRETO),
  ];
};

/** Tê do respiro na boca de cima e tê do dreno, com registro de esfera, na entrada fria. Peças de instalação, opcionais. */
const corposTes = (): Corpo[] => {
  const te = { quando: COM_TE };
  const dreno = { quando: 'dreno' };
  const [xD, , zD] = PONTA_DRENO;
  const deY = (id: string, nome: string, perfil: Perfil, dist: number, comp: number, aresta: string, material: string, extra: Partial<Corpo> = {}): Corpo =>
    corpoLivre(id, nome, extrusao(perfil, comp, aresta), [xD, `${YC} - ${dist}`, zD], material, LADO_Y, { ...dreno, ...extra });
  return [
    corpoLivre('teRespiro', 'Tê do respiro: corpo', extrusao(anel(40, 28), '66', '2'), ['L - 14', YC, Z_CIMA], COBRE, EM_X, te),
    corpoLivre('teRespiroRamal', 'Tê do respiro: ramal para cima', extrusao(anel(34, 28), '36', '1.5'), ['L + 24', YC, `${Z_CIMA} + 16`], COBRE, undefined, te),
    corpoLivre('teDreno', 'Tê do dreno: corpo', extrusao(anel(40, 28), '66', '2'), ['-52', YC, zD], LATAO, EM_X, dreno),
    deY('drenoRamal', 'Dreno: niple', ateOnde(26), 16, 24, '1', LATAO),
    deY('drenoRegistro', 'Dreno: registro de esfera', sextavado(38), 38, 54, '4', LATAO),
    deY('drenoSaida', 'Dreno: saída', anel(28, 20), 90, 28, '1.5', LATAO),
    corpoLivre('drenoHaste', 'Dreno: haste', extrusao(ateOnde(10, 16), '16'), [xD, `${YC} - 65`, `${zD} + 14`], LATAO, undefined, { ...MEDIO, ...dreno }),
    gabinete('drenoAlavanca', 'Dreno: alavanca', `${xD} - 7`, `${YC} - 74`, `${zD} + 30`, '14', '74', '4', '6', '1', 'comp_alavanca_vermelha', { ...MEDIO, ...dreno }),
  ];
};

/** Cavalete de tubo de aço com estrado, para elevar o reservatório até hInst (fora da caixa nominal). */
const corposCavalete = (): Corpo[] => {
  const c = { quando: 'apoio == "cavalete" && hInst >= 200' };
  const metalon: Perfil = { tipo: 'retanguloOco', largura: '40', altura: '40', espessura: '2', raioCanto: '3' };
  const [a, b] = ['ponta + 20', 'L - ponta - 20'];
  const y = (k: string): string => `(${k} ? 20 : P - 20)`;
  const altura = 'hInst - 45';
  return [
    corpoLivre('cavaletePe', 'Cavalete: pé', extrusao(metalon, altura), [`i == 1 || i == 2 ? ${a} : ${b}`, y('i == 1 || i == 3'), '4'], GALV, undefined, { ...c, repetir: '4' }),
    corpoLivre('cavaleteSapata', 'Cavalete: sapata', extrusao({ tipo: 'retangulo', largura: '90', altura: '90', raioCanto: '6' }, '4'), [`i == 1 || i == 2 ? ${a} : ${b}`, y('i == 1 || i == 3'), '0'], GALV, undefined, { ...c, ...MEDIO, repetir: '4' }),
    corpoLivre('cavaleteLongarina', 'Cavalete: longarina', extrusao(metalon, 'L - 2 * ponta'), [X0, y('i == 1 || i == 3'), 'i < 3 ? hInst - 21 : hInst * 0.3'], GALV, EM_X, { ...c, repetir: '4' }),
    corpoLivre('cavaleteTravessa', 'Cavalete: travessa', extrusao(metalon, 'P - 80.6'), [`i == 1 || i == 3 ? ${a} : (i == 5 ? ponta + ${RECUO} + 20 : (i == 6 ? L - ponta - ${RECUO} - 20 : ${b}))`, 'P - 40.3', 'i < 3 ? hInst * 0.3 : hInst - 21.4'], GALV, LADO_Y, { ...c, repetir: '6' }),
  ];
};

export const corposBoilerSolar = (): Corpo[] => [...corposTanque(), ...corposPe(), ...corposBocas(), ...corposResistencia(), ...corposTes(), ...corposCavalete()];

/** Planta: cilindro visto de cima com as calotas, cintas dos pés, caixa da resistência, bocas e eixo tracejado. */
export const simbolosBoilerSolar = (): Simbolo2D[] => {
  const [t, f] = [`${X0} - ponta * 0.56`, `${X1} + ponta * 0.56`];
  const contorno: Ponto2[] = [
    [X0, '0'], [X1, '0'], [`${X1} + ponta * 0.36`, 'P * 0.11'], [f, 'P * 0.25'], [f, 'P * 0.75'], [`${X1} + ponta * 0.36`, 'P * 0.89'], [X1, 'P'],
    [X0, 'P'], [`${X0} - ponta * 0.36`, 'P * 0.89'], [t, 'P * 0.75'], [t, 'P * 0.25'], [`${X0} - ponta * 0.36`, 'P * 0.11'],
  ];
  const pe = (x: string) => [linha(x, '0', x, 'P'), linha(`${x} + 40`, '0', `${x} + 40`, 'P')];
  return [simboloPlantaMovel(contorno, [
    linha(X0, '0', X0, 'P'),
    linha(X1, '0', X1, 'P'),
    ...pe(`ponta + ${RECUO}`),
    ...pe(`L - ponta - ${RECUO} - 40`),
    { tipo: 'polilinha', pontos: [[f, `${YC} - 100`], ['L', `${YC} - 100`], ['L', `${YC} + 100`], [f, `${YC} + 100`]] },
    linha('0', `${YC} - 17`, t, `${YC} - 17`),
    linha('0', `${YC} + 17`, t, `${YC} + 17`),
    linha('0', `${YC} - 17`, '0', `${YC} + 17`),
    linha('0', YC, 'L', YC, true),
  ])];
};
