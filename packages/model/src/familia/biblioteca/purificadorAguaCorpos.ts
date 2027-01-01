import type { Corpo, FormaCorpo, Perfil, Ponto2, Ponto3 } from '../tiposCorpo.ts';
import { FINO, GRAFITE, MEDIO, PRETO, corpoLivre, frente, gabinete, perfilDeFrente } from './eletroFormas.ts';

/*
 * Forma 3D do purificador de água compacto, com a base em `hInst`. Montagem: base com pés de borracha, gabinete traseiro com um canal
 * atrás para as ligações, painel frontal removível, refil cilíndrico, tampa, cabeça com o painel de comando e a bica, e bandeja de
 * gotejamento encaixada sob a base. Três frentes, pelo parâmetro `modelo`: `toque` (nicho com o refil à vista e comando por toque),
 * `teclas` (cabeça larga com duas teclas e visor do refil) e `registro` (botão giratório, sem refrigeração).
 * Derivados usados: `yC` frente do gabinete, `yS` junta entre painel frontal e gabinete, `lCab`/`aCab` largura e avanço da cabeça,
 * `zNariz`/`zGola` alturas da ponta e da base da cabeça, `incl` inclinação do painel, `compPainel` comprimento dele, `dRefil`, `dBotao`.
 */

type Ex = string;
type Extra = Partial<Corpo>;

const COR = 'acab';
const GRADE = 'corGrade';
const BORRACHA = PRETO;
const ACO = 'comp_aluminio';
const DE_PE: Ponto3 = ['0', '0', '0'];
const AO_LONGO_X: Ponto3 = ['90', '0', '90'];

export const TOQUE = 'modelo == "toque"';
export const TECLAS = 'modelo == "teclas"';
export const REGISTRO = 'modelo == "registro"';
/** Com refrigeração: tem tomada, grade de ventilação e cabo. */
export const GELA = 'modelo != "registro"';

const z = (e: Ex): Ex => `hInst + ${e}`;
const n4 = (v: number): number => Math.round(v * 1e4) / 1e4;

/** Arco de quina em planta: centro (cx, cy), raio `r`, de `a0` a `a1` graus. */
function arco(cx: Ex, cy: Ex, r: Ex, a0: number, a1: number, n = 6): Ponto2[] {
  return Array.from({ length: n + 1 }, (_, k): Ponto2 => {
    const a = ((a0 + ((a1 - a0) * k) / n) * Math.PI) / 180;
    return [`${cx} + ${r} * ${n4(Math.cos(a))}`, `${cy} + ${r} * ${n4(Math.sin(a))}`];
  });
}

/** Sólido de contorno em planta (x, y) de `z0` com altura `h`. */
const planta = (id: string, nome: string, pontos: Ponto2[], z0: Ex, h: Ex, aresta: Ex, material: string, extra: Extra = {}): Corpo =>
  corpoLivre(id, nome, { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos }, comprimento: h, arredondarArestas: aresta }, ['0', '0', z(z0)], material, DE_PE, extra);

/** Contorno externo com quinas largas na frente e menores atrás, recuado de `f`, de `yf` até `yt`. */
const contorno = (f: number, yf: Ex, yt: Ex, tras = 12): Ponto2[] => [
  ...arco(`rF + ${f}`, `${yf} + rF`, 'rF', 180, 270),
  ...arco(`L - rF - ${f}`, `${yf} + rF`, 'rF', 270, 360),
  ...arco(`L - ${tras + f}`, `${yt} - ${tras}`, String(tras), 0, 90, 3),
  ...arco(String(tras + f), `${yt} - ${tras}`, String(tras), 90, 180, 3),
];

/** Painel frontal em planta: quinas redondas, fundo reto em `yS`. */
const frontalLiso: Ponto2[] = [...arco('rF', 'yC + rF', 'rF', 180, 270), ...arco('L - rF', 'yC + rF', 'rF', 270, 360), ['L', 'yS'], ['0', 'yS']];

