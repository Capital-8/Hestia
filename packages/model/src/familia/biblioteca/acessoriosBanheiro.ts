import type { Familia, Peca } from '../tipos.ts';
import type { Corpo, Ponto2, Ponto3 } from '../tiposCorpo.ts';
import { corpo, CR } from './mepCorposComum.ts';
import { bloco, booleano, chapa, chapaZ, comprimento, derivado, enumerado, FITA_PVC, inteiro, material, nova, placaX, placaY } from './novosApoio.ts';

/*
 * Acessórios de banheiro (0.3.x): espelheira com portas de espelho e papeleira de parede.
 *
 * Espelheira: caixa de MDF como a dos aéreos (laterais por fora de base e topo, fundo de 6 mm entre elas), portas de 15 mm com espelho
 * de 3 mm colado, dobradiças de 35 mm e porta 15 mm mais baixa que a base, que serve de pega. De ficha comercial: 800 × 615 × 120 mm
 * e 1005 × 610 × 120 mm, corpo de 15 mm, espelho de 3 mm e duas prateleiras (MadeiraMadeira, modelos Aurora e Lavinia).
 * Folgas, nicho, prateleira de vidro e LED são estimativas (conferir com o marceneiro).
 *
 * Papeleira: canopla, haste em L e rolo; a largura de 170 mm fica entre as fichas da Docol Flat (171 mm) e da Deca Slim (173 mm).
 * As demais medidas são estimativas. Medidas em mm; a PAREDE fica em y = P.
 */

const AO_LONGO_X: Ponto3 = ['90', '0', '90'];
const PARA_FUNDO: Ponto3 = ['-90', '0', '0'];
const VIDRO = 'mat_vidro_incolor';
const ESPELHO = 'mat_espelho';
/** Parâmetro do acabamento da caixa e das portas (o mesmo id da escolha de acabamento da instância). */
const ACAB = 'acabCorpo';

// ───────────────────────── espelheira ─────────────────────────

/** Recuo do corpo: porta de 15 mm + espelho de 3 mm + 2 mm de folga do batente. */
const YC = 20;
/** Quanto a porta desce além da base (pega). */
const PEGA = 15;
const TEM_PRAT = 'nPrat > 0';
const TRES = 'nPortas == 3';

/** Vãos entre montantes: [sufixo, x inicial, x final, condição]. */
const VAOS: ReadonlyArray<readonly [string, string, string, string]> = [
  ['E', 'esp', `${TRES} ? 2 * wP - esp / 2 : xF`, 'nPortas >= 1'],
  ['D', '2 * wP + esp / 2', 'xF', TRES],
  ['N', 'W', 'L - esp', 'nicho'],
];

const zPrat = (e: string): string => `zB + esp + i * (H - 2 * esp - ${e} * nPrat) / (nPrat + 1) + (i - 1) * ${e}`;

function prateleiras(): Peca[] {
  return VAOS.flatMap(([s, x0, x1, q]) => {
    const w = `(${x1}) - (${x0})`;
    return [
      chapaZ(`prat${s}`, 'Prateleira', 'prateleira', x0, `${YC + 10}`, zPrat('esp'), w, `P - ${YC + 16}`, 'esp', 'corpo', { fita: { s: FITA_PVC }, veio: 'a', repetir: 'nPrat', quando: `${TEM_PRAT} && ${q} && tipoPrat == "mdf"` }),
      chapaZ(`pratVidro${s}`, 'Prateleira de vidro', 'prateleira', `${x0} + 1`, `${YC + 10}`, zPrat('6'), `${w} - 2`, `P - ${YC + 17}`, '6', VIDRO, { repetir: 'nPrat', quando: `${TEM_PRAT} && ${q} && tipoPrat == "vidro"` }),
    ];
  });
}

/** Fita na borda da frente: `o` na chapa em pé de lado, `s` na chapa deitada. */
const F = { fita: { o: FITA_PVC }, veio: 'b' as const };
const F_DEITADA = { fita: { s: FITA_PVC }, veio: 'a' as const };
const F4 = { fita: { n: FITA_PVC, s: FITA_PVC, l: FITA_PVC, o: FITA_PVC }, veio: 'b' as const };

