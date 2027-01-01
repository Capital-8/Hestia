import type { Corpo, FormaCorpo, Perfil, Ponto2, Ponto3 } from '../tiposCorpo.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { CINZA, FERRO, FINO, GRAFITE, MEDIO, PRETO, corpoLivre, disco, frente, moldura, perfilDeFrente } from './eletroFormas.ts';
import { linha, retanguloSuave, simboloPlantaMovel } from './moveisSimbolos.ts';

/*
 * Carregador de carro elétrico (wallbox) com cabo fixo: caixa traseira e tampa abaulada de plástico, barra de LED, leitor de
 * cartão, suporte frontal do conector Tipo 2, cabo enrolado num gancho e, no pedestal, a coluna de chapa com base chumbada.
 * Parede em y = 0 e corpo para -Y. `yF` é o plano em que o aparelho encosta (a parede ou a frente da coluna) e `zB` a base dele.
 */

const ACO = 'comp_aco_galv';
const COBRE = 'comp_cobre';
const LED_VERDE = 'comp_indicador_dps_ok_verde';
const ESCURO = FERRO;
const COR = 'cor';
const DE_FRENTE: Ponto3 = ['90', '0', '0'];
const CX = 'L / 2';
const PEDESTAL = 'montagem == "pedestal"';
const GUARDADO = 'conector == "suporte"';
const SOLTO = 'conector == "pendurado"';

/** Medidas do pedestal (mm): placa da base, coluna e furação. */
export const PEDESTAL_RECARGA = { larguraBase: 200, fundoBase: 150, coluna: 100, frente: 125 } as const;
/** Distância da base do aparelho ao gancho do cabo e ao furo do eletroduto na parede. */
const QUEDA_GANCHO = 210;
export const QUEDA_ENTRADA = 78;
/** Meia distância entre os dois prensa-cabos, embaixo do aparelho. */
export const X_PRENSA = 38;

const cilindro = (d: string, comprimento: string, segmentos = '24', aresta = '0'): FormaCorpo => ({ tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: d, segmentos }, comprimento, arredondarArestas: aresta });
const sextavado = (d: number, comprimento: string): FormaCorpo => ({
  tipo: 'extrusao', comprimento, arredondarArestas: '0.8',
  perfil: { tipo: 'poligono', pontos: ([[0.5, 0], [0.25, 0.433], [-0.25, 0.433], [-0.5, 0], [-0.25, -0.433], [0.25, -0.433]] as const).map(([u, v]): Ponto2 => [String(d * u), String(d * v)]) },
});

// ───────────────────────── gabinete ─────────────────────────

/** Quarto do contorno abaulado, em fração da largura e da altura: laterais curvas, mais estreito em cima e embaixo. */
const QUARTO = [[0.5, 0], [0.492, 0.16], [0.47, 0.29], [0.441, 0.39], [0.42, 0.438], [0.385, 0.468], [0.33, 0.482], [0.18, 0.495]] as const;
const CONTORNO: Array<readonly [number, number]> = [
  ...QUARTO, [0, 0.5], ...[...QUARTO].reverse().map(([u, v]) => [-u, v] as const),
  ...QUARTO.slice(1).map(([u, v]) => [-u, -v] as const), [0, -0.5], ...[...QUARTO].reverse().slice(0, -1).map(([u, v]) => [u, -v] as const),
];

const abaulado = (kx: number, kz: number): Perfil => ({ tipo: 'poligono', pontos: CONTORNO.map(([u, v]): Ponto2 => [`L * ${(u * kx).toFixed(4)}`, `A * ${(v * kz).toFixed(4)}`]) }); // units-ok: coeficiente de fórmula, dado fixo
/** Contorno de lados retos e pontas bem arredondadas. */
const arredondado = (kx: number, kz: number): Perfil => ({ tipo: 'retangulo', largura: `L * ${kx}`, altura: `A * ${kz}`, raioCanto: `L * ${(0.4 * kx).toFixed(3)}` }); // units-ok: coeficiente de fórmula, dado fixo