/** O mesmo painel com o rebaixo de 9 mm entre as quinas e, no meio, o nicho em que entra metade do refil. */
const frontalNicho: Ponto2[] = [
  ...arco('rF', 'yC + rF', 'rF', 180, 262),
  ['rF + 3', 'yC + 5'], ['rF + 7', 'yC + 9'],
  ['L / 2 - dRefil / 2 - 1', 'yC + 9'], ['L / 2 - dRefil / 2 - 1', 'yRefil + 1'], ['L / 2 + dRefil / 2 + 1', 'yRefil + 1'], ['L / 2 + dRefil / 2 + 1', 'yC + 9'],
  ['L - rF - 7', 'yC + 9'], ['L - rF - 3', 'yC + 5'],
  ...arco('L - rF', 'yC + rF', 'rF', 278, 360),
  ['L', 'yS'], ['0', 'yS'],
];

/** Perfil lateral (y, z) corrido ao longo de X, centrado na largura. */
const lateral = (id: string, nome: string, pontos: Ponto2[], largura: Ex, aresta: Ex, material: string, extra: Extra = {}): Corpo =>
  corpoLivre(id, nome, { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos }, comprimento: largura, arredondarArestas: aresta }, [`L / 2 - (${largura}) / 2`, '0', 'hInst'], material, AO_LONGO_X, extra);

/** Peça apoiada no painel inclinado: (u, v) medidos do centro do painel e `t` acima da face dele. */
function noPainel(id: string, nome: string, forma: (esp: Ex) => FormaCorpo, u: Ex, v: Ex, t: number, esp: Ex, material: string, extra: Extra = {}): Corpo {
  return corpoLivre(id, nome, forma(esp), [`L / 2 + ${u}`, `yP + (${v}) * cos(incl) - ${t} * sin(incl)`, `hInst + zP + (${v}) * sin(incl) + ${t} * cos(incl)`], material, ['incl', '0', '0'], extra);
}
const chapinha = (perfil: Perfil, aresta: Ex) => (esp: Ex): FormaCorpo => ({ tipo: 'extrusao', perfil, comprimento: esp, arredondarArestas: aresta });
const ret = (largura: Ex, altura: Ex, raio: Ex): Perfil => ({ tipo: 'retangulo', largura, altura, raioCanto: raio });

/** Escudo do painel: reto em cima (junto da tampa) e de quinas largas embaixo. */
const escudo: Ponto2[] = [
  ...arco('-lCab / 2 + rE', '-compPainel / 2 + rE', 'rE', 180, 270, 7),
  ...arco('lCab / 2 - rE', '-compPainel / 2 + rE', 'rE', 270, 360, 7),
  ['lCab / 2', 'compPainel / 2'], ['-lCab / 2', 'compPainel / 2'],
];

const ESP_PAINEL = 5;