const PECAS_ESPELHEIRA: Peca[] = [
  placaX('latE', 'Lateral esquerda', 'lateral', '0', YC, 'zB', `P - ${YC}`, 'H', 'esp', 'corpo', F),
  placaX('latD', 'Lateral direita', 'lateral', 'L - esp', YC, 'zB', `P - ${YC}`, 'H', 'esp', 'corpo', F),
  chapaZ('base', 'Base', 'base', 'esp', YC, 'zB', 'L - 2 * esp', `P - ${YC}`, 'esp', 'corpo', F_DEITADA),
  chapaZ('topo', 'Topo', 'topo', 'esp', YC, 'zB + H - esp', 'L - 2 * esp', `P - ${YC}`, 'esp', 'corpo', F_DEITADA),
  placaY('fundo', 'Fundo', 'fundo', 'esp', 'P - 6', 'zB + esp', 'L - 2 * esp', 'H - 2 * esp', '6', 'mat_fundo', { chapa: 'mdf6' }),
  placaX('divisoria', 'Divisória das portas', 'lateral', '2 * wP - esp / 2', YC, 'zB + esp', `P - ${YC + 6}`, 'H - 2 * esp', 'esp', 'corpo', { ...F, quando: TRES }),
  placaX('divNicho', 'Divisória do nicho', 'lateral', 'W - esp', YC, 'zB + esp', `P - ${YC + 6}`, 'H - 2 * esp', 'esp', 'corpo', { ...F, quando: 'nicho' }),
  ...prateleiras(),
  placaY('porta', 'Porta', 'porta', '(i - 1) * wP + 2', '3', 'zFixacao', 'wP - 4', 'A', '15', 'corpo', { ...F4, chapa: 'mdf15', repetir: 'nPortas' }),
  placaY('espelho', 'Espelho colado de 3 mm', 'painel', '(i - 1) * wP + 3', '0', 'zFixacao + 1', 'wP - 6', 'A - 2', '3', ESPELHO, { repetir: 'nPortas' }),
  bloco('perfilLed', 'Perfil de LED sob a base', '30', YC + 12, 'zB - 9', 'L - 60', '18', '9', 'comp_difusor_branco', { quando: 'led' }),
];

/** Corpo prismático de uma chapa (canto + medidas), com a quina quebrada da fita. */
function chapaCorpo(id: string, nome: string, x: string, y: string, z: string, dx: string, dy: string, dz: string, material: string, extra: Partial<Corpo> = {}): Corpo {
  return {
    ...corpo(id, nome, 'corpo', {
      tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: dx, altura: dy, raioCanto: '0.6' }, comprimento: dz, arredondarArestas: '0.6',
    }, [`${x} + (${dx}) / 2`, `${y} + (${dy}) / 2`, z], material),
    ...extra,
  };
}