/** A mesma peça nas duas formas de tampa; só aparece a escolhida. */
const nasDuas = (id: string, nome: string, material: string, forma: (perfil: (kx: number, kz: number) => Perfil) => FormaCorpo): Corpo[] =>
  ([['abaulada', abaulado], ['arredondada', arredondado]] as const).map(([f, perfil]) => corpoLivre(`${id}_${f}`, nome, forma(perfil), [CX, 'yF', 'zB + A / 2'], material, DE_FRENTE, { quando: `forma == "${f}"` }));
/** Seções da tampa (posição, escala da largura e da altura): saia reta e borda que arredonda até a frente plana. */
const TAMPA = [['P * 0.26', 1, 1], ['P * 0.6', 1, 1], ['P * 0.76', 0.975, 0.99], ['P * 0.88', 0.915, 0.972], ['P * 0.96', 0.81, 0.95], ['P', 0.68, 0.915]] as const;

/** Altura do centro do suporte do conector e face plana da frente. */
const Z_SUPORTE = 'zB + A * 0.215';
const FACE = 'yF - P';

const corposGabinete = (): Corpo[] => [
  ...nasDuas('caixa', 'Caixa traseira', GRAFITE, (perfil) => ({ tipo: 'extrusao', perfil: perfil(0.92, 0.945), comprimento: 'P * 0.25' })),
  ...nasDuas('tampa', 'Tampa frontal', COR, (perfil) => ({ tipo: 'secoes', suave: false, secoes: TAMPA.map(([posicao, kx, kz]) => ({ posicao, perfil: perfil(kx, kz) })) })),
  // Barra de LED do estado da recarga, num rasgo escuro.
  frente('rasgoLed', 'Rasgo da barra de LED', `${CX} - 4.5`, 'zB + A * 0.52', '9', 'A * 0.31', `${FACE} + 0.4`, '1', '4.4', '0', ESCURO, MEDIO),
  frente('led', 'Barra de LED de estado', `${CX} - 2.5`, 'zB + A * 0.526', '5', 'A * 0.298', `${FACE} + 0.4`, '2', '2.4', '0.6', LED_VERDE),
  // Área do cartão de liberação: desenho de um cartão e duas ondas.
  moldura('cartao', 'Leitor de cartão: desenho', `${CX} + L * 0.13`, 'zB + A * 0.6', '15', '10', '0.9', `${FACE} + 0.3`, '0.8', '1.5', '0', CINZA, FINO),
  corpoLivre('ondas', 'Leitor de cartão: ondas', {
    tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '0.9', segmentos: '8' },
    caminho: { suave: true, pontos: [-45, 0, 45].map((a): Ponto3 => [`(3 * i + 1) * cos(${a + 45})`, '0', `(3 * i + 1) * sin(${a + 45})`]) },
  }, [`${CX} + L * 0.13 + 14`, `${FACE} - 0.1`, 'zB + A * 0.6 + 9'], CINZA, undefined, { ...FINO, repetir: '2' }),
  // Suporte do conector: painel em trapézio, anel e fundo escuro.
  perfilDeFrente('painelSuporte', 'Suporte do conector: painel', { tipo: 'poligono', raioCanto: '5', pontos: [['0 - 43', '0 - A * 0.155'], ['43', '0 - A * 0.155'], ['37', '43'], ['0 - 37', '43']] }, CX, Z_SUPORTE, `${FACE} + 0.5`, '2.5', '0.8', GRAFITE),
  corpoLivre('anelSuporte', 'Suporte do conector: anel', {
    tipo: 'revolucao', angulo: '360', segmentos: '48', perfil: { tipo: 'poligono', pontos: [['33.6', '0'], ['39', '0'], ['38', '6'], ['36.4', '7.5'], ['34.6', '7.5'], ['33.6', '6.5']] },
  }, [CX, `${FACE} - 1.5`, Z_SUPORTE], PRETO, DE_FRENTE, MEDIO),
  disco('fundoSuporte', 'Suporte do conector: encaixe', CX, Z_SUPORTE, `${FACE} - 1.6`, '66', '0.8', '0', ESCURO),
  // Prensa-cabos da alimentação (esquerda) e do cabo de recarga (direita).
  ...([-X_PRENSA, X_PRENSA] as const).flatMap((dx, k) => {
    const x = `${CX} + (${dx})`;
    return [
      corpoLivre(`porcaPrensa${k}`, 'Prensa-cabo: porca', sextavado(31, '11'), [x, 'yF - 34', 'zB + A * 0.034 - 9'], PRETO, undefined, MEDIO),
      corpoLivre(`capaPrensa${k}`, 'Prensa-cabo: capa', { tipo: 'revolucao', angulo: '360', segmentos: '24', perfil: { tipo: 'poligono', pontos: [['0', '0'], ['9.5', '0'], ['13', '5'], ['13', '12'], ['0', '12']] } }, [x, 'yF - 34', 'zB + A * 0.034 - 20'], PRETO, undefined, FINO),
    ];
  }),
  // A alimentação desce do prensa-cabo e entra na parede (ou na coluna do pedestal) por um eletroduto flexível.
  corpoLivre('eletrodutoFlex', 'Eletroduto flexível da alimentação', {
    tipo: 'varredura', perfil: { tipo: 'circulo', diametro: 'dEletroduto', segmentos: '20' },
    caminho: { pontos: [[`${CX} - ${X_PRENSA}`, 'yF - 34', 'zB + A * 0.034 - 18'], [`${CX} - ${X_PRENSA}`, 'yF - 34', `zB - ${QUEDA_ENTRADA}`], [`${CX} - ${X_PRENSA}`, 'yF', `zB - ${QUEDA_ENTRADA}`]], raios: ['32'] },
  }, ['0', '0', '0'], GRAFITE),
  disco('arruelaEletroduto', 'Arruela do eletroduto', `${CX} - ${X_PRENSA}`, `zB - ${QUEDA_ENTRADA}`, 'yF', 'dEletroduto + 16', '3', '1', GRAFITE, MEDIO),
];

