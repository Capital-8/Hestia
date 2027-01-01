import type { Aninhado } from '../tipos.ts';
import type { Corpo, FormaCorpo, Perfil, Ponto2, Ponto3 } from '../tiposCorpo.ts';
import { corposDoAninhado } from './corposAninhados.ts';
import { CINZA, FINO, MEDIO, PRETO, corpoLivre, frente, gabinete, moldura } from './eletroFormas.ts';
import { FAMILIA_CAIXA_MEDICAO, FAMILIA_DISJUNTOR_ENTRADA, FAMILIA_HASTE_ATER } from './medicao031.ts';
import { FAMILIA_MEDIDOR } from './pecasEletricas.ts';

/*
 * Corpos do padrão de entrada de energia. Duas montagens: `poste` (poste duplo T alargado embaixo, com a caixa de medição embutida
 * na face da rua e os eletrodutos por dentro do concreto) e `mureta` (poste duplo T comum, eletroduto por fora preso com fita de inox
 * e caixa embutida na mureta). A caixa, o medidor, o disjuntor e a haste são os corpos das famílias avulsas.
 * Rua em -Y; a face da rua do poste alargado e da mureta é y = 0. Medidas sem desenho cotado levam CONFERIR.
 */

type Ex = string;

const GALV = 'comp_aco_galv';
const INOX = 'comp_inox_escovado';
const CONCRETO = 'comp_concreto';
const VIDRO = 'comp_vidro_incolor';
const EM_X: Ponto3 = ['90', '0', '90'];
const DE_FRENTE: Ponto3 = ['90', '0', '0'];

export const MURETA = 'montagem == "mureta"';
export const POSTE = 'montagem == "poste"';
export const AEREA = 'saida == "aerea"';
const MAIS_ALTO_KIT = '(hTopo + 360)';

/** Largura (de frente) e profundidade do poste comum na altura z: 120 × 100 mm no topo, 16 e 11,4 mm a mais por metro. */
export const largPosteEm = (z: Ex): Ex => `(120 + 0.016 * (A - (${z})))`;
export const profPosteEm = (z: Ex): Ex => `(100 + 0.01143 * (A - (${z})))`;
/** Poste alargado: reto até acima da caixa e afinando até 120 × 110 mm no topo. CONFERIR: tirado da escala do desenho. */
const largKit = (z: Ex): Ex => `(larg - (larg - 120) * max(0, (${z}) - ${MAIS_ALTO_KIT}) / (A - ${MAIS_ALTO_KIT}))`;
const profKitBaixo = (z: Ex): Ex => `(prof - (prof - Pc - 5) * (${z}) / ${MAIS_ALTO_KIT})`;
const profKitAlto = (z: Ex): Ex => `(Pc + 5 - (Pc - 105) * ((${z}) - ${MAIS_ALTO_KIT}) / (A - ${MAIS_ALTO_KIT}))`;

/** Faces da rua e do lote do poste na altura z (só perto do topo). */
export const faceRua = (z: Ex): Ex => `(${MURETA} ? yP - ${profPosteEm(z)} / 2 : 0)`;
export const faceLote = (z: Ex): Ex => `(${MURETA} ? yP + ${profPosteEm(z)} / 2 : ${profKitAlto(z)})`;

/** Recorte da caixa embutida, aberto para a rua: meio milímetro de folga em volta dela. */
const NICHO: Ponto2[] = [['0 - 130.5', '0'], ['0 - 130.5', 'Pc - 14.5'], ['130.5', 'Pc - 14.5'], ['130.5', '0']];

/** Seção do poste com as quinas chanfradas, de y = `y0` para trás. `gaveta` é o fundo dos recessos laterais do duplo T (0 = maciço). */
function secao(w: Ex, d: Ex, y0: Ex, gaveta: Ex, nicho = false): Perfil {
  const q = 10;
  const u = (f: Ex): Ex => `${w} / 2 - ${f}`;
  const v = (f: Ex): Ex => `${y0} + ${f}`;
  const direita: Ponto2[] = [
    [u(String(q)), y0], [u('0'), v(String(q))],
    ...(gaveta === '0' ? [] : [[u('0'), v(`${d} * 0.24`)], [u(gaveta), v(`${d} * 0.3`)], [u(gaveta), v(`${d} * 0.7`)], [u('0'), v(`${d} * 0.76`)]] as Ponto2[]),
    [u('0'), v(`${d} - ${q}`)], [u(String(q)), v(d)],
  ];
  return { tipo: 'poligono', pontos: [...direita, ...[...direita].reverse().map(([a, b]): Ponto2 => [`0 - (${a})`, b]), ...(nicho ? NICHO : [])] };
}

