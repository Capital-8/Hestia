import type { Corpo, Perfil, Ponto2, Ponto3, SecaoForma } from '../tiposCorpo.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { corpoLivre, FINO, gabinete, GRAFITE, MEDIO, PRETO } from './eletroFormas.ts';
import { simboloPlantaMovel } from './moveisSimbolos.ts';

/*
 * Corpos do tanquinho (ver `tanquinho.ts`), na ordem em que a fábrica monta: gabinete injetado com quatro colunas que viram pés,
 * tanque injetado numa peça só (cuba por dentro, aro por fora), batedor no fundo, painel com o timer, tampa articulada atrás e, nas
 * costas, a mangueira de saída pendurada na presilha. Frente em y = 0, costas do gabinete em `YB` e a mangueira entre elas e y = P.
 *
 * O contorno em planta é de oito lados, mais largo no meio. Guarda-se só a metade direita: fração de P e meia largura em fração de L.
 */

type Ex = string;
type Meia = readonly [f: number, a: number];

const PLASTICO = 'acab';
const YB = '(P - 30)';
/** Emenda do aro com o gabinete, fundo da cuba e face do painel. */
const ZS = '(A - 205)';
const ZF = '(A * 0.42)';
const ZP = '(A - 27)';
const CX = 'L / 2';
const YC = '(P * 0.43)';

/** Da frente para trás. */
const PLANTA: readonly Meia[] = [[0, 0.1], [0.006, 0.2], [0.022, 0.335], [0.2, 0.485], [0.42, 0.5], [0.66, 0.49], [0.944, 0.34]];
/** Altura da borda do aro, medida de A para baixo (mm): alta atrás, desce em curva para a frente. */
const BORDA: readonly Meia[] = [[0, 124], [0.022, 113], [0.05, 105], [0.085, 97], [0.2, 74], [0.3, 59], [0.42, 46], [0.55, 38], [0.66, 34], [0.78, 31], [0.944, 31]];

const r4 = (v: number): number => Math.round(v * 1e4) / 1e4;
/** Valor da tabela na fração `f` da profundidade. */
function em(tabela: readonly Meia[], f: number): number {
  const k = Math.max(1, tabela.findIndex(([x]) => x >= f));
  const [x0, y0] = tabela[k - 1]!;
  const [x1, y1] = tabela[k]!;
  return r4(y0 + ((y1 - y0) * (f - x0)) / (x1 - x0));
}
const meia = (f: number): Ex => `L * ${em(PLANTA, Math.min(f, 0.944))}`;
const borda = (f: number): Ex => `(A - ${em(BORDA, Math.min(f, 0.944))})`;

/** Espelha meia seção (x ≥ 0, de baixo para cima) em torno de x = 0. */
const espelhar = (p: ReadonlyArray<readonly [Ex, Ex]>): Ponto2[] => [...p.map(([x, z]): Ponto2 => [x, z]), ...[...p].reverse().map(([x, z]): Ponto2 => [`0 - (${x})`, z])];

/** Perfil da borda do aro, de fora para dentro: parede, ombro arredondado e o rebaixo onde a tampa assenta. */
const ombro = (a: Ex, t: Ex): ReadonlyArray<readonly [Ex, Ex]> => [
  [a, ZS], [a, `${t} - 26`], [`${a} - 2`, `${t} - 14`], [`${a} - 7`, `${t} - 5`], [`${a} - 14`, t], [`${a} - 22`, t], [`${a} - 24`, `${t} - 3`], [`${a} - 25`, `${t} - 13`],
];

const EM_PE: Ponto3 = ['90', '0', '0'];
type Secao = (f: number) => Perfil;
/** Trecho do aro entre duas ou mais frações da profundidade; a forma cresce de trás para a frente. */
const trecho = (id: string, nome: string, fs: readonly number[], perfil: Secao, dx = '0'): Corpo => corpoLivre(id, nome, {
  tipo: 'secoes', suave: false,
  secoes: fs.map((f): SecaoForma => ({ perfil: perfil(f), posicao: f === 0.944 ? '0' : `${YB} - P * ${f}` })),
}, [`${CX} + ${dx}`, YB, '0'], PLASTICO, EM_PE);