// ───────────────────────── pedestal ─────────────────────────

const corposPedestal = (): Corpo[] => {
  const q = { quando: PEDESTAL };
  const { larguraBase: lb, fundoBase: pb, coluna: c } = PEDESTAL_RECARGA;
  const caixa = (id: string, nome: string, z: string, w: string, d: string, h: string, aresta: string, yc: string): Corpo =>
    corpoLivre(id, nome, { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: w, altura: d, raioCanto: '4' }, comprimento: h, arredondarArestas: aresta }, [CX, yc, z], FERRO, undefined, q);
  return [
    caixa('placaBase', 'Pedestal: placa da base', '0', String(lb), String(pb), '6', '1', `0 - ${pb / 2}`),
    caixa('coluna', 'Pedestal: coluna de chapa', '5.5', String(c), String(c), 'altPed - 5.5', '2', '0 - 75'),
    ...([-1, 1] as const).flatMap((s, k) => [0, 1].map((j) => corpoLivre(`reforco${k}${j}`, 'Pedestal: reforço da base', {
      tipo: 'extrusao', comprimento: '4', perfil: { tipo: 'poligono', pontos: [[String(49.5 * s), '5.8'], [String(90 * s), '5.8'], [String(90 * s), '14'], [String(54 * s), '105'], [String(49.5 * s), '105']] },
    }, [CX, j === 0 ? '0 - 27' : '0 - 119', '0'], FERRO, DE_FRENTE, q))),
    ...([[-80, -20], [80, -20], [-80, -130], [80, -130]] as const).flatMap(([dx, y], k) => [
      corpoLivre(`arruelaBase${k}`, 'Pedestal: arruela do chumbador', cilindro('24', '2', '20'), [`${CX} + (${dx})`, `0 - ${-y}`, '5.9'], ACO, undefined, { ...FINO, ...q }),
      corpoLivre(`porcaBase${k}`, 'Pedestal: porca do chumbador', sextavado(21, '10'), [`${CX} + (${dx})`, `0 - ${-y}`, '7.8'], ACO, undefined, { ...MEDIO, ...q }),
      corpoLivre(`hasteBase${k}`, 'Pedestal: ponta do chumbador', cilindro('12.5', '16', '16', '1'), [`${CX} + (${dx})`, `0 - ${-y}`, '8'], ACO, undefined, { ...FINO, ...q }),
    ]),
  ];
};

// ───────────────────────── conector Tipo 2 ─────────────────────────

/*
 * O conector é montado num quadro próprio: u = x, v para cima e w do bico (w = -45) para a empunhadura. O quadro gira só em X
 * (`gCon`): 0 com o bico no suporte e -138 pendurado pelo cabo, com o bico para a frente e para baixo.
 */