/** Porta `k` com o eixo da dobradiça em `xE`: gira `abertura` graus para a frente. `lado` 1 = dobradiça à esquerda, −1 = à direita. */
function portaDeEspelho(k: number, xE: string, lado: 1 | -1, quando: string): Corpo[] {
  const w = '(wP - 4)';
  const giro = lado === 1 ? '-abertura' : 'abertura';
  const placa = (id: string, nome: string, folga: string, v0: string, v1: string, z: string, h: string, material: string): Corpo => {
    const a = lado === 1 ? folga : `-(${w} - ${folga})`;
    const b = lado === 1 ? `${w} - ${folga}` : `-(${folga})`;
    const pontos: Ponto2[] = [[a, v0], [b, v0], [b, v1], [a, v1]];
    return {
      ...corpo(id, nome, 'corpo', { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos, raioCanto: '0.6' }, comprimento: h, arredondarArestas: '0.6' }, [xE, '18', z], material, ['0', '0', giro]),
      quando,
    };
  };
  const s = lado === 1 ? '' : '-';
  const face = lado === 1 ? 'esp' : k === 2 ? `(${TRES} ? 2 * wP - esp / 2 : xF)` : 'xF';
  const aberta = `${quando} && abertura > 10`;
  const saida = [
    placa(`porta${k}Corpo`, 'Porta', '0', '-15', '0', 'zFixacao', 'A', ACAB),
    placa(`espelho${k}Corpo`, 'Espelho', '1', '-18', '-15.05', 'zFixacao + 1', 'A - 2', ESPELHO),
  ];
  // Dobradiça de 35 mm (caneco na porta, braço no montante): só aparece com a porta aberta.
  for (const [j, z] of [['a', 'zB + 85'], ['b', 'zB + H - 85']] as const) {
    saida.push(
      {
        ...corpo(`caneco${k}${j}`, 'Caneco da dobradiça', 'conexao', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '35', segmentos: '28' }, comprimento: '1.6', arredondarArestas: '0.6' },
          [`${xE} ${lado === 1 ? '+' : '-'} 22 * cos(abertura)`, '18.05 - 22 * sin(abertura)', z], CR, ['-90', '0', giro]),
        quando: aberta,
      },
      {
        ...corpo(`articulacao${k}${j}`, 'Articulação da dobradiça', 'conexao', { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: [[`${s}(9)`, '1.7'], [`${s}(33)`, '1.7'], [`${s}(33)`, '6'], [`${s}(9)`, '13']] }, comprimento: '16', arredondarArestas: '0.8' },
          [xE, '18', `${z} - 8`], CR, ['0', '0', giro]),
        quando: aberta,
      },
      chapaCorpo(`braco${k}${j}`, 'Braço da dobradiça', lado === 1 ? `${face} + 0.1` : `${face} - 14.1`, `${YC - 4}`, `${z} - 8`, '14', 'min(58, P - 34)', '16', CR, { quando: aberta }),
      chapaCorpo(`calco${k}${j}`, 'Calço da dobradiça', lado === 1 ? `${face} + 0.1` : `${face} - 3.1`, `${YC + 24}`, `${z} - 24`, '3', '18', '48', CR, { quando: aberta }),
    );
  }
  return saida;
}

function corposEspelheira(): Corpo[] {
  const prof = `P - ${YC}`;
  const repete = (q: string): Partial<Corpo> => ({ repetir: 'nPrat', quando: q });
  const saida: Corpo[] = [
    chapaCorpo('latECorpo', 'Lateral esquerda', '0', `${YC}`, 'zB', 'esp', prof, 'H', ACAB),
    chapaCorpo('latDCorpo', 'Lateral direita', 'L - esp', `${YC}`, 'zB', 'esp', prof, 'H', ACAB),
    chapaCorpo('baseCorpo', 'Base', 'esp', `${YC}`, 'zB', 'L - 2 * esp', prof, 'esp', ACAB),
    chapaCorpo('topoCorpo', 'Topo', 'esp', `${YC}`, 'zB + H - esp', 'L - 2 * esp', prof, 'esp', ACAB),
    chapaCorpo('fundoCorpo', 'Fundo', 'esp', 'P - 6', 'zB + esp', 'L - 2 * esp', '6', 'H - 2 * esp', ACAB),
    chapaCorpo('divisoriaCorpo', 'Divisória das portas', '2 * wP - esp / 2', `${YC}`, 'zB + esp', 'esp', `P - ${YC + 6}`, 'H - 2 * esp', ACAB, { quando: TRES }),
    chapaCorpo('divNichoCorpo', 'Divisória do nicho', 'W - esp', `${YC}`, 'zB + esp', 'esp', `P - ${YC + 6}`, 'H - 2 * esp', ACAB, { quando: 'nicho' }),
    chapaCorpo('perfilLedCorpo', 'Perfil de alumínio do LED', '30', `${YC + 12}`, 'zB - 7', 'L - 60', '18', '7', 'comp_aluminio', { quando: 'led' }),
    chapaCorpo('difusorLedCorpo', 'Difusor do LED', '32', `${YC + 14}`, 'zB - 9', 'L - 64', '14', '3', 'comp_difusor_branco', { quando: 'led' }),
    ...portaDeEspelho(1, '2', 1, 'nPortas >= 1'),
    ...portaDeEspelho(2, '2 * wP - 2', -1, 'nPortas >= 2'),
    ...portaDeEspelho(3, '3 * wP - 2', -1, TRES),
  ];
  for (const [s, x0, x1, q] of VAOS) {
    const w = `(${x1}) - (${x0})`;
    saida.push(
      chapaCorpo(`prat${s}Corpo`, 'Prateleira', `(${x0})`, `${YC + 10}`, zPrat('esp'), w, `P - ${YC + 16}`, 'esp', ACAB, repete(`${TEM_PRAT} && ${q} && tipoPrat == "mdf"`)),
      chapaCorpo(`pratVidro${s}Corpo`, 'Prateleira de vidro', `(${x0}) + 1`, `${YC + 10}`, zPrat('6'), `${w} - 2`, `P - ${YC + 17}`, '6', VIDRO, repete(`${TEM_PRAT} && ${q} && tipoPrat == "vidro"`)),
    );
  }
  return saida;
}

