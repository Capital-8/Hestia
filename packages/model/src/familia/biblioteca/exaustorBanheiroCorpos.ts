import type { Corpo, FormaCorpo, Perfil, Ponto2, Ponto3 } from '../tiposCorpo.ts';
import { GRAFITE, FINO, MEDIO, corpoLivre } from './eletroFormas.ts';

/*
 * Forma 3D do exaustor de banheiro, igual na parede e no teto. Cada ponto é dado por (x, w, v): `x` na largura, `w` a distância ao
 * plano em que o aparelho se apoia (negativo para o lado do cômodo, positivo para dentro da parede ou do forro) e `v` na outra
 * direção da grade. A `Montagem` leva esses três números para os eixos da família; o desenho é um só.
 *
 * Partes, na ordem de montagem: quadro de suporte com o bocal, parafusos, motor preso por três braços, hélice, capa frontal (moldura e
 * frente com a boca redonda), lâminas da grade e a nervura que as segura por trás. Parâmetros derivados usados: `dE` diâmetro do
 * bocal, `prof` quanto ele entra, `dBoca` abertura da capa, `passoLam` passo das lâminas e `avancoPa` meio avanço da pá.
 */

type Ex = string;
type Extra = Partial<Corpo>;

export interface Montagem {
  /** Leva (x, w, v) aos eixos da família. */
  p: (x: Ex, w: Ex, v: Ex) => Ponto3;
  /** Extrusão que cresce para o cômodo (perfil: u = x, v = v). */
  sala: Ponto3;
  /** Extrusão que cresce para dentro da parede ou do forro. */
  dentro: Ponto3;
  /** Perfil (u = tangente, v = para dentro) que cresce do centro para fora, no ângulo dado. */
  raio: (graus: Ex) => Ponto3;
  /** Quanto a capa avança no cômodo. */
  sal: Ex;
  /** Medida da grade na direção `v`. */
  alt: Ex;
}

export const NA_PAREDE: Montagem = {
  p: (x, w, v) => [x, w, `hInst + ${v}`], sala: ['90', '0', '0'], dentro: ['-90', '0', '0'], raio: (g) => ['0', g, '0'], sal: 'sal', alt: 'A',
};

/** No forro a capa olha para baixo; a altura da família começa na ponta das lâminas. */
export const noTeto = (salMm: number): Montagem => ({
  p: (x, w, v) => [x, `P - (${v})`, `${salMm} + (${w})`], sala: ['180', '0', '0'], dentro: ['0', '0', '0'], raio: (g) => ['90', '0', g], sal: String(salMm), alt: 'P',
});

const CAPA = 'acab';
const HELICE = 'comp_cinza_medidor';
const LAMINAS = 13;
const PAS = 6;
/** Frente da capa: fica 2 mm atrás da ponta das lâminas. */
const ESP_FRENTE = 16;

/** Número de fórmula com até quatro casas. */
const n4 = (v: number): number => Math.round(v * 1e4) / 1e4;

const circulo = (diametro: Ex, segmentos = '48'): Perfil => ({ tipo: 'circulo', diametro, segmentos });
const placaComBoca = (largura: Ex, altura: Ex, raio: Ex, diametro: Ex): Perfil => ({
  tipo: 'contorno', externo: { tipo: 'retangulo', largura, altura, raio }, furos: [{ tipo: 'circulo', diametro, segmentos: '56' }],
});

/** Meio disco (aleta de retenção): `s` = 1 a metade de cima, -1 a de baixo. */
function meiaLua(s: 1 | -1): Ponto2[] {
  const pontos: Ponto2[] = [];
  for (let k = 0; k <= 12; k++) {
    const a = (Math.PI * k) / 12;
    pontos.push([`(dE / 2 - 2.6) * ${n4(Math.cos(a))}`, `${s} * (1.2 + (dE / 2 - 3.8) * ${n4(Math.sin(a))})`]);
  }
  return s === 1 ? pontos : pontos.reverse();
}