/** Frente e costas do aro: maciças de lado a lado, com o rebaixo da tampa no meio. */
const ponte: Secao = (f) => ({ tipo: 'poligono', pontos: espelhar([...ombro(meia(f), borda(f)), [`${meia(f)} - 38`, `${borda(f)} - 15`]]) });
/** Testa da frente, por fora da tampa: cheia até a borda e arredondada para quem olha. */
const testa: Secao = (f) => {
  const [a, t] = [meia(f), `(${borda(f)} - 12)`];
  const d = f < 0.01 ? 0.5 : 1;
  return { tipo: 'poligono', pontos: espelhar([[a, ZS], [a, `${t} - 26`], [`${a} - ${2 * d}`, `${t} - 14`], [`${a} - ${7 * d}`, `${t} - 5`], [`${a} - ${14 * d}`, t], [`${a} - ${28 * d}`, t]]) };
};
/** Lateral do aro: só a parede de um lado. */
const lateralDoAro = (lado: -1 | 1): Secao => (f) => {
  const [a, t] = [meia(f), borda(f)];
  const p: Ponto2[] = [...ombro(a, t), [`${a} - 38`, `${t} - 15`], [`${a} - 42`, `${t} - 18`], [`${a} - 44`, ZS]].map(([x, z]) => [lado < 0 ? `0 - (${x})` : x!, z!]);
  return { tipo: 'poligono', pontos: lado < 0 ? p.reverse() : p };
};

/** Tanque injetado: o aro por fora e, por dentro, a parede da cuba em volta e o fundo. */
function tanque(): Corpo[] {
  const fs = [0.755, 0.66, 0.55, 0.42, 0.3, 0.2, 0.13, 0.075];
  // A cuba desce até o fundo fechando 34 mm; em cima termina atrás do aro.
  const alto = `A - 128 - ${ZF}`;
  return [
    trecho('aroCostas', 'Tanque: aro, costas', [0.944, 0.85, 0.755], ponte),
    trecho('aroLatE', 'Tanque: aro, lateral esquerda', fs, lateralDoAro(-1)),
    trecho('aroLatD', 'Tanque: aro, lateral direita', fs, lateralDoAro(1)),
    trecho('aroFrente', 'Tanque: aro, frente', [0.075, 0.05, 0.033], ponte),
    trecho('aroTesta', 'Tanque: aro, testa da frente', [0.033, 0.022, 0.006, 0], testa),
    corpoLivre('cuba', 'Tanque: parede da cuba', {
      tipo: 'varredura', perfil: { tipo: 'poligono', pontos: [['34', '0'], ['40', '0'], ['40', '4'], ['46', '5'], ['46', '9'], ['37', '18'], ['5', `${alto} - 6`], ['3', alto], ['-30', alto], ['-30', `${alto} - 4`], ['0', `${alto} - 4`]] },
      caminho: { fechado: true, pontos: voltaDaCuba(ZF), raios: ['50', '50', '200', '40', '40', '40', '40', '200'], segmentosPorCurva: '5' },
    }, ['0', '0', '0'], PLASTICO),
    corpoLivre('cubaFundo', 'Tanque: fundo da cuba', { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: voltaDaCuba('0', 37).map(([x, y]): Ponto2 => [x, y]), raioCanto: '20' }, comprimento: '5' }, ['0', '0', ZF], PLASTICO),
  ];
}

/** Boca da cuba em planta, anti-horária a partir da direita, recuada de `r` mm. */
function voltaDaCuba(z: Ex, r = 0): Ponto3[] {
  const meiaVolta: Array<readonly [Ex, Ex]> = [[`L * 0.452 - ${41 + r}`, `P * 0.752 - ${r}`], [`L * 0.5 - ${42 + r}`, 'P * 0.5'], [`L * 0.485 - ${42 + r}`, 'P * 0.22'], [`L * 0.385 - ${44 + r4(r * 0.6)}`, `P * 0.078 + ${r}`]];
  const d = meiaVolta.map(([x, y]): Ponto3 => [`${CX} + ${x}`, y, z]);
  const e = meiaVolta.map(([x, y]): Ponto3 => [`${CX} - (${x})`, y, z]);
  // direita de trás não vem primeiro: começa na lateral direita e segue anti-horário.
  return [d[1]!, d[0]!, e[0]!, e[1]!, e[2]!, e[3]!, d[3]!, d[2]!];
}