export const FAMILIA_ESPELHEIRA: Familia = {
  ...nova({
    id: 'fam_espelheira',
    nome: 'Espelheira com armário',
    categoria: 'marcenaria',
    disciplina: 'arquitetura',
    descricao: 'Armário de parede para banheiro com 1 a 3 portas de espelho, prateleiras de MDF ou de vidro, nicho aberto e perfil de LED opcionais. A porta passa 15 mm da base e serve de pega, sem puxador. A abertura das portas só muda o 3D. O LED não traz ponto elétrico.',
    hospedagem: 'parede',
    etiqueta: 'aereo',
    parametros: [
      comprimento('L', 'Largura', 800, 400, 1600, 10),
      comprimento('A', 'Altura', 610, 400, 1000, 5),
      comprimento('P', 'Profundidade total', 120, 110, 220, 5),
      comprimento('zFixacao', 'Altura da borda de baixo', 1200, 900, 1700, 10),
      inteiro('nPortas', 'Portas de espelho', 2, 1, 3),
      inteiro('nPrat', 'Prateleiras', 2, 0, 4),
      enumerado('tipoPrat', 'Material das prateleiras', 'mdf', [['mdf', 'MDF'], ['vidro', 'Vidro de 6 mm']]),
      booleano('nicho', 'Nicho aberto à direita', false),
      comprimento('wNicho', 'Largura do nicho', 200, 120, 400, 10),
      booleano('led', 'Perfil de LED sob a base', false),
      { id: 'abertura', nome: 'Abertura das portas (graus)', tipo: 'numero', escopo: 'instancia', padrao: 0, min: 0, max: 100, passo: 5, grupo: 'Construção' },
      chapa('corpo', 'Chapa do corpo', 'mdf15', ['mdf15', 'mdf18']),
      material(ACAB, 'Acabamento do corpo', 'comp_branco'),
      derivado('esp', 'Espessura do corpo', 'corpo.esp'),
      derivado('W', 'Largura coberta pelas portas', 'nicho ? L - min(wNicho, L * 0.4) : L'),
      derivado('wP', 'Passo das portas', 'W / nPortas'),
      derivado('xF', 'Fim do vão das portas', 'nicho ? W - esp : L - esp'),
      derivado('zB', 'Cota da base', `zFixacao + ${PEGA}`),
      derivado('H', 'Altura da caixa', `A - ${PEGA}`),
    ],
    pecas: PECAS_ESPELHEIRA,
    ferragens: [
      { id: 'dobradica', nome: 'Dobradiça 35 mm', quantidade: '(A <= 900 ? 2 : 3) * nPortas' },
      { id: 'pino', nome: 'Pino de prateleira', quantidade: `4 * nPrat * (1 + (${TRES} ? 1 : 0) + (nicho ? 1 : 0))`, quando: TEM_PRAT },
      { id: 'minifix', nome: 'Parafuso minifix', quantidade: `8 + 4 * ((${TRES} ? 1 : 0) + (nicho ? 1 : 0))` },
    ],
    tipos: [
      { id: 'esp60', nome: 'Espelheira 600 (2 portas)', valores: { L: 600, nPortas: 2 } },
      { id: 'esp80', nome: 'Espelheira 800 (2 portas)', valores: { L: 800, nPortas: 2 } },
      { id: 'esp100', nome: 'Espelheira 1000 (3 portas)', valores: { L: 1000, nPortas: 3 } },
      { id: 'esp100n', nome: 'Espelheira 1000 com nicho e LED', valores: { L: 1000, nPortas: 2, nicho: true, wNicho: 220, led: true, tipoPrat: 'vidro' } },
      { id: 'esp40', nome: 'Espelheira 400 (1 porta)', valores: { L: 400, nPortas: 1 } },
    ],
    tipoPadrao: 'esp80',
    ifc: { classe: 'IFCFURNITURE' },
  }),
  corpos: corposEspelheira(),
  corposSubstituemPecas3d: true,
  simbolos: [{
    id: 'planta', nome: 'Planta', vistas: ['planta'], plano: 'xy', substituiGeometria: true,
    primitivos: [
      { tipo: 'polilinha', pontos: [['0', `${YC}`], ['L', `${YC}`], ['L', 'P'], ['0', 'P']], fechada: true },
      { tipo: 'polilinha', pontos: [['2', '0'], ['W - 2', '0'], ['W - 2', '18'], ['2', '18']], fechada: true },
      { tipo: 'linha', de: ['2', '3'], ate: ['W - 2', '3'] },
    ],
  }],
};