function trechoPoste(id: string, nome: string, z0: Ex, z1: Ex, w: (z: Ex) => Ex, d: (z: Ex) => Ex, y0: (z: Ex) => Ex, gaveta: Ex, quando: Ex, nicho = false): Corpo {
  // `secoes` e não `transicao`: ela guarda os cantos vivos do chanfro, das gavetas e do recorte da caixa.
  const forma: FormaCorpo = {
    tipo: 'secoes', suave: false,
    secoes: [{ perfil: secao(w(z0), d(z0), y0(z0), gaveta, nicho), posicao: '0' }, { perfil: secao(w(z1), d(z1), y0(z1), gaveta, nicho), posicao: `${z1} - (${z0})` }],
  };
  return corpoLivre(id, nome, forma, ['cxP', '0', z0], CONCRETO, undefined, { quando });
}

const PE = '(enterrado ? 0 - engaste : 0)';
const zero = (): Ex => '0';
const yComum = (z: Ex): Ex => `(yP - ${profPosteEm(z)} / 2)`;
/** Altura em que o recorte da caixa começa e termina. */
const Z_NICHO = ['(hTopo - Ac - 0.5)', '(hTopo + 0.5)'] as const;
/** Espaço entre as travessas que fecham as gavetas do poste comum. */
const PASSO_TRAVESSA = '((A - 700) / 5)';
const Z_TRAVESSA = `(i * ${PASSO_TRAVESSA} - 60)`;

const postes = (): Corpo[] => [
  trechoPoste('kitPe', 'Poste: pé com gavetas', PE, '650', largKit, profKitBaixo, zero, '95', POSTE),
  trechoPoste('kitSobCaixa', 'Poste: trecho sob a caixa', '650', Z_NICHO[0], largKit, profKitBaixo, zero, '0', POSTE),
  trechoPoste('kitCaixa', 'Poste: trecho com o recorte da caixa', Z_NICHO[0], Z_NICHO[1], largKit, profKitBaixo, zero, '0', POSTE, true),
  trechoPoste('kitSobreCaixa', 'Poste: trecho sobre a caixa', Z_NICHO[1], 'hTopo + 300', largKit, profKitBaixo, zero, '0', POSTE),
  trechoPoste('kitGaveta', 'Poste: gaveta acima da caixa', 'hTopo + 300', MAIS_ALTO_KIT, largKit, profKitBaixo, zero, '95', POSTE),
  trechoPoste('kitAlto', 'Poste: trecho que afina', MAIS_ALTO_KIT, 'A', largKit, profKitAlto, zero, '0', POSTE),
  trechoPoste('poste', 'Poste duplo T', PE, 'A - 700', largPosteEm, profPosteEm, yComum, '32', MURETA),
  trechoPoste('posteTopo', 'Poste duplo T: topo maciço', 'A - 700', 'A', largPosteEm, profPosteEm, yComum, '0', MURETA),
  gabinete('travessa', 'Poste duplo T: travessa entre gavetas', `cxP - ${largPosteEm(Z_TRAVESSA)} / 2 + 3`, 'yP - 32', Z_TRAVESSA, `${largPosteEm(Z_TRAVESSA)} - 6`, '64', '120', '0', '0', CONCRETO, { quando: MURETA, repetir: '4' }),
];