/** Volta do contorno em planta, anti-horária a partir das costas, recuada de `r` mm. */
function volta(r: number, z: Ex): Ponto3[] {
  const meiaVolta: Array<readonly [Ex, Ex]> = [
    [`L * 0.34 - ${r}`, `${YB} - ${r}`], [`L * 0.49 - ${r}`, 'P * 0.66'], [`L * 0.5 - ${r}`, 'P * 0.42'], [`L * 0.485 - ${r}`, 'P * 0.2'], [`L * 0.335 - ${r4(r * 0.5)}`, `P * 0.022 + ${r}`], ['L * 0.2', `P * 0.006 + ${r}`],
  ];
  return [
    ...meiaVolta.map(([x, y]): Ponto3 => [`${CX} - (${x})`, y, z]),
    [CX, String(r), z],
    ...[...meiaVolta].reverse().map(([x, y]): Ponto3 => [`${CX} + (${x})`, y, z]),
  ];
}
/** Raio de cada quina da volta, a partir da segunda (a primeira é a última da lista). */
const RAIOS = ['40', '200', '14', '14', '200', '200', '200', '14', '14', '200', '40', '14', '14'];
/** Parede que corre em volta: perfil (para dentro, para cima). */
const cinta = (id: string, nome: string, r: number, z: Ex, pontos: Ponto2[], material: string): Corpo => corpoLivre(id, nome, {
  tipo: 'varredura', perfil: { tipo: 'poligono', pontos }, caminho: { fechado: true, pontos: volta(r, z), raios: RAIOS, segmentosPorCurva: '4' },
}, ['0', '0', '0'], material);

/** Quanto o gabinete fecha para baixo (mm por lado). */
const CONICO = 15;
const Z0 = '24';

function gabineteInjetado(): Corpo[] {
  const h = `${ZS} - ${Z0}`;
  // Coluna: nervura em pé na quina do chanfro, do piso à emenda, acompanhando a inclinação da parede.
  const coluna = (id: string, nome: string, lado: -1 | 1, atras: boolean): Corpo => {
    const x = (r: number): Ex => `${CX} + ${lado} * (L * ${atras ? 0.34 : 0.335} - ${r})`;
    const y = (r: number): Ex => (atras ? `${YB} - ${r}` : `P * 0.022 + ${r}`);
    return corpoLivre(id, nome, {
      tipo: 'secoes', suave: false,
      secoes: [
        { perfil: { tipo: 'retangulo', largura: '30', altura: '26', raioCanto: '5' }, posicao: '0' },
        { perfil: { tipo: 'retangulo', largura: '24', altura: '18', raioCanto: '5' }, posicao: '60', desvio: [`${lado} * ${r4(CONICO * 0.07)}`, '0'] },
        { perfil: { tipo: 'retangulo', largura: '17', altura: '14', raioCanto: '5' }, posicao: `${ZS} - 9`, desvio: [String(lado * CONICO * 0.6), String((atras ? 1 : -1) * CONICO)] },
      ],
    }, [x(CONICO + 6), y(CONICO + 7), '0'], PLASTICO);
  };
  return [
    cinta('gabinete', 'Gabinete injetado', 5, Z0, [[String(CONICO), '0'], [String(CONICO + 4), '0'], ['4', h], ['0', h]], PLASTICO),
    cinta('friso', 'Gabinete: friso da emenda', 1, `${ZS} - 18`, [['6', '0'], ['1', '1.5'], ['0', '4'], ['0', '12'], ['1.5', '14.4'], ['6', '14.4']], PLASTICO),
    coluna('colunaFE', 'Coluna e pé frontal esquerdo', -1, false),
    coluna('colunaFD', 'Coluna e pé frontal direito', 1, false),
    coluna('colunaTE', 'Coluna e pé traseiro esquerdo', -1, true),
    coluna('colunaTD', 'Coluna e pé traseiro direito', 1, true),
    corpoLivre('base', 'Base com o motor', { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: volta(48, '0').map(([x, y]): Ponto2 => [x, y]) }, comprimento: '8' }, ['0', '0', '30'], GRAFITE),
    // Faixa escura da frente, sem marca: acompanha a barriga da parede.
    corpoLivre('faixa', 'Faixa da frente', {
      tipo: 'varredura', perfil: { tipo: 'retangulo', largura: '3', altura: '15', raioCanto: '1' },
      caminho: { pontos: [['L * 0.235', 'P * 0.0137 + 15.5', 'A * 0.2'], ['L * 0.3', 'P * 0.006 + 15.5', 'A * 0.2'], [CX, '15.5', 'A * 0.2'], ['L * 0.7', 'P * 0.006 + 15.5', 'A * 0.2'], ['L * 0.765', 'P * 0.0137 + 15.5', 'A * 0.2']], raios: ['200', '200', '200'], segmentosPorCurva: '4' },
    }, ['0', '0', '0'], PRETO, undefined, MEDIO),
  ];
}