const RC = '90 + gCon';
const noConector = (v: number, w: number): Ponto3 => ['xCon', `yCon - (${v}) * sin(gCon) - (${w}) * cos(gCon)`, `zCon + (${v}) * cos(gCon) - (${w}) * sin(gCon)`];
const doConector = (id: string, nome: string, forma: FormaCorpo, v: number, w: number, material: string, extra: Partial<Corpo> = {}, u = 0): Corpo => {
  const [x, y, z] = noConector(v, w);
  return corpoLivre(id, nome, forma, [u === 0 ? x : `${x} + (${u})`, y, z], material, [RC, '0', '0'], extra);
};

/** Bico do Tipo 2: círculo cortado por um chato em cima (raio `r`, chato a 0,76 r). */
const chanfrado = (r: number): Array<[number, number]> => Array.from({ length: 33 }, (_, k): [number, number] => {
  const a = ((130.5 + (279 * k) / 32) * Math.PI) / 180;
  return [Math.round(r * Math.cos(a) * 100) / 100, Math.round(r * Math.sin(a) * 100) / 100];
});
const perfilChanfrado = (r: number): Perfil => ({ tipo: 'poligono', pontos: chanfrado(r).map(([u, v]): Ponto2 => [String(u), String(v)]) });
/** Contatos (u, v, diâmetro da luva): CP e PP em cima, L1/N e PE no meio, L2/L3 embaixo. CONFERIR as distâncias na IEC 62196-2. */
const CONTATOS = [[-8.5, 13.5, 8.5], [8.5, 13.5, 8.5], [-17, 0, 12.5], [0, 0, 12.5], [17, 0, 12.5], [-8.5, -14.5, 12.5], [8.5, -14.5, 12.5]] as const;

/** Oval de 24 lados, um pouco mais cheia que a elipse. */
const oval = (w: number, h: number): Perfil => ({ tipo: 'poligono', pontos: Array.from({ length: 24 }, (_, k): Ponto2 => {
  const a = (k * Math.PI) / 12;
  const cheio = (v: number): number => Math.sign(v) * Math.abs(v) ** 0.9;
  return [((w / 2) * cheio(Math.cos(a))).toFixed(2), ((h / 2) * cheio(Math.sin(a))).toFixed(2)]; // units-ok: coeficiente de fórmula, dado fixo
}) });

const corposConector = (): Corpo[] => [
  // Só o que aparece: dentro do suporte o bico fica escondido, e ele só é desenhado com o conector pendurado.
  doConector('bico', 'Conector: capa do bico', {
    tipo: 'varredura', perfil: { tipo: 'retangulo', largura: '3.4', altura: '44', raioCanto: '1' }, caminho: { fechado: true, pontos: chanfrado(29.8).map(([u, v]): Ponto3 => [String(u), String(v), '0']) },
  }, 0, -22, PRETO, { quando: SOLTO }),
  doConector('faceContatos', 'Conector: face dos contatos', { tipo: 'extrusao', perfil: perfilChanfrado(28.6), comprimento: '30' }, 0, -32, ESCURO, { quando: SOLTO }),
  ...CONTATOS.flatMap(([u, v, d], k) => [
    doConector(`luva${k}`, 'Conector: luva do contato', { tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: String(d), diametroInterno: String(d * 0.56), segmentos: '20' }, comprimento: '8', arredondarArestas: '0.5' }, v, -39, CINZA, { ...MEDIO, quando: SOLTO }, u),
    doConector(`pino${k}`, 'Conector: contato de cobre', { tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: String(d * 0.55), diametroInterno: String(d * 0.34), segmentos: '16' }, comprimento: '6' }, v, -37, COBRE, { ...FINO, quando: SOLTO }, u),
  ]),
  doConector('colar', 'Conector: colar', { tipo: 'extrusao', perfil: perfilChanfrado(35), comprimento: '9', arredondarArestas: '1.5' }, 0, 0, PRETO),
  doConector('junta', 'Conector: junta', { tipo: 'extrusao', perfil: perfilChanfrado(34.2), comprimento: '2.4' }, 0, 8.8, CINZA, FINO),
  // Corpo que afina e dobra 45° até a empunhadura; a ponta é fechada por um cone com o alívio de tração.
  doConector('empunhadura', 'Conector: empunhadura', {
    tipo: 'varreduraMesclada', perfilA: oval(67, 62), perfilB: oval(41, 47), caminho: { pontos: [['0', '0', '0'], ['0', '0', '66'], ['0', '-78', '144']], raios: ['62'], segmentosPorCurva: '9' },
  }, 0, 11, PRETO),
  { ...doConector('fecho', 'Conector: fecho da empunhadura', { tipo: 'transicao', perfilA: oval(40.4, 46.4), perfilB: oval(29, 32), comprimento: '9' }, -78, 155, GRAFITE), quadro: { origem: noConector(-78, 155), rotacao: ['135 + gCon', '0', '0'] } },
  doConector('alivio', 'Conector: alívio de tração do cabo', {
    tipo: 'varredura', perfil: { tipo: 'circulo', diametro: 'dCabo + 8', segmentos: '20' }, caminho: { pontos: [['0', '-82', '159'], ['0', '-98', '175']] },
  }, 0, 0, PRETO, MEDIO),
];