function cabeca(): Corpo[] {
  const dy = 'cos(incl)';
  const dz = 'sin(incl)';
  // Face de baixo do painel: dela saem a frente da cabeça, a gola e o encosto no gabinete.
  const base = (v: Ex): Ponto2 => [`yP + (${v}) * ${dy}`, `zP + (${v}) * ${dz}`];
  return [
    lateral('cabeca', 'Cabeça da bica', [
      base('compPainel / 2 - 1'), base('-compPainel / 2 + rE * 0.45'), ['yP - compPainel * 0.5 * cos(incl) + rE * 0.5', 'zNariz - 11'], ['yC - aCab * 0.25', 'zGola + 3'], ['yC + 3', 'zGola'], ['yC + 3', 'topoP'],
    ], 'lCab - 4', '5', COR),
    noPainel('painel', 'Painel de comando', (esp) => ({ tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: escudo }, comprimento: esp, arredondarArestas: '1.8' }), '0', '0', 0, String(ESP_PAINEL), COR),
    // Toque: três marcas de temperatura e a tecla de servir.
    noPainel('marcaTemp', 'Comando: marca de temperatura', chapinha(ret('lCab * 0.18', '2', '0.9'), '0'), '(i - 2) * lCab * 0.3', 'compPainel * 0.2', ESP_PAINEL - 0.3, '0.6', GRAFITE, { ...FINO, repetir: '3', quando: TOQUE }),
    noPainel('teclaToque', 'Comando: tecla de servir', chapinha(ret('lCab * 0.26', 'compPainel * 0.3', '5'), '0.4'), '0', '-compPainel * 0.14', ESP_PAINEL - 0.4, '1.1', GRADE, { ...MEDIO, quando: TOQUE }),
    noPainel('ledToque', 'Comando: luz da tecla', chapinha(ret('lCab * 0.14', '1.6', '0.7'), '0'), '0', '-compPainel * 0.36', ESP_PAINEL - 0.3, '0.6', GRAFITE, { ...FINO, quando: TOQUE }),
    // Duas teclas dentro de um aro em pílula.
    noPainel('aroTeclas', 'Comando: aro das teclas', chapinha(ret('lCab * 0.64', 'compPainel * 0.36', 'compPainel * 0.15'), '0.8'), '0', '-compPainel * 0.06', ESP_PAINEL - 0.5, '2', GRADE, { ...MEDIO, quando: TECLAS }),
    ...([-1, 1] as const).map((s) => noPainel(s < 0 ? 'teclaNatural' : 'teclaGelada', s < 0 ? 'Tecla de água natural' : 'Tecla de água gelada', chapinha(ret('lCab * 0.29', 'compPainel * 0.3', 'compPainel * 0.11'), '1'), `${s} * lCab * 0.15`, '-compPainel * 0.06', ESP_PAINEL + 0.6, '2.2', COR, { ...MEDIO, quando: TECLAS })),
    // Registro giratório com marca de posição e luz de aviso.
    noPainel('botao', 'Registro giratório', chapinha({ tipo: 'circulo', diametro: 'dBotao', segmentos: '48' }, '1.6'), '0', 'compPainel * 0.02', ESP_PAINEL - 0.5, '13', COR, { quando: REGISTRO }),
    noPainel('marcaBotao', 'Registro: marca', chapinha(ret('1.6', 'dBotao * 0.2', '0.6'), '0'), '0', 'compPainel * 0.02 + dBotao * 0.34', ESP_PAINEL + 12.3, '0.6', GRAFITE, { ...FINO, quando: REGISTRO }),
    noPainel('ledAviso', 'Luz de troca do filtro e da pilha', chapinha({ tipo: 'circulo', diametro: '3', segmentos: '16' }, '0'), 'lCab * 0.3', 'compPainel * 0.12', ESP_PAINEL - 0.3, '0.6', GRAFITE, { ...FINO, quando: REGISTRO }),
    // Bica: tubo curto que sai da cabeça por trás da ponta do painel.
    corpoLivre('bica', 'Bica', {
      tipo: 'revolucao', angulo: '360', segmentos: '32',
      perfil: { tipo: 'poligono', pontos: [['5.5', '0'], ['dBica / 2 - 1', '0'], ['dBica / 2', '1'], ['dBica / 2', '9'], ['dBica / 2 + 1.2', '10'], ['dBica / 2 + 1.2', 'altBica'], ['0', 'altBica'], ['0', '4'], ['5.5', '4']] },
    }, ['L / 2', 'yBica', z('zBica')], GRADE),
  ];
}