/** Batedor: prato torneado, cinco pás em folha, cubo e os furos entre elas. */
function batedor(): Corpo[] {
  const r = '(L * 0.262)';
  const cinco = { matriz: { tipo: 'circular' as const, quantidade: '5', eixo: 'z' as const, angulo: '360', centro: [CX, YC, '0'] as Ponto3 } };
  const folha = (t: number, w: number): Ponto2 => [`${r} * ${w}`, `${r} * ${t}`];
  const pa: Ponto2[] = [folha(0.1, 0.03), folha(0.3, 0.12), folha(0.52, 0.18), folha(0.74, 0.17), folha(0.95, 0.07), folha(0.95, -0.05), folha(0.7, -0.05), folha(0.1, -0.05)];
  const z = `${ZF} + 5`;
  return [
    corpoLivre('batedor', 'Batedor: prato', {
      tipo: 'revolucao', angulo: '360', segmentos: '48',
      perfil: { tipo: 'poligono', pontos: [['0', '-1'], [`${r} + 7`, '-1'], [`${r} + 7`, '7'], [`${r} + 4`, '9'], [`${r} + 1`, '7'], [`${r} - 4`, '6'], [`${r} * 0.6`, '9'], [`${r} * 0.3`, '15'], ['0', '18']] },
    }, [CX, YC, z], GRAFITE),
    corpoLivre('batedorPas', 'Batedor: pás', { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: pa, raioCanto: '4' }, comprimento: '36', arredondarArestas: '6' }, [CX, YC, z], GRAFITE, undefined, cinco),
    corpoLivre('batedorCubo', 'Batedor: cubo e parafuso', { tipo: 'revolucao', angulo: '360', segmentos: '24', perfil: { tipo: 'poligono', pontos: [['0', '0'], ['17', '0'], ['15', '38'], ['11', '41'], ['5', '41'], ['5', '39'], ['0', '39']] } }, [CX, YC, z], GRAFITE, undefined, MEDIO),
    ...([[0.5, -5], [0.63, -11], [0.63, 0], [0.76, -15], [0.76, -5], [0.76, 5]] as const).map(([t, g], k) => corpoLivre(`batedorFuro${k + 1}`, 'Batedor: furos', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '7', segmentos: '8' }, comprimento: '3' },
      [`${CX} + ${r} * ${t} * sin(${g - 24})`, `${YC} + ${r} * ${t} * cos(${g - 24})`, `${z} + ${r4(9.6 - (t - 0.52) * 9)} - 2`], PRETO, undefined, { ...FINO, ...cinco })),
  ];
}