const mureta = (): Corpo[] => [
  gabinete('mureta', 'Mureta: alvenaria sob a caixa', 'xM', '0', '0', 'larg', 'prof', Z_NICHO[0], '0', '0', 'acabMureta', { quando: MURETA }),
  corpoLivre('muretaCaixa', 'Mureta: alvenaria em volta da caixa', {
    tipo: 'extrusao', comprimento: `${Z_NICHO[1]} - ${Z_NICHO[0]}`,
    perfil: { tipo: 'poligono', pontos: [['larg / 2', '0'], ['larg / 2', 'prof'], ['0 - larg / 2', 'prof'], ['0 - larg / 2', '0'], ...NICHO] },
  }, ['xM + larg / 2', '0', Z_NICHO[0]], 'acabMureta', undefined, { quando: MURETA }),
  gabinete('muretaTopo', 'Mureta: alvenaria sobre a caixa', 'xM', '0', Z_NICHO[1], 'larg', 'prof', `hM - ${Z_NICHO[1]}`, '0', '0', 'acabMureta', { quando: MURETA }),
  gabinete('baldrame', 'Base da mureta', 'xM', '30', '0 - 500', 'larg', 'prof - 60', '499', '0', '0', CONCRETO, { quando: `${MURETA} && enterrado` }),
];

/* ───────── Caixa de medição: corpo, fundo, moldura e barramento da família avulsa, com tampa de visores ───────── */

const aninhado = (id: string, nome: string, familiaId: string, valores: Record<string, Ex>, origem: Ponto3, extra: Partial<Aninhado> = {}): Aninhado =>
  ({ id, nome, familiaId, valores, origem, ...extra });

const YF = '(0 - 15)';
const Z0 = '(hTopo - Ac)';
const ZV = '(hTopo - 118)';
const X_DPS = '(xCx + 60)';
const X_DJ = '(xCx + 200)';
/** Centro dos dois visores de baixo. */
const Z_BAIXO = `(${Z0} + 102)`;
const Y_DJ = `${YF} + 88`;

/** Tampa em três chapas no mesmo plano, com a abertura do visor e as duas de baixo 2 mm maiores que o vão das molduras, que escondem o corte. */
const tampa = (): Corpo[] => {
  const chapa = (id: string, nome: string, pontos: Ponto2[]): Corpo =>
    corpoLivre(id, `Caixa de medição: tampa, ${nome}`, { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos }, comprimento: '2.8' }, ['xCx + 130', `${YF} + 3.6`, Z0], GALV, DE_FRENTE, { papel: 'tampa' });
  const [E, D] = ['0 - 126.5', '126.5'];
  const meio = 'Ac - 179';
  return [
    chapa('tampaCima', 'chapa do visor', [[E, meio], ['0 - 51', meio], ['0 - 51', 'Ac - 57'], ['51', 'Ac - 57'], ['51', meio], [D, meio], [D, 'Ac - 3.5'], [E, 'Ac - 3.5']]),
    chapa('tampaMeio', 'chapa dos acessos', [[E, '36'], ['0 - 101', '36'], ['0 - 101', '168'], ['0 - 39', '168'], ['0 - 39', '36'], ['39', '36'], ['39', '168'], ['101', '168'], ['101', '36'], [D, '36'], [D, meio], [E, meio]]),
    chapa('tampaBaixo', 'chapa de baixo', [[E, '3.5'], [D, '3.5'], [D, '36'], [E, '36']]),
  ];
};