function bandeja(): Corpo[] {
  const w = 'L - 4';
  const d = '(yC - 1)';
  const cy = `${d} / 2`;
  const placa = (id: string, nome: string, folga: number, z0: Ex, h: Ex, aresta: Ex, material: string): Corpo =>
    corpoLivre(id, nome, { tipo: 'extrusao', perfil: ret(`${w} - ${2 * folga}`, `${d} - ${2 * folga}`, `rB - ${folga}`), comprimento: h, arredondarArestas: aresta }, ['L / 2', cy, z(z0)], material);
  return [
    placa('coletor', 'Coletor de água residual', 0, '6', '14', '4', COR),
    corpoLivre('bordaColetor', 'Coletor: borda', { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: w, altura: d, espessura: '4', raioCanto: 'rB' }, comprimento: '13', arredondarArestas: '1.6' }, ['L / 2', cy, z('13')], COR),
    corpoLivre('gradeColetor', 'Grade do coletor', {
      tipo: 'grelha', contorno: { tipo: 'retangulo', largura: `${w} - 9`, altura: `${d} - 9`, raio: 'rB - 5' }, espessura: '2.4', margem: '5', padrao: 'furos', passo: 'passoFuro', abertura: 'passoFuro * 0.45', alternado: true,
    }, ['L / 2', cy, z('22')], GRADE),
    corpoLivre('apoioGrade', 'Grade: apoio', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '3', altura: `${d} - 12` }, comprimento: '2.4' }, ['L * (0.2 + 0.2 * (i - 1))', cy, z('19.7')], GRADE, DE_PE, { ...MEDIO, repetir: '4' }),
    corpoLivre('ralo', 'Grade: pega central', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: 'passoFuro * 1.7', segmentos: '28' }, comprimento: '3.4', arredondarArestas: '0.8' }, ['L / 2', cy, z('22')], GRADE, DE_PE, MEDIO),
    // Lingueta que entra sob a base e segura a bandeja, na mesa ou na parede.
    gabinete('lingueta', 'Encaixe da bandeja na base', 'L * 0.2', 'yC * 0.35', z('1.5'), 'L * 0.6', 'yC * 0.65 + 30', '4.7', '4', '0.8', COR),
  ];
}

/** Traseira: canal com grade de ventilação, entrada de água, dreno e saída do cabo; ganchos quando vai na parede. */
function traseira(): Corpo[] {
  const fundo = 'P - canal';
  const conexao = (id: string, nome: string, d: Ex, x: Ex, zc: Ex, comp: Ex, material: string): Corpo =>
    corpoLivre(id, nome, { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: [0, 60, 120, 180, 240, 300].map((a): Ponto2 => [`${d} / 2 * ${n4(Math.cos((a * Math.PI) / 180))}`, `${d} / 2 * ${n4(Math.sin((a * Math.PI) / 180))}`]) }, comprimento: comp, arredondarArestas: '0.8' }, [x, `${fundo} - 0.5`, z(zc)], material, ['-90', '0', '0'], MEDIO);
  return [
    perfilDeFrente('ventilacao', 'Grade de ventilação: lâmina', ret('L * 0.4', '3', '1.4'), 'L / 2', z('A * 0.36 + (i - 1) * A * 0.026'), `${fundo} + 1`, '1.6', '0', GRAFITE, { ...MEDIO, repetir: '14', quando: GELA }),
    conexao('porcaAgua', 'Entrada de água: porca', '17', 'xAgua', '34', 'canal * 0.45', GRADE),
    corpoLivre('mangueira', 'Mangueira de entrada de 1/4"', {
      tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '6.35', segmentos: '20' }, comprimento: 'canal + 0.5',
    }, ['xAgua', `${fundo} - 0.5`, z('34')], 'comp_offwhite', ['-90', '0', '0'], MEDIO),
    conexao('dreno', 'Dreno com tampa', '20', 'L * 0.38', '34', 'canal * 0.6', GRAFITE),
    corpoLivre('cabo', 'Cabo de energia', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '6.5', segmentos: '20' }, comprimento: 'canal + 0.5' }, ['L / 2', `${fundo} - 0.5`, z('64')], GRAFITE, ['-90', '0', '0'], { ...MEDIO, quando: GELA }),
    ...(['E', 'D'] as const).flatMap((s) => {
      const x = s === 'E' ? 'L * 0.36' : 'L * 0.64';
      const q = { quando: 'montagem == "parede"' };
      return [
        gabinete(`gancho${s}`, 'Gancho de parede', `${x} - 8`, `${fundo} - 0.5`, z('A * 0.8'), '16', 'canal * 0.6', '5', '1', '0.6', COR, q),
        corpoLivre(`parafuso${s}`, 'Parafuso de parede', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '5', segmentos: '16' }, comprimento: 'canal * 0.6' }, [x, 'P', z('A * 0.8 + 7.5')], ACO, ['90', '0', '0'], q),
        corpoLivre(`cabeca${s}`, 'Parafuso de parede: cabeça', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '9', segmentos: '20' }, comprimento: '2.5', arredondarArestas: '0.8' }, [x, 'P - canal * 0.58', z('A * 0.8 + 9.5')], ACO, ['90', '0', '0'], q),
      ];
    }),
  ];
}