/** Dentro da cuba, na parede de trás: gaveta de sabão no canto e filtro de fiapos no meio. */
function acessoriosDaCuba(): Corpo[] {
  const R = '(L * 0.23)';
  const quarto = (raio: Ex): Ponto2[] => [['0', '0'], ...[0, 18, 36, 54, 72, 90].map((g): Ponto2 => [`${raio} * cos(${g})`, `0 - ${raio} * sin(${g})`])].reverse() as Ponto2[];
  const o: [Ex, Ex] = [`${CX} - ${meia(0.72)} + 38`, 'P * 0.752'];
  return [
    corpoLivre('sabao', 'Dispenser de sabão: fundo', { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: quarto(R) }, comprimento: '4' }, [...o, 'A - 92'], PLASTICO),
    corpoLivre('sabaoBorda', 'Dispenser de sabão: borda', {
      tipo: 'revolucao', angulo: '90', segmentos: '16', perfil: { tipo: 'poligono', pontos: [[`${R} - 7`, '0'], [R, '0'], [R, '34'], [`${R} - 2`, '36'], [`${R} - 5`, '36'], [`${R} - 7`, '34']] },
    }, [...o, 'A - 92'], PLASTICO, ['0', '0', '-90']),
    corpoLivre('sabaoGrade', 'Dispenser de sabão: saída', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '46', altura: '22', raioCanto: '8' }, comprimento: '5', arredondarArestas: '1' }, [`${o[0]} + ${R} * 0.42`, `${o[1]} - ${R} * 0.3`, 'A - 89'], GRAFITE, ['0', '0', '-12'], MEDIO),
    gabinete('filtro', 'Filtro de fiapos', `${CX} - 36`, 'P * 0.725 - 8', 'A - 158', '72', 'P * 0.03 + 8', '46', '7', '4', GRAFITE),
    corpoLivre('filtroRasgos', 'Filtro de fiapos: rasgos', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '4', altura: '30' }, comprimento: '1' }, [`${CX} - 27 + 6 * (i - 1)`, 'P * 0.725 - 7.8', 'A - 135'], PRETO, EM_PE, { ...FINO, repetir: '10' }),
  ];
}

/** Painel em lente, com o botão do timer, a escala em volta e as legendas. */
function painel(): Corpo[] {
  const w = 'L * 0.3';
  const y0 = 'P * 0.778';
  const contorno: Ponto2[] = [
    [`${CX} - ${w}`, 'P * 0.8'], [`${CX} - L * 0.16`, `${y0} + 3`], [CX, y0], [`${CX} + L * 0.16`, `${y0} + 3`], [`${CX} + ${w}`, 'P * 0.8'],
    [`${CX} + ${w} + 6`, 'P * 0.84'], [`${CX} + L * 0.22`, `${YB} - 14`], [CX, `${YB} - 7`], [`${CX} - L * 0.22`, `${YB} - 14`], [`${CX} - ${w} - 6`, 'P * 0.84'],
  ];
  const yb = '(P * 0.389 + (P - 30) * 0.5 - 2)';
  const giro = (quantidade: string, angulo: string): Partial<Corpo> => ({ matriz: { tipo: 'circular', quantidade, eixo: 'z', angulo, centro: [CX, yb, '0'] } });
  return [
    corpoLivre('painel', 'Painel de comando', { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: contorno, raioCanto: '5' }, comprimento: '9', arredondarArestas: '2' }, ['0', '0', `${ZP} - 9`], PRETO),
    corpoLivre('timerAro', 'Timer: aro', { tipo: 'revolucao', angulo: '360', segmentos: '40', perfil: { tipo: 'poligono', pontos: [['20', '-1'], ['27', '-1'], ['27', '1.4'], ['25', '2.4'], ['20', '2.4']] } }, [CX, yb, ZP], 'comp_pvc_cinza', undefined, MEDIO),
    corpoLivre('timer', 'Timer: botão giratório', { tipo: 'revolucao', angulo: '360', segmentos: '40', perfil: { tipo: 'poligono', pontos: [['0', '-1'], ['23.5', '-1'], ['23', '9'], ['21', '13'], ['17', '15'], ['0', '15.6']] } }, [CX, yb, ZP], GRAFITE),
    corpoLivre('timerPega', 'Timer: pega', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '15', altura: '43', raioCanto: '5' }, comprimento: '27', arredondarArestas: '2.5' }, [CX, yb, ZP], GRAFITE, ['0', '0', '-38']),
    corpoLivre('timerMarca', 'Timer: marca de posição', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '2', altura: '12' }, comprimento: '0.5' }, [`${CX} + 14 * sin(38)`, `${yb} + 14 * cos(38)`, `${ZP} + 26.6`], 'comp_branco_eletrico', ['0', '0', '-38'], FINO),
    corpoLivre('timerEscala', 'Timer: escala de programas', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '2', altura: '6' }, comprimento: '0.6' }, [CX, `${yb} + 33`, `${ZP} - 0.2`], 'comp_branco_eletrico', undefined, { ...FINO, ...giro('12', '360') }),
    ...([-1, 1] as const).map((s) => corpoLivre(`legenda${s < 0 ? 'E' : 'D'}`, 'Painel: legendas', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'L * 0.085', altura: '1.8' }, comprimento: '0.6' }, [`${CX} + ${s} * L * 0.19`, `${yb} + 14 - 9 * (i - 1)`, `${ZP} - 0.2`], 'comp_branco_eletrico', undefined, { ...FINO, repetir: '4' })),
  ];
}