const caixa = (): Corpo[] => {
  const janela = (id: string, nome: string, xc: Ex, zc: Ex, w: number, h: number): Corpo[] => [
    moldura(`${id}Aro`, `Caixa de medição: moldura do ${nome}`, `${xc} - ${w / 2 + 6}`, `${zc} - ${h / 2 + 6}`, String(w + 12), String(h + 12), '6', `${YF} + 6`, '9', '5', '1', CINZA, MEDIO),
    frente(`${id}Vidro`, `Caixa de medição: ${nome}`, `${xc} - ${w / 2 + 2}`, `${zc} - ${h / 2 + 2}`, String(w + 4), String(h + 4), `${YF} + 8.5`, '4', '2', '0', VIDRO, { papel: 'visor' }),
  ];
  return [
    ...corposDoAninhado(
      aninhado('cx', 'Caixa de medição', 'fam_caixa_medicao', { L: '260', A: 'Ac', P: 'Pc', hInst: 'hTopo - Ac - 2', e: '3', dEntrada: 'dE', fases: 'fases', montagem: '"embutir"' }, ['xCx', YF, '0']),
      FAMILIA_CAIXA_MEDICAO, (c) => ['caixaParede', 'fundo', 'moldura', 'barramento'].includes(c.id),
    ),
    ...tampa(),
    ...janela('visor', 'visor do medidor', 'xCx + 130', ZV, 100, 120),
    ...janela('dps', 'visor do DPS', X_DPS, Z_BAIXO, 60, 130),
    ...janela('dj', 'acesso ao disjuntor', X_DJ, Z_BAIXO, 60, 130),
    corpoLivre('lacre', 'Caixa de medição: parafuso de lacre', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '12', segmentos: '16' }, comprimento: '5', arredondarArestas: '1.5' }, ['xCx + 130', `${YF} + 1`, `(i == 1 ? hTopo - 14 : ${Z0} + 14)`], INOX, DE_FRENTE, { ...FINO, repetir: '2' }),
    // Medidas de medidor e disjuntor dentro dos máximos do documento. CONFERIR com o aparelho instalado.
    ...corposDoAninhado(
      aninhado('med', 'Medidor', 'fam_medidor', { L: 'fases == 1 ? 130 : 170', A: 'fases == 1 ? 175 : 210', P: 'fases == 1 ? 70 : 90', hInst: `${ZV} - 0.68 * (fases == 1 ? 175 : 210)` }, ['xCx + (fases == 1 ? 65 : 45)', 'Pc - 34', '0']),
      FAMILIA_MEDIDOR, (c) => c.id !== 'bornes',
    ),
    ...corposDoAninhado(
      aninhado('disj', 'Disjuntor geral', 'fam_disjuntor_entrada', { L: '18 * fases', A: '83', P: '70', hInst: `${Z_BAIXO} - 41`, polos: 'fases' }, [`${X_DJ} - 9 * fases`, Y_DJ, '0']),
      FAMILIA_DISJUNTOR_ENTRADA,
    ),
    frente('dpsCorpo', 'DPS', `${X_DPS} + 18 * (i - 1 - fases / 2) + 0.4`, `${Z_BAIXO} - 41`, '17.2', '83', Y_DJ, '66', '2', '0', 'comp_branco_eletrico', { ...MEDIO, repetir: 'fases' }),
    frente('dpsSinal', 'DPS: janela de estado', `${X_DPS} + 18 * (i - 0.5 - fases / 2) - 4`, `${Z_BAIXO} - 4`, '8', '8', `${Y_DJ} - 65`, '2', '1', '0', 'comp_placa_verde', { ...FINO, repetir: 'fases' }),
    gabinete('trilho', 'Trilho do disjuntor e do DPS', 'xCx + 22', `${Y_DJ} + 0.4`, `${Z_BAIXO} - 17`, '216', '6', '35', '0', '0', GALV, FINO),
  ];
};

/* ───────── Ramal: armação com roldana, cabo multiplexado, conectores e pontas que entram no eletroduto ───────── */

/** Distância do pino da roldana à face do poste. CONFERIR: abas da armação secundária. */
const PINO = 72;
const sextavado = (d: number, h: number): FormaCorpo => ({
  tipo: 'extrusao', comprimento: String(h),
  perfil: { tipo: 'poligono', pontos: ([[0.5, 0], [0.25, 0.433], [-0.25, 0.433], [-0.5, 0], [-0.25, -0.433], [0.25, -0.433]] as const).map(([u, v]): Ponto2 => [String(d * u), String(d * v)]) },
});

interface Lado { id: string; nome: string; face: (z: Ex) => Ex; costas: (z: Ex) => Ex; s: 1 | -1; z: Ex; quando?: Ex; pontaVisivel: Ex }

/** `dist` mm para fora da face do poste, no lado da rua ou do lote. */
const fora = (l: Lado, dist: Ex): Ex => `${l.face(l.z)} ${l.s === 1 ? '+' : '-'} (${dist})`;