// ───────────────────────── papeleira ─────────────────────────

/** Eixo da haste (x da canopla, y e z da haste) e centro do rolo pendurado nela. */
const XC = 'L - 25';
const YR = '(P - 12 - dR / 2)';
const ZE = '(hInst + A - 40)';
const ZR = '(hInst + A - 54)';
const XR = 'L - 152';

/** Seção da tampa: arco de 1,5 mm em volta do rolo, de 60° (atrás) a 180° (frente), em passos de 15° [cos, sen]. */
const ARCO_TAMPA: ReadonlyArray<readonly [number, number]> = [
  [0.5, 0.866], [0.2588, 0.9659], [0, 1], [-0.2588, 0.9659], [-0.5, 0.866], [-0.7071, 0.7071], [-0.866, 0.5], [-0.9659, 0.2588], [-1, 0],
];
const secaoTampa = (): Ponto2[] => [
  ...ARCO_TAMPA.map(([c, s]): Ponto2 => [`(dR / 2 + 7.5) * (${c})`, `(dR / 2 + 7.5) * ${s}`]),
  ...[...ARCO_TAMPA].reverse().map(([c, s]): Ponto2 => [`(dR / 2 + 6) * (${c})`, `(dR / 2 + 6) * ${s}`]),
];

function corposPapeleira(): Corpo[] {
  const redondoY = (id: string, nome: string, x: string, y: string, z: string, d: string, h: string, aresta: string): Corpo =>
    corpo(id, nome, 'conexao', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: d, segmentos: '36' }, comprimento: h, arredondarArestas: aresta }, [x, y, z], CR, PARA_FUNDO);
  const redondoX = (id: string, nome: string, x: string, z: string, y: string, d: string, h: string, aresta: string): Corpo =>
    corpo(id, nome, 'conexao', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: d, segmentos: '28' }, comprimento: h, arredondarArestas: aresta }, [x, y, z], CR, AO_LONGO_X);
  const comTampa = 'modelo == "tampa"';
  const yT = `(${YR} + (dR / 2 + 6.75) * 0.5)`;
  const zT = `(${ZR} + (dR / 2 + 6.75) * 0.866)`;
  return [
    corpo('canopla', 'Canopla de parede', 'conexao', {
      tipo: 'revolucao',
      perfil: { tipo: 'poligono', pontos: [['0', '0'], ['25', '0'], ['25', '5'], ['24', '7'], ['21.5', '8'], ['10', '8.6'], ['8', '11'], ['0', '11']] },
      angulo: '360', segmentos: '48',
    }, [XC, 'P', ZE], CR, ['90', '0', '0']),
    corpo('haste', 'Haste em L', 'tubo', {
      tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '11', segmentos: '24' },
      caminho: { pontos: [[XC, 'P - 4', ZE], [XC, YR, ZE], ['8', YR, ZE]], raios: ['16'], segmentosPorCurva: '12' },
    }, ['0', '0', '0'], CR),
    redondoX('ponteira', 'Ponteira da haste', '1', ZE, YR, '17', '8', '2.5'),
    { ...corpo('rolo', 'Rolo de papel', 'generico', { tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: 'dR', diametroInterno: '43', segmentos: '64' }, comprimento: '100', arredondarArestas: '1.5' }, [XR, YR, ZR], 'comp_offwhite', AO_LONGO_X), quando: 'papel' },
    { ...corpo('tubete', 'Tubete de papelão', 'generico', { tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: '42.8', diametroInterno: '40', segmentos: '40' }, comprimento: '99' }, [`${XR} + 0.5`, YR, ZR], 'mat_areia', AO_LONGO_X), quando: 'papel' },
    {
      ...corpo('folha', 'Folha solta', 'generico', {
        tipo: 'extrusao',
        perfil: { tipo: 'contorno', externo: { tipo: 'pontos', pontos: [['0.4', '0'], ['-0.2', '-25'], ['1', '-50'], ['5', '-78'], ['4.4', '-78'], ['0.2', '-50'], ['-0.9', '-25'], ['-0.4', '0']], cantos: [0, 3, 4, 7] } },
        comprimento: '99',
      }, [`${XR} + 0.5`, `${YR} - dR / 2 + 0.2`, ZR], 'comp_offwhite', AO_LONGO_X),
      quando: 'papel',
    },
    { ...corpo('tampa', 'Tampa', 'tampa', { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: secaoTampa() }, comprimento: '116', arredondarArestas: '0.4' }, [`${XR} - 8`, YR, ZR], CR, AO_LONGO_X), quando: comTampa },
    { ...redondoX('eixoTampa', 'Eixo da tampa', `${XR} - 9`, zT, yT, '8', `(${XC} + 6) - (${XR} - 9)`, '1'), quando: comTampa },
    { ...redondoY('suporteTampa', 'Suporte da tampa', XC, yT, zT, '11', `P - ${yT}`, '1'), quando: comTampa },
    { ...redondoY('canoplaTampa', 'Canopla da tampa', XC, 'P - 7', zT, '26', '7', '2'), quando: comTampa },
  ];
}