/** Tampa em casca: U virado para baixo que acompanha a borda do aro; na frente o U se fecha e vira a pega. Gira na dobradiça de trás. */
function tampa(): Corpo[] {
  const y0 = 'P * 0.768';
  const z0 = `${borda(0.768)} - 11`;
  const casca = (f: number, a: Ex, fecha: boolean, k = 1): SecaoForma => {
    const b = `${borda(f)} - 11 - (${z0})`;
    const d = (mm: number): Ex => `${a} - ${r4(mm * k)}`;
    const teto = fecha ? 2 : 15;
    return {
      posicao: `${y0} - P * ${f}`,
      perfil: {
        tipo: 'poligono',
        pontos: [
          ...espelhar([[a, b], [d(0), `${b} + 9`], [d(4), `${b} + 14`], [d(12), `${b} + 17`], [`(${a}) * 0.6`, `${b} + 20`], [`(${a}) * 0.25`, `${b} + 21`]]),
          ...espelhar([[d(3), b], [d(4), `${b} + ${fecha ? 1 : 8}`], [d(12), `${b} + ${fecha ? 1.4 : 13}`], [`(${a}) * 0.6`, `${b} + ${fecha ? 1.7 : 16}`], [`(${a}) * 0.25`, `${b} + ${teto + (fecha ? 0 : 2)}`]]).reverse(),
        ],
      },
    };
  };
  const dentro = (f: number): Ex => `${meia(f)} - 27`;
  const estreito = 'L * 0.315';
  const GIRO: Ponto3 = ['tampa == "aberta" ? -9 : 90', '0', '0'];
  return [
    corpoLivre('tampa', 'Tampa', {
      tipo: 'secoes', suave: false,
      secoes: [
        casca(0.768, estreito, false), casca(0.72, `L * ${r4(em(PLANTA, 0.72) * 0.95)} - 27`, false),
        ...[0.66, 0.55, 0.42, 0.3, 0.2, 0.11, 0.07].map((f) => casca(f, dentro(f), false)),
        casca(0.055, dentro(0.055), true), casca(0.036, 'L * 0.27', true, 0.8), casca(0.028, 'L * 0.2', true, 0.5),
      ],
    }, [CX, y0, z0], 'corTampa', GIRO),
    ...([-1, 1] as const).map((lado) => corpoLivre(`tampaCava${lado < 0 ? 'E' : 'D'}`, 'Tampa: cava de pega em relevo', {
      tipo: 'secoes', suave: false,
      secoes: ([[0.62, 0.006, 0.325], [0.57, 0.028, 0.33], [0.42, 0.042, 0.335], [0.27, 0.028, 0.325], [0.22, 0.006, 0.31]] as const).map(([f, w, x]): SecaoForma => ({
        posicao: `${y0} - P * ${f}`, perfil: { tipo: 'retangulo', largura: `L * ${w * 2}`, altura: '3', raioCanto: '1' }, desvio: [`${lado} * L * ${x}`, `${borda(f)} - 11 - (${z0}) + 18.3`],
      })),
    }, [CX, y0, z0], 'corTampa', GIRO, MEDIO)),
    corpoLivre('dobradica', 'Tampa: pinos da dobradiça', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '9', segmentos: '16' }, comprimento: '26' }, [`${CX} + (i == 1 ? 0 - L * 0.315 : L * 0.315 - 26)`, `${y0} + 3`, `${borda(0.768)} - 7`], PRETO, ['0', '90', '0'], { ...MEDIO, repetir: '2' }),
  ];
}