function armacao(l: Lado): Corpo[] {
  const q = l.quando === undefined ? {} : { quando: l.quando };
  const v = (y: number, z: number): Ponto2 => [String(l.s * y), String(z)];
  const contorno = [v(0, -62.5), v(95, -62.5), v(95, -57.5), v(5, -57.5), v(5, 57.5), v(95, 57.5), v(95, 62.5), v(0, 62.5)];
  const outro = `${l.costas(l.z)} ${l.s === 1 ? '-' : '+'}`;
  return [
    corpoLivre(`${l.id}Arm`, `${l.nome}: armação secundária de 1 estribo`, { tipo: 'extrusao', comprimento: '38', perfil: { tipo: 'poligono', pontos: l.s === 1 ? contorno : [...contorno].reverse() } }, ['cxP - 19', l.face(l.z), l.z], GALV, EM_X, q),
    corpoLivre(`${l.id}Pino`, `${l.nome}: pino da roldana`, { tipo: 'revolucao', angulo: '360', segmentos: '16', perfil: { tipo: 'poligono', pontos: [['0', '-78'], ['8', '-78'], ['8', '63'], ['13', '63'], ['13', '71'], ['0', '71']] } }, ['cxP', fora(l, String(PINO)), l.z], GALV, undefined, { ...MEDIO, ...q }),
    corpoLivre(`${l.id}Roldana`, `${l.nome}: isolador roldana`, {
      tipo: 'revolucao', angulo: '360', segmentos: '28',
      perfil: { tipo: 'poligono', pontos: [['0', '-38'], ['24', '-38'], ['36', '-31'], ['37', '-19'], ['25', '-9'], ['22', '0'], ['25', '9'], ['37', '19'], ['36', '31'], ['24', '38'], ['0', '38']] },
    }, ['cxP', fora(l, String(PINO)), l.z], 'comp_branco', undefined, q),
    corpoLivre(`${l.id}Parafuso`, `${l.nome}: parafuso passante`, { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '16', segmentos: '12' }, comprimento: `abs(${l.costas(l.z)} - ${l.face(l.z)}) + 44` }, ['cxP', l.s === -1 ? `${l.costas(l.z)} + 32` : `${l.face(l.z)} + 12`, l.z], GALV, DE_FRENTE, { ...MEDIO, ...q }),
    gabinete(`${l.id}Arruela`, `${l.nome}: arruela quadrada`, 'cxP - 25', l.s === -1 ? l.costas(l.z) : `${l.costas(l.z)} - 4`, `${l.z} - 25`, '50', '4', '50', '0', '0', GALV, { ...MEDIO, ...q }),
    corpoLivre(`${l.id}Porca`, `${l.nome}: porca`, sextavado(27, 13), ['cxP', `${outro} ${l.s === -1 ? 17 : 4}`, l.z], GALV, DE_FRENTE, { ...MEDIO, ...q }),
  ];
}

const CONDUTORES = [
  { id: 'N', nome: 'neutro', cor: 'comp_pvc_azul' },
  { id: 'F1', nome: 'fase 1', cor: PRETO },
  { id: 'F2', nome: 'fase 2', cor: 'comp_cinza_neutro' },
  { id: 'F3', nome: 'fase 3', cor: 'comp_vermelho_incendio' },
] as const;

/** Comprimento da ponta do ramal desenhada a partir da face do poste. */
export const PONTA = 620;
/** Altura do cabo a `dist` da face: desce 4 cm por metro no sentido de quem chega. */
const zCabo = (l: Lado, dist: Ex): Ex => `${l.z} - 0.04 * max(0, ${dist} - ${PINO})`;