export function corposPurificador(): Corpo[] {
  const zLido = 'A - 21';
  const corpo: Ponto2[] = [
    ['0.4', 'yS + 0.5'], ['L - 0.4', 'yS + 0.5'], ...arco('L - 12.4', 'P - 12', '12', 0, 90, 4),
    ['L * 0.78', 'P'], ['L * 0.76', 'P - canal'], ['L * 0.24', 'P - canal'], ['L * 0.22', 'P'], ...arco('12.4', 'P - 12', '12', 90, 180, 4),
  ];
  return [
    corpoLivre('pe', 'Pé de borracha', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '15', segmentos: '24' }, comprimento: '6.5', arredondarArestas: '1' }, ['(i == 1 || i == 3) ? L * 0.1 + 8 : L * 0.9 - 8', 'i <= 2 ? yC + 24 : P - 20', 'hInst'], BORRACHA, DE_PE, { ...MEDIO, repetir: '4' }),
    planta('base', 'Base', contorno(0, 'yC', 'P - canal * 0.2'), '6.3', '13', '4', COR),
    planta('gabinete', 'Gabinete', corpo, '19.5', 'A - 41', '0', COR),
    // Painel frontal removível: liso, ou em três alturas quando tem o nicho do refil.
    planta('frontal', 'Painel frontal removível', frontalLiso, '19.5', 'A - 41', '0', COR, { quando: `!(${TOQUE})` }),
    planta('frontalBaixo', 'Painel frontal: parte de baixo', frontalLiso, '19.5', 'zNicho - 19.5', '0', COR, { quando: TOQUE }),
    planta('frontalNicho', 'Painel frontal: nicho do refil', frontalNicho, 'zNicho - 0.2', 'zGola - zNicho + 0.4', '0', COR, { quando: TOQUE }),
    planta('frontalAlto', 'Painel frontal: faixa de cima', frontalLiso, 'zGola', 'A - 21.5 - zGola', '0', COR, { quando: TOQUE }),
    corpoLivre('refil', 'Refil do filtro', {
      tipo: 'revolucao', angulo: '360', segmentos: '48',
      perfil: { tipo: 'poligono', pontos: [['0', '0'], ['dRefil * 0.3', '0'], ['dRefil * 0.4', '2'], ['dRefil * 0.47', '7'], ['dRefil * 0.5', '15'], ['dRefil * 0.5', 'zGola - zNicho - 14'], ['dRefil * 0.47', 'zGola - zNicho - 7'], ['dRefil * 0.4', 'zGola - zNicho - 1'], ['0', 'zGola - zNicho - 1']] },
    }, ['L / 2', 'yRefil', z('zNicho + 0.5')], ACO, DE_PE, { quando: TOQUE }),
    // Visor do refil dos outros modelos: aro e lente em pílula.
    ...([['Aro', 'Visor do refil: aro', '0', '2.2', GRADE], ['Lente', 'Visor do refil: lente', '3', '3', 'corVisor']] as const).map(([s, nome, f, esp, mat]) =>
      frente(`visor${s}`, nome, `L / 2 - L * 0.12 + ${f}`, z(`A * 0.37 + ${f}`), `L * 0.24 - 2 * ${f}`, `A * 0.35 - 2 * ${f}`, 'yC + 0.5', esp, `L * 0.07 - ${f}`, '1', mat, { quando: `!(${TOQUE})` })),
    planta('tampa', 'Tampa do refil e reservatório', contorno(0, 'yC', 'P'), zLido, '21', '2', COR),
    ...cabeca(),
    ...bandeja(),
    ...traseira(),
  ];
}