/** Costas: bocal e mangueira de saída pendurada na presilha, entrada de água de 3/4" e o cabo. */
function costas(): Corpo[] {
  const x = `${CX} - L * 0.2`;
  const y = 'P - 13.5';
  const CINZA = 'comp_pvc_cinza';
  const bocal = (id: string, nome: string, cx: Ex, z: Ex, yDe: Ex, r: number, h: Ex): Corpo => corpoLivre(id, nome, {
    tipo: 'revolucao', angulo: '360', segmentos: '24', perfil: { tipo: 'poligono', pontos: [['0', '0'], [String(r + 6), '0'], [String(r + 6), '4'], [String(r), '6'], [String(r), h], ['0', h]] },
  }, [cx, yDe, z], CINZA, ['-90', '0', '0'], MEDIO);
  return [
    bocal('saida', 'Saída de água: bocal', x, '110', 'P - 54', 15, '28'),
    corpoLivre('mangueira', 'Mangueira de saída', {
      tipo: 'varredura', perfil: { tipo: 'anel', diametroExterno: '26', diametroInterno: '20', segmentos: '14' },
      caminho: { pontos: [[x, 'P - 32', '110'], [x, y, '110'], [x, y, 'A - 88'], [`${x} + L * 0.17`, y, 'A - 88'], [`${x} + L * 0.17`, y, 'A * 0.55']], raios: ['18', 'L * 0.08', 'L * 0.08'], segmentosPorCurva: '8' },
    }, ['0', '0', '0'], CINZA),
    // Presilha em meia-lua presa na travessa de trás do aro.
    gabinete('presilha', 'Presilha da mangueira', `${x} - 19`, 'P - 33', 'A - 196', 'L * 0.17 + 38', '7', '16', '3', '1', PLASTICO, MEDIO),
    corpoLivre('presilhaGancho', 'Presilha: ganchos', { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: '34', altura: '31', espessura: '2.5', raioCanto: '9' }, comprimento: '12' }, [`${x} + (i - 1) * L * 0.17`, 'P - 15.5', 'A - 194'], PLASTICO, undefined, { ...MEDIO, repetir: '2' }),
    bocal('entrada', 'Entrada de água 3/4"', `${CX} + L * 0.2`, 'A - 80', 'P - 31', 13, '25'),
    bocal('cabo', 'Saída do cabo de força', `${CX} + L * 0.2`, '120', 'P - 52', 6, '34'),
  ];
}

export const corposTanquinho = (): Corpo[] => [...gabineteInjetado(), ...tanque(), ...batedor(), ...acessoriosDaCuba(), ...painel(), ...tampa(), ...costas()];

/** Planta: contorno de oito lados, tampa, painel com o timer e o círculo do batedor. */
export const simbolosTanquinho = (): Simbolo2D[] => {
  const contorno = volta(0, '0').map(([x, y]): [string, string] => [x, y]);
  const interno = (fs: readonly number[], folga: number): Primitivo2D => {
    const d = fs.map((f): [string, string] => [`${meia(f)} - ${folga}`, `P * ${f}`]);
    return { tipo: 'polilinha', fechada: true, pontos: [...d.map(([a, y]): Ponto2 => [`${CX} + ${a}`, y]), ...[...d].reverse().map(([a, y]): Ponto2 => [`${CX} - (${a})`, y])] };
  };
  const yb = '(P * 0.389 + (P - 30) * 0.5 - 2)';
  return [simboloPlantaMovel(contorno, [
    interno([0.06, 0.2, 0.42, 0.66, 0.77], 27),
    { tipo: 'circulo', centro: [CX, YC], raio: 'L * 0.262' },
    { tipo: 'circulo', centro: [CX, YC], raio: 'L * 0.03' },
    { tipo: 'circulo', centro: [CX, yb], raio: '24' },
  ])];
};