function cabos(l: Lado, boca: Ponto3): Corpo[] {
  const q = eE(l.pontaVisivel, l.quando);
  const ponto = (dx: Ex, dist: Ex, dz = '0'): Ponto3 => [`cxP + ${dx}`, fora(l, dist), `${zCabo(l, dist)} + ${dz}`];
  const volta = 12;
  // As fases do cabo multiplexado giram em volta do neutro nu de sustentação.
  const fase = (k: number): Ponto3[] => Array.from({ length: volta + 1 }, (_, j) => {
    const a = k * 120 + j * 60;
    return ponto(`(7 * cos(${a}))`, String(190 + ((PONTA - 190) * j) / volta), `(7 * sin(${a}))`);
  });
  return [
    corpoLivre(`${l.id}Alca`, `${l.nome}: alça do neutro na roldana`, {
      tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '6', segmentos: '8' },
      caminho: { pontos: [ponto('0', '190'), ponto('25', '95'), ponto('25', '46'), ponto('(0 - 25)', '46'), ponto('(0 - 25)', '95'), ponto('0', '190')], raios: ['40', '24.5', '24.5', '40'], segmentosPorCurva: '6' },
    }, ['0', '0', '0'], 'comp_aluminio', undefined, { ...MEDIO, quando: q }),
    corpoLivre(`${l.id}Neutro`, `${l.nome}: neutro de sustentação`, { tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '6.5', segmentos: '10' }, caminho: { pontos: [ponto('0', '180'), ponto('0', String(PONTA))] } }, ['0', '0', '0'], 'comp_aluminio', undefined, { quando: q }),
    ...[1, 2, 3].map((k) => corpoLivre(`${l.id}Fase${k}`, `${l.nome}: fase ${k} do cabo multiplexado`, { tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '8', segmentos: '8' }, caminho: { pontos: fase(k), suave: true, segmentosPorCurva: '2' } }, ['0', '0', '0'], PRETO, undefined, { quando: `${q} && fases >= ${k}` })),
    gabinete(`${l.id}Conector`, `${l.nome}: conector perfurante`, 'cxP - 14', `${fora(l, '150 + 90 * i')} - 11`, `${l.z} - 0.04 * (78 + 90 * i) - 32`, '28', '22', '46', '5', '3', PRETO, { ...MEDIO, quando: q, repetir: 'fases + 1' }),
    ...CONDUTORES.map(({ id, nome, cor }, k) => {
      const dist = String(240 + 90 * k);
      const x = `${boca[0]} + ${[0, 9, -9, 0][k]}`;
      const y = `${boca[1]} + ${[9, -4, -4, -12][k]}`;
      const entre = (t: number, zp: Ex): Ponto3 => [`cxP + ${t} * (${x} - cxP)`, `${fora(l, dist)} + ${t} * (${y} - (${fora(l, dist)}))`, zp];
      return corpoLivre(`${l.id}Ponta${id}`, `${l.nome}: condutor do eletroduto, ${nome}`, {
        tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '7', segmentos: '8' },
        caminho: {
          suave: true, segmentosPorCurva: '5',
          pontos: [
            ponto('0', dist, '(0 - 25)'), ponto('0', `${dist} + 8`, '(0 - 110)'),
            entre(0.35, `${boca[2]} + ${30 - 25 * k}`), entre(0.68, `${boca[2]} - ${130 + 18 * k}`), entre(0.94, `${boca[2]} - ${115 + 14 * k}`),
            [x, y, `${boca[2]} - 35`], [x, y, `${boca[2]} + 30`],
          ],
        },
      }, ['0', '0', '0'], cor, undefined, { quando: k === 0 ? q : `${q} && fases >= ${k}` });
    }),
  ];
}

function eE(...qs: Array<Ex | undefined>): Ex {
  return qs.filter((x) => x !== undefined).join(' && ');
}

const RUA: Lado = { id: 'ramal', nome: 'Ramal de ligação', face: faceRua, costas: faceLote, s: -1, z: 'z1', pontaVisivel: 'ramal' };
const LOTE: Lado = { id: 'carga', nome: 'Ramal de carga', face: faceLote, costas: faceRua, s: 1, z: 'z2', quando: AEREA, pontaVisivel: 'ramal' };

/* ───────── Eletrodutos ───────── */

const anel = (d: Ex): Perfil => ({ tipo: 'anel', diametroExterno: d, diametroInterno: `${d} - 6`, segmentos: '20' });
const tubo = (id: string, nome: string, d: Ex, pontos: Ponto3[], raios: Ex[], quando: Ex): Corpo =>
  corpoLivre(id, nome, { tipo: 'varredura', perfil: anel(d), caminho: { pontos, ...(raios.length > 0 ? { raios } : {}), segmentosPorCurva: '8' } }, ['0', '0', '0'], CINZA, undefined, { papel: 'tubo', quando });