export const FAMILIA_PAPELEIRA: Familia = {
  ...nova({
    id: 'fam_papeleira',
    nome: 'Papeleira de parede',
    categoria: 'loucas',
    disciplina: 'arquitetura',
    descricao: 'Papeleira cromada de parede com canopla e haste em L, com ou sem tampa. O rolo de papel é opcional. A parede fica em y = P; a altura vai em `hInst`, medida na base do rolo.',
    hospedagem: 'parede',
    etiqueta: 'louca',
    parametros: [
      comprimento('L', 'Largura', 170, 160, 220, 5),
      comprimento('P', 'Profundidade com o rolo', 125, 115, 145, 5),
      comprimento('A', 'Altura', 145, 130, 200, 5),
      comprimento('hInst', 'Altura de instalação', 500, 300, 1200, 10),
      enumerado('modelo', 'Modelo', 'haste', [['haste', 'Haste aberta'], ['tampa', 'Com tampa']]),
      booleano('papel', 'Mostrar o rolo', true),
      derivado('dR', 'Diâmetro do rolo', 'P - 20'),
    ],
    pecas: [{ ...bloco('nominal', 'Caixa nominal', '0', '0', 'hInst', 'L', 'P', 'A', CR), detalhe3d: ['grosso'] }],
    tipos: [
      { id: 'padrao', nome: 'Papeleira aberta 170', valores: { L: 170, P: 125, modelo: 'haste' } },
      { id: 'tampa', nome: 'Papeleira com tampa 170', valores: { L: 170, P: 125, modelo: 'tampa' } },
    ],
    tipoPadrao: 'padrao',
    ifc: { classe: 'IFCFURNITURE' },
  }),
  corpos: corposPapeleira(),
  corposSubstituemPecas3d: true,
  simbolos: [{
    id: 'planta', nome: 'Planta', vistas: ['planta'], plano: 'xy', substituiGeometria: true,
    primitivos: [
      { tipo: 'mascara', pontos: [[XR, '8'], [`${XR} + 100`, '8'], [`${XR} + 100`, 'P - 12'], [XR, 'P - 12']], borda: true },
      { tipo: 'linha', de: ['0', YR], ate: [XC, YR] },
      { tipo: 'linha', de: [XC, YR], ate: [XC, 'P'] },
      { tipo: 'linha', de: ['L - 50', 'P'], ate: ['L', 'P'] },
    ],
  }],
};

export const ACESSORIOS_BANHEIRO: Familia[] = [FAMILIA_ESPELHEIRA, FAMILIA_PAPELEIRA];