// ───────────────────────── cabo e gancho ─────────────────────────

const Z_GANCHO = `(zB - ${QUEDA_GANCHO})`;
const R = '(dVolta / 2)';
/** Centro das voltas: o cabo apoia na cava do gancho. */
const ZC = `(${Z_GANCHO} + dCabo / 2 - ${R})`;
const PASSO = '(dCabo + 1.5)';
/** Ponto da bobina no ângulo `a` (graus, sentido horário visto de frente); as voltas se afastam da parede uma a uma. */
const naVolta = (a: number): Ponto3 => [`${CX} + ${R} * cos(${a})`, `yF - 12 - dCabo / 2 - ${PASSO} * ${(a / 360).toFixed(4)}`, `${ZC} - ${R} * sin(${a})`]; // units-ok: coeficiente de fórmula, dado fixo
const arco = (ate: number): Ponto3[] => Array.from({ length: ate / 30 + 1 }, (_, k) => naVolta(k * 30));
const SAIDA: Ponto3[] = [
  [`${CX} + ${X_PRENSA}`, 'yF - 34', 'zB + A * 0.034 - 17'],
  [`${CX} + ${X_PRENSA}`, 'yF - 34', 'zB - 50'],
  [`${CX} + (${X_PRENSA} + ${R}) / 2 + 12`, 'yF - 26 - dCabo / 4', `(zB + ${ZC}) / 2 + 20`],
];

const cabo = (id: string, pontos: Ponto3[], quando: string): Corpo => corpoLivre(id, 'Cabo de recarga enrolado', {
  tipo: 'varredura', perfil: { tipo: 'circulo', diametro: 'dCabo', segmentos: '12' }, caminho: { suave: true, pontos, segmentosPorCurva: '6' },
}, ['0', '0', '0'], PRETO, undefined, { quando });

/** Subida da última volta ao conector: um arco só (Bézier), que sai vertical da volta e chega no eixo da empunhadura. */
const subida: Ponto3[] = [0.17, 0.34, 0.5, 0.66, 0.82].map((t) => {
  const [deVolta, puxaVolta, puxaConector] = [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t)];
  const [a, b, c, d] = [deVolta + puxaVolta, puxaVolta, puxaConector, t ** 3].map((v) => v.toFixed(4)); // units-ok: pesos da curva, dado fixo
  const [volta, alvo, fim] = [naVolta(900), noConector(-202, 279), noConector(-92, 169)];
  return [0, 1, 2].map((e) => `(${volta[e]}) * ${a} + (${alvo[e]}) * ${c} + (${fim[e]}) * ${d}${e === 2 ? ` + ${R} * ${b}` : ''}`) as Ponto3;
});