const luva = (id: string, nome: string, d: Ex, x: Ex, y: Ex, z: Ex, h: number, quando: Ex): Corpo =>
  corpoLivre(id, nome, { tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: `${d} + 8`, diametroInterno: `${d} - 7`, segmentos: '20' }, comprimento: String(h), arredondarArestas: '1' }, [x, y, z], CINZA, undefined, { ...MEDIO, papel: 'conexao', quando });

/** Poste alargado: curva de 90° que sai do concreto e vira para baixo (raios de catálogo de curva roscável). */
function curvaDoPoste(id: string, nome: string, d: Ex, r: Ex, s: 1 | -1, face: Ex, z: Ex, quando: Ex): Corpo[] {
  const y = `${face} ${s === 1 ? '+' : '-'} (${r} + 30)`;
  return [
    tubo(id, nome, d, [['cxP', `${face} ${s === 1 ? '-' : '+'} 30`, z], ['cxP', y, z], ['cxP', y, `${z} - ${r} - 35`]], [r], quando),
    luva(`${id}Bucha`, `${nome}: bucha`, d, 'cxP', y, `${z} - ${r} - 40`, 16, quando),
  ];
}

const R90 = '(dE > 50 ? 86 : 74)';
export const BOCA = {
  ramal: [`(${MURETA} ? xT + 2 * R180 : cxP)`, `(${MURETA} ? yE : 0 - ${R90} - 30)`, `(${MURETA} ? zT : z1 - 340 - ${R90})`] as Ponto3,
  carga: [`(${MURETA} ? xTS + 2 * R180 : cxP)`, `(${MURETA} ? yS : ${faceLote('z2 - 300')} + ${R90} + 30)`, `(${MURETA} ? zTS : z2 - 340 - ${R90})`] as Ponto3,
};

/** Mureta: eletroduto encostado no poste, desvio até a mureta e curva de 180° no topo, numa peça só. */
function eletrodutoDaMureta(id: string, nome: string, xT: Ex, y: Ex, zT: Ex, quando: Ex): Corpo[] {
  const x = (z: Ex): Ex => `cxP + ${largPosteEm(z)} / 2 + dE / 2 + 1`;
  return [
    tubo(id, nome, 'dE', [[xT, y, zT], [x('hM + 520'), y, 'hM + 520'], ['xM + 90', y, 'hM + 250'], ['xM + 90', y, 'hM - 60']], ['140', '140'], quando),
    tubo(`${id}Curva`, `${nome}: curva de 180°`, 'dE', [[xT, y, zT], [xT, y, `${zT} + R180`], [`${xT} + 2 * R180`, y, `${zT} + R180`], [`${xT} + 2 * R180`, y, zT]], ['R180 - 0.01', 'R180 - 0.01'], quando),
    luva(`${id}Arremate`, `${nome}: arremate na mureta`, 'dE + 6', 'xM + 90', y, 'hM - 4', 10, quando),
    luva(`${id}Luva`, `${nome}: luva`, 'dE', xT, y, `${zT} - 30`, 60, quando),
    luva(`${id}Bucha`, `${nome}: bucha`, 'dE', `${xT} + 2 * R180`, y, `${zT} - 6`, 16, quando),
  ];
}

/** Fita de inox de 19 mm em volta do poste e do eletroduto, em 5 pontos. */
function fitas(): Corpo[] {
  const z = '(hM + 600 + (i - 1) * (zTS - hM - 720) / 4)';
  const w = `${largPosteEm(z)} / 2 + 0.6`;
  const d = `${profPosteEm(z)} / 2 + 0.6`;
  const x1 = `cxP + ${w} + dE + 1`;
  const meia = `(${AEREA} ? 27 : 0) + dE * 0.3`;
  const pontos: Ponto3[] = [
    [`cxP - (${w})`, `yP - (${d})`, '0'], [`cxP + ${w}`, `yP - (${d})`, '0'], [x1, `yP - (${meia})`, '0'],
    [x1, `yP + ${meia}`, '0'], [`cxP + ${w}`, `yP + ${d}`, '0'], [`cxP - (${w})`, `yP + ${d}`, '0'],
  ];
  return [
    corpoLivre('fita', 'Fita de aço inoxidável', { tipo: 'varredura', perfil: { tipo: 'retangulo', largura: '1', altura: '19' }, caminho: { pontos, fechado: true } }, ['0', '0', z], INOX, undefined, { quando: MURETA, repetir: '5' }),
    gabinete('fitaSelo', 'Selo da fita', `cxP - 14`, `yP - (${d}) - 3`, `${z} - 12`, '28', '3', '24', '1', '0', INOX, { ...FINO, quando: MURETA, repetir: '5' }),
  ];
}