export function corposExaustor(m: Montagem): Corpo[] {
  const cx = 'L / 2';
  const cv = `${m.alt} / 2`;
  const peca = (id: string, nome: string, forma: FormaCorpo, origem: Ponto3, rotacao: Ponto3, material: string, extra: Extra = {}): Corpo =>
    corpoLivre(id, nome, forma, origem, material, rotacao, extra);
  /** Cresce para dentro a partir de `w`, centrado na boca. */
  const noEixo = (id: string, nome: string, perfil: Perfil, w: Ex, comprimento: Ex, aresta: Ex, material: string, extra: Extra = {}): Corpo =>
    peca(id, nome, { tipo: 'extrusao', perfil, comprimento, arredondarArestas: aresta }, m.p(cx, w, cv), m.dentro, material, extra);

  /** Pá de hélice em S suave, mais larga na ponta; `h` é a meia corda em fração do diâmetro. Passa pelo centro do perfil. */
  const secaoPa = (h: number): Perfil => {
    const face = (esp: number): Ponto2[] => [[-1, -1], [-0.45, -0.56], [0.45, 0.56], [1, 1]].map(([u, v]): Ponto2 => [`dE * ${n4(h * u!)}`, `avancoPa * ${n4(v! * h / 0.17)} + ${esp}`]);
    return { tipo: 'poligono', pontos: [...face(-0.8), ...face(0.8).reverse()] };
  };
  const giro = (graus: Ex): Ponto3 => m.raio(graus);

  const yLam = `(i - ${(LAMINAS + 1) / 2}) * passoLam`;
  const noCirculo = 'grade == "circular"';
  const compLam = `(${noCirculo} ? 2 * sqrt(pow(dBoca / 2, 2) - pow(${yLam}, 2)) + L * 0.07 : L - 7)`;

  return [
    // Suporte que fica preso na parede ou no forro: chapa plástica com a boca do duto, colar e bocal.
    peca('quadro', 'Quadro de suporte', { tipo: 'extrusao', perfil: placaComBoca('L - 7', `${m.alt} - 7`, '6', 'dE - 5'), comprimento: '4' }, m.p(cx, '0', cv), m.sala, CAPA),
    noEixo('colar', 'Colar do bocal', { tipo: 'anel', diametroExterno: 'dE + 5', diametroInterno: 'dE - 0.4', segmentos: '56' }, '0', '6', '0.8', CAPA, MEDIO),
    noEixo('bocal', 'Bocal do duto', { tipo: 'anel', diametroExterno: 'dE', diametroInterno: 'dE - 4', segmentos: '56' }, '-2', 'prof + 2', '0.6', CAPA),
    ...[['E', '0.09', '0.91'], ['D', '0.91', '0.91'], ['EB', '0.09', '0.09'], ['DB', '0.91', '0.09']].map(([s, fx, fv]) =>
      noEixoEm(m, `parafuso${s}`, 'Parafuso de fixação', circulo('4', '12'), `L * ${fx}`, '-6.5', `${m.alt} * ${fv}`, '26.5', 'comp_aco_galv', FINO)),
    noEixoEm(m, 'cabo', 'Cabo de alimentação', circulo('7', '20'), 'L * 0.2', '-4', `${m.alt} * 0.13`, '4 + saiCabo', GRAFITE, MEDIO),

    // Motor no eixo do bocal, preso por três braços; a hélice gira na frente dele.
    noEixo('motor', 'Motor', circulo('dE * 0.4', '36'), 'prof * 0.3', 'prof * 0.45', '2', GRAFITE, MEDIO),
    peca('braco', 'Braço do motor', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '5', altura: 'prof * 0.14' }, comprimento: 'dE * 0.3 - 2.5' }, naDirecao(m, 'dE * 0.19', 'prof * 0.62', '120 * i - 90'), giro('120 * i - 90'), CAPA, { ...MEDIO, repetir: '3' }),
    peca('cubo', 'Hélice: cubo', {
      tipo: 'revolucao', angulo: '360', segmentos: '40',
      perfil: { tipo: 'poligono', pontos: [['0', '-2'], ['dE * 0.1', '-2'], ['dE * 0.2', '-1'], ['dE * 0.225', '1.5'], ['dE * 0.225', 'prof * 0.34'], ['dE * 0.205', 'prof * 0.34'], ['dE * 0.205', '4'], ['0', '4']] },
    }, m.p(cx, '0', cv), m.dentro, HELICE, MEDIO),
    peca('pa', 'Hélice: pá', { tipo: 'secoes', suave: false, secoes: [{ perfil: secaoPa(0.09), posicao: '0' }, { perfil: secaoPa(0.17), posicao: 'dE * 0.24' }] }, naDirecao(m, 'dE * 0.215', 'prof * 0.16', `${360 / PAS} * i`), giro(`${360 / PAS} * i`), HELICE, { ...MEDIO, repetir: String(PAS) }),
    peca('eixo', 'Hélice: porca do eixo', { tipo: 'extrusao', perfil: circulo('dE * 0.09', '24'), comprimento: '2.5', arredondarArestas: '0.8' }, m.p(cx, '-1.8', cv), m.sala, GRAFITE, MEDIO),

    // Capa frontal de encaixe: moldura em volta do quadro e frente arredondada com a boca redonda.
    peca('moldura', 'Capa frontal: moldura', { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: 'L', altura: m.alt, espessura: '2.5', raioCanto: 'L * 0.06' }, comprimento: `${m.sal} * 0.72 - 2` }, m.p(cx, '-1.5', cv), m.sala, CAPA),
    peca('frente', 'Capa frontal: frente', { tipo: 'extrusao', perfil: placaComBoca('L', m.alt, 'L * 0.06', 'dBoca'), comprimento: `min(${ESP_FRENTE}, ${m.sal} * 0.56)`, arredondarArestas: `${m.sal} * 0.24` }, m.p(cx, `min(${ESP_FRENTE}, ${m.sal} * 0.56) + 2 - ${m.sal}`, cv), m.sala, CAPA),
    peca('nervura', 'Grade: nervura de apoio', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '4', altura: 'dBoca + 4' }, comprimento: '4' }, m.p(cx, `7 - ${m.sal}`, cv), m.sala, CAPA, MEDIO),
    peca('lamina', 'Grade: lâmina', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: compLam, altura: 'passoLam * 0.36', raioCanto: 'passoLam * 0.17' }, comprimento: '6', arredondarArestas: '1.1' }, m.p(cx, `6 - ${m.sal}`, `${cv} + ${yLam}`), m.sala, CAPA, { repetir: String(LAMINAS) }),

    // Aletas de retenção na ponta do bocal: fecham com o aparelho desligado (modelo de lâminas inteiras).
    ...([1, -1] as const).map((s) => peca(s === 1 ? 'aletaA' : 'aletaB', 'Aleta de retenção', { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: meiaLua(s) }, comprimento: '1' }, m.p(cx, 'prof - 6', cv), m.dentro, CAPA, { ...MEDIO, quando: 'grade == "lamelas"' })),
    peca('eixoAleta', 'Eixo das aletas', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'dE - 3', altura: '2.6' }, comprimento: '3' }, m.p(cx, 'prof - 7', cv), m.dentro, CAPA, { ...MEDIO, quando: 'grade == "lamelas"' }),
  ];
}

/** Cilindro que entra na parede ou no forro em um ponto qualquer da grade. */
function noEixoEm(m: Montagem, id: string, nome: string, perfil: Perfil, x: Ex | undefined, w: Ex, v: Ex, comprimento: Ex, material: string, extra: Extra): Corpo {
  return corpoLivre(id, nome, { tipo: 'extrusao', perfil, comprimento }, m.p(x ?? 'L / 2', w, v), material, m.dentro, extra);
}

/** Ponto a `r` do eixo, na direção em que a extrusão de `Montagem.raio(graus)` cresce. */
function naDirecao(m: Montagem, r: Ex, w: Ex, graus: Ex): Ponto3 {
  // Na parede, girar em Y leva +Z a (sen, cos); no forro, girar em Z leva -Y a (sen, -cos), que em `v` volta a ser cos.
  return m.p(`L / 2 + (${r}) * sin(${graus})`, w, `${m.alt} / 2 + (${r}) * cos(${graus})`);
}