const corposCabo = (): Corpo[] => [
  // Duas voltas e meia: sobe pela esquerda até o conector guardado no suporte.
  cabo('caboGuardado', [
    ...SAIDA, ...arco(900),
    ...subida,
    noConector(-100, 177), noConector(-92, 169),
  ], GUARDADO),
  // Quase três voltas: passa por cima do gancho, e o conector pende à direita, com a empunhadura na vertical do cabo.
  cabo('caboPendurado', [
    ...SAIDA, ...arco(1020),
    [`${CX} + ${R} * 0.97`, 'yF - 68', `${ZC} + ${R} * 0.5`], ['xCon - 6', 'yF - 70', `${ZC} - ${R} * 0.02`],
    noConector(-108, 185), noConector(-92, 169),
  ], SOLTO),
  frente('placaGancho', 'Gancho do cabo: placa', `${CX} - 27`, `${Z_GANCHO} - 52`, '54', '84', 'yF', '3', '6', '0.6', FERRO),
  corpoLivre('parafusoGancho', 'Gancho do cabo: parafuso', cilindro('8.5', '2.6', '16', '1'), [`${CX} + (i == 3 ? 0 : (i == 1 ? -17 : 17))`, 'yF - 2.8', `${Z_GANCHO} + (i == 3 ? -42 : 21)`], ACO, DE_FRENTE, { ...FINO, repetir: '3' }),
  corpoLivre('gancho', 'Gancho do cabo: braço', {
    tipo: 'varredura', perfil: { tipo: 'retangulo', largura: '44', altura: '4', raioCanto: '1.5' },
    caminho: { pontos: [[CX, 'yF - 2', `${Z_GANCHO} - 2.2`], [CX, `yF - 27 - ${PASSO} * 3.4`, `${Z_GANCHO} - 2.2`], [CX, `yF - 37 - ${PASSO} * 3.4`, `${Z_GANCHO} + 36`]], raios: ['10'] },
  }, ['0', '0', '0'], FERRO),
];

/** Ligação com o carro: a empunhadura, com o conector no suporte, ou o bico, com ele pendurado. */
const escolha = (a: string, b: string): string => `${GUARDADO} ? ${a} : ${b}`;
const [EMP, BICO] = [noConector(-62, 160), noConector(0, -44)];
export const PONTA_CONECTOR: Ponto3 = [EMP[0], escolha(EMP[1], BICO[1]), escolha(EMP[2], BICO[2])];
export const SENTIDO_CONECTOR: Ponto3 = ['0', escolha('0 - 1', 'cos(gCon)'), escolha('0', 'sin(gCon)')];

export const corposCarregador = (): Corpo[] => [...corposGabinete(), ...corposPedestal(), ...corposConector(), ...corposCabo()];

/** Planta: aparelho com o raio, conector na frente e, no pedestal, a placa da base com a coluna. */
export function simbolosCarregador(): Simbolo2D[] {
  const yc = 'yF - P / 2';
  const raio: Primitivo2D = { tipo: 'polilinha', fechada: true, pontos: ([[0.1, 0.42], [-0.3, -0.06], [-0.04, -0.06], [-0.1, -0.42], [0.3, 0.06], [0.04, 0.06]] as const).map(([u, v]): Ponto2 => [`${CX} + P * ${u}`, `${yc} + P * ${v}`]) };
  const SAI = `(${GUARDADO} ? 70 : 12)`;
  const plugue: Primitivo2D[] = [
    { tipo: 'polilinha', fechada: true, pontos: [[`${CX} - 27`, 'yF - P'], [`${CX} + 27`, 'yF - P'], [`${CX} + 22`, `yF - P - ${SAI}`], [`${CX} - 22`, `yF - P - ${SAI}`]] },
  ];
  const aparelho = retanguloSuave('0', 'yF - P', 'L', 'P', 'P * 0.35');
  const base = PEDESTAL_RECARGA;
  const quadro = (w: number, y0: number, y1: number): Primitivo2D => ({ tipo: 'polilinha', fechada: true, pontos: [[`${CX} - ${w / 2}`, `0 - ${y0}`], [`${CX} + ${w / 2}`, `0 - ${y0}`], [`${CX} + ${w / 2}`, `0 - ${y1}`], [`${CX} - ${w / 2}`, `0 - ${y1}`]] });
  return [
    { ...simboloPlantaMovel(aparelho, [raio, ...plugue, linha('0', '0', 'L', '0')], 'montagem == "parede"'), id: 'planta_parede' },
    { ...simboloPlantaMovel(aparelho, [raio, ...plugue, quadro(base.larguraBase, 0, base.fundoBase), quadro(base.coluna, 25, base.frente)], PEDESTAL), id: 'planta_pedestal' },
  ];
}