/* ───────── Aterramento e saída enterrada ───────── */

const aterramento = (): Corpo[] => {
  const q = { quando: 'enterrado' };
  return [
    corpoLivre('insTampa', 'Caixa de inspeção do aterramento: tampa', {
      tipo: 'revolucao', angulo: '360', segmentos: '40',
      perfil: { tipo: 'poligono', pontos: [['0', '0'], ['136', '0'], ['136', '6'], ['128', '9'], ['112', '9'], ['108', '6'], ['60', '6'], ['56', '9'], ['0', '9']] },
    }, ['xI', 'yI', '0'], PRETO),
    corpoLivre('insAro', 'Caixa de inspeção do aterramento: aro', { tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: '312', diametroInterno: '276', segmentos: '40' }, comprimento: '10', arredondarArestas: '2' }, ['xI', 'yI', '0'], CINZA),
    corpoLivre('insCorpo', 'Caixa de inspeção do aterramento: corpo', { tipo: 'revolucao', angulo: '360', segmentos: '40', perfil: { tipo: 'poligono', pontos: [['117', '-400'], ['120', '-400'], ['150', '-0.5'], ['147', '-0.5']] } }, ['xI', 'yI', '0'], CINZA, undefined, q),
    corpoLivre('insBrita', 'Caixa de inspeção do aterramento: brita', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '240', segmentos: '32' }, comprimento: '150' }, ['xI', 'yI', '0 - 550.5'], 'comp_brita', undefined, q),
    ...corposDoAninhado(aninhado('haste', 'Haste de aterramento', 'fam_haste_aterramento', { L: '16', P: '16', A: '2400' }, ['xI - 8', 'yI - 8', '0 - 2680'], q), FAMILIA_HASTE_ATER),
    corpoLivre('caboTerra', 'Condutor de aterramento', { tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '6', segmentos: '8' }, caminho: { pontos: [['xSd - 40', 'prof - 40', '0 - 200'], ['xSd - 40', 'yI - 190', '0 - 200'], ['xI', 'yI - 60', '0 - 240'], ['xI', 'yI - 14', '0 - 318']], raios: ['60', '30'], segmentosPorCurva: '5' } }, ['0', '0', '0'], 'comp_placa_verde', undefined, q),
    tubo('saidaEnt', 'Eletroduto de saída enterrado', 'dE', [['xSd', 'prof / 2', '0 - 1'], ['xSd', 'prof / 2', '0 - 300'], ['xSd', 'prof + 1150', '0 - 300']], [R90], `enterrado && saida == "subterranea"`),
  ];
};

export function corposPadraoEnergia(): Corpo[] {
  return [
    ...postes(), ...mureta(), ...caixa(),
    ...armacao(RUA), ...cabos(RUA, BOCA.ramal), ...armacao(LOTE), ...cabos(LOTE, BOCA.carga),
    ...curvaDoPoste('curvaEnt', 'Eletroduto de entrada: curva de 90°', 'dE', R90, -1, '0', 'z1 - 300', POSTE),
    ...curvaDoPoste('curvaSai', 'Eletroduto de saída: curva de 90°', 'dE', R90, 1, faceLote('z2 - 300'), 'z2 - 300', POSTE),
    ...curvaDoPoste('curvaCom', 'Eletroduto de comunicação: curva de 90°', '26.2', '56', 1, faceLote('z2 - 480'), 'z2 - 480', POSTE),
    ...eletrodutoDaMureta('dutoEnt', 'Eletroduto de entrada', 'xT', 'yE', 'zT', MURETA),
    ...eletrodutoDaMureta('dutoSai', 'Eletroduto de saída', 'xTS', 'yS', 'zTS', `${MURETA} && ${AEREA}`),
    ...fitas(), ...aterramento(),
  ];
}
