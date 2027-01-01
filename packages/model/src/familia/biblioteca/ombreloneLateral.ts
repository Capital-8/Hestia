import type { Familia } from '../tipos.ts';
import type { Corpo, FormaCorpo, Perfil, Ponto2, Ponto3 } from '../tiposCorpo.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { opcao } from './geradoresApoio.ts';
import { corpo } from './mepCorposComum.ts';
import { bloco, comprimento, derivado, nova } from './novosApoio.ts';
import { type Copa, copaEmPlanta, coroa, ESTRUTURA, METAL, parametrosCopa, PLASTICO, TECIDO, tecido, varetas } from './ombreloneComum.ts';

/*
 * Ombrelone lateral (item comprado pronto): a haste fica atrás da copa. O braço sai de um cursor na haste e corre por baixo do
 * tecido até a coroa, no lugar de uma das varetas; o tirante desce da cabeça da haste, passa por uma abertura do tecido e prende
 * no braço. Base em cruz com quatro placas, que fazem o contrapeso. Frente (y = 0) é o lado da sombra.
 *
 * REFERÊNCIA (páginas lidas em 01/01/2027; proporção medida no desenho cotado da primeira):
 * - madeiramadeira.com.br, ombrelone lateral quadrado de 300 cm com cabeça da haste a 260 cm: borda da copa a cerca de 210 cm do
 *   piso, cursor a 197, haste de cerca de 8 cm, tirante preso a 68 cm da haste, respiro de 130 cm, manivela removível.
 * - casasbahia.com.br, lateral de 3 m: copa de 292 cm, comprimento total 330, altura 255, livre 220, oito varetas, base em cruz de
 *   100 × 100 e contrapeso de quatro peças de 50 × 50 × 7,5 cm.
 * - Manual de montagem (wfcdn.com): cruz de duas pernas sobrepostas, tubo com aperto por manípulo e placas nos quatro cantos.
 * ESTIMATIVA (conferir): seções do braço e do tirante, cursor, caixa da manivela e peça giratória do pé.
 */

const CX = 'L / 2';
const YC = 'copaY / 2';
const YM = 'yHaste';
const copa: Copa = { cx: CX, cy: YC, vareta: '18', r0: 56, comBraco: true, largo: true };

const oval = (largura: string, altura: string, raio: string): Perfil => ({ tipo: 'retangulo', largura, altura, raioCanto: raio });
const revolucao = (pontos: Ponto2[], segmentos = '28'): FormaCorpo => ({ tipo: 'revolucao', angulo: '360', segmentos, perfil: { tipo: 'poligono', pontos } });
const redondo = (diametro: string, segmentos = '16'): Perfil => ({ tipo: 'circulo', diametro, segmentos });

/** Barra reta entre dois pontos do plano da haste (x = centro + `dx`): a extrusão sai de (y, z) e vai até o outro ponto. */
function barraInclinada(id: string, nome: string, perfil: Perfil, dx: string, de: [string, string], ate: [string, string], material: string): Corpo {
  const dy = `(${ate[0]} - (${de[0]}))`;
  const dz = `(${ate[1]} - (${de[1]}))`;
  const origem: Ponto3 = [`${CX} + ${dx}`, de[0], de[1]];
  return corpo(id, nome, 'tubo', { tipo: 'extrusao', perfil, comprimento: `sqrt(pow(${dy}, 2) + pow(${dz}, 2))` }, origem, material, [`-atan2(${dy}, ${dz})`, '0', '0']);
}

const PLACA = 470;
const placas: Corpo = {
  ...corpo('placaContrapeso', 'Placa de contrapeso', 'corpo', { tipo: 'extrusao', perfil: oval(String(PLACA), String(PLACA), '10'), comprimento: '68', arredondarArestas: '6' },
    [`${CX} + (i <= 2 ? -1 : 1) * 263`, `${YM} + (i - 2 * floor(i / 2) == 1 ? -1 : 1) * 263`, '6'], 'comp_concreto'),
  repetir: '4',
};

const base: Corpo[] = [
  // Cruz: duas pernas de tubo com aba de chapa embaixo, onde as placas se apoiam.
  corpo('cruzPernaX', 'Perna da cruz', 'conexao', { tipo: 'extrusao', perfil: oval('1000', '50', '4'), comprimento: '40', arredondarArestas: '3' }, [CX, YM, '4'], ESTRUTURA),
  corpo('cruzPernaY', 'Perna da cruz', 'conexao', { tipo: 'extrusao', perfil: oval('50', '1000', '4'), comprimento: '40', arredondarArestas: '3' }, [CX, YM, '4.5'], ESTRUTURA),
  corpo('cruzAbaX', 'Aba da cruz', 'conexao', { tipo: 'extrusao', perfil: oval('1000', '130', '3'), comprimento: '6' }, [CX, YM, '0'], ESTRUTURA),
  corpo('cruzAbaY', 'Aba da cruz', 'conexao', { tipo: 'extrusao', perfil: oval('130', '1000', '3'), comprimento: '6' }, [CX, YM, '0'], ESTRUTURA),
  placas,
  // Pé giratório: flange, corpo e pedal da trava.
  corpo('peTubo', 'Tubo do pé', 'tubo', { tipo: 'extrusao', perfil: redondo('50', '24'), comprimento: '60' }, [CX, YM, '30'], ESTRUTURA),
  corpo('peFlange', 'Flange do pé', 'conexao', { tipo: 'extrusao', perfil: oval('170', '170', '20'), comprimento: '10', chanfrarArestas: '1.5' }, [CX, YM, '75'], ESTRUTURA),
  { ...corpo('peParafusos', 'Parafusos do pé', 'conexao', revolucao([['0', '0'], ['9', '0'], ['9', '3'], ['6.5', '3.5'], ['6.5', '9'], ['0', '9.5']], '12'), [`${CX} + 64 * (i <= 2 ? -1 : 1)`, `${YM} + 64 * (i - 2 * floor(i / 2) == 1 ? -1 : 1)`, '85'], METAL), repetir: '4' },
  corpo('peGiro', 'Corpo giratório do pé', 'conexao', { tipo: 'transicao', perfilA: oval('128', '128', '34'), perfilB: oval('104', '84', '22'), comprimento: '70' }, [CX, YM, '84'], PLASTICO),
  corpo('peAperto', 'Gola da haste', 'conexao', { tipo: 'extrusao', perfil: oval('92', '70', '18'), comprimento: '55', arredondarArestas: '4' }, [CX, YM, '150'], PLASTICO),
  corpo('pePedal', 'Pedal da trava do giro', 'conexao', { tipo: 'extrusao', perfil: oval('52', '86', '14'), comprimento: '12', arredondarArestas: '4' }, [CX, `${YM} - 94`, '112'], PLASTICO, ['-14', '0', '0']),
];

const haste: Corpo[] = [
  corpo('hasteCorpo', 'Haste', 'tubo', { tipo: 'extrusao', perfil: oval('76', '50', '16'), comprimento: 'zCabeca - 190' }, [CX, YM, '160'], ESTRUTURA),
  // Cabeça da haste: tampa com as orelhas do tirante.
  corpo('cabeca', 'Cabeça da haste', 'conexao', { tipo: 'extrusao', perfil: oval('86', '62', '18'), comprimento: '58', arredondarArestas: '9' }, [CX, YM, 'zCabeca - 54'], PLASTICO),
  corpo('cabecaOrelha', 'Articulação do tirante', 'conexao', { tipo: 'extrusao', perfil: oval('30', '60', '12'), comprimento: '40', arredondarArestas: '6' }, [CX, `${YM} - 44`, 'zCabeca - 48'], PLASTICO),
  // Cursor com a alça de subir e descer a copa.
  corpo('cursor', 'Cursor da haste', 'conexao', { tipo: 'extrusao', perfil: oval('98', '74', '20'), comprimento: '120', arredondarArestas: '8' }, [CX, YM, 'zCursor - 60'], PLASTICO),
  corpo('cursorOrelha', 'Articulação do braço', 'conexao', { tipo: 'extrusao', perfil: oval('58', '64', '14'), comprimento: '58', arredondarArestas: '8' }, [CX, `${YM} - 54`, 'zCursor - 28'], PLASTICO),
  corpo('cursorAlca', 'Alça do cursor', 'conexao', {
    tipo: 'varredura', perfil: oval('30', '20', '9'),
    caminho: { pontos: [['0', '30', '38'], ['0', '84', '38'], ['0', '84', '-96'], ['0', '52', '-112']], raios: ['32', '24'], segmentosPorCurva: '8' },
  }, [CX, YM, 'zCursor'], PLASTICO),
  { ...corpo('cursorParafuso', 'Parafusos do cursor', 'conexao', revolucao([['0', '-2'], ['8', '-2'], ['8', '2'], ['6', '4'], ['0', '4.5']], '12'), [`${CX} + 49 * (i <= 2 ? -1 : 1)`, `${YM} + 10`, 'zCursor + (i - 2 * floor(i / 2) == 1 ? -30 : 30)'], METAL, ['0', 'i <= 2 ? -90 : 90', '0']), repetir: '4' },
  // Caixa da manivela na frente da haste.
  corpo('manivelaCaixa', 'Caixa da manivela', 'conexao', { tipo: 'extrusao', perfil: oval('92', '66', '18'), comprimento: '130', arredondarArestas: '8' }, [CX, YM, '1130'], PLASTICO),
  corpo('manivelaBraco', 'Manivela', 'conexao', {
    tipo: 'varredura', perfil: redondo('12', '12'),
    caminho: { pontos: [['0', '0', '0'], ['42', '0', '0'], ['52', '0', '-130'], ['62', '0', '-130']], raios: ['9', '9'], segmentosPorCurva: '5' },
  }, [`${CX} + 40`, YM, '1195'], METAL),
  corpo('manivelaPunho', 'Punho da manivela', 'conexao', revolucao([['0', '0'], ['10', '0'], ['13', '9'], ['14', '36'], ['11', '66'], ['7', '71'], ['0', '72']], '20'), [`${CX} + 98`, YM, '1065'], PLASTICO, ['0', '90', '0']),
];

const armacao: Corpo[] = [
  barraInclinada('braco', 'Braço', oval('34', '50', '9'), '0', [`${YM} - 52`, 'zCursor'], [`${YC} + 30`, 'zCoroa - 34'], ESTRUTURA),
  // Presilha que segura a borda do tecido no braço, onde não há vareta.
  corpo('presilha', 'Presilha do tecido no braço', 'conexao', { tipo: 'extrusao', perfil: oval('24', '46', '8'), comprimento: '52', arredondarArestas: '3' }, [CX, 'copaY - 34', 'zPonta - 42'], PLASTICO),
  barraInclinada('tirante', 'Tirante', oval('32', '42', '12'), '0', [`${YM} - 52`, 'zCabeca - 28'], ['yTirante', 'zTirante'], ESTRUTURA),
  corpo('tirantePino', 'Articulação do tirante no braço', 'conexao', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '62', altura: '62', raioCanto: '20' }, comprimento: '46', arredondarArestas: '6' }, [`${CX} - 23`, 'yTirante', 'zTirante'], PLASTICO, ['0', '90', '0']),
  // Reforço costurado em volta da abertura por onde o tirante atravessa o tecido.
  corpo('reforcoAbertura', 'Reforço da abertura do tirante', 'estofado', { tipo: 'extrusao', perfil: oval('84', '170', '26'), comprimento: '9', arredondarArestas: '2' }, [CX, 'yTirante + 78', 'zTirante + 31'], TECIDO, ['-19', '0', '0']),
  ...coroa('coroaCima', 'Coroa de cima', copa, 'zCoroa - 22', PLASTICO),
  ...coroa('coroaBaixo', 'Coroa de baixo', copa, 'zCarretel', PLASTICO),
  corpo('tuboCentral', 'Tubo central da copa', 'tubo', { tipo: 'extrusao', perfil: redondo('38', '24'), comprimento: 'zCoroa + 64 - zCarretel' }, [CX, YC, 'zCarretel - 20'], ESTRUTURA),
  corpo('tuboTampa', 'Tampa do tubo central', 'conexao', revolucao([['0', '0'], ['16', '0'], ['22', '6'], ['21', '14'], ['12', '20'], ['0', '21']]), [CX, YC, 'zCarretel - 52'], PLASTICO),
  corpo('ponteira', 'Ponteira', 'conexao', revolucao([['0', '-12'], ['40', '-12'], ['42', '-8'], ['38', '-3'], ['20', '0'], ['20', '14'], ['16', '20'], ['0', '21']]), [CX, YC, 'A - 21'], PLASTICO),
];

const retangulo = (x0: string, y0: string, x1: string, y1: string): Primitivo2D => ({ tipo: 'polilinha', fechada: true, pontos: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] });
/** Planta: copa tracejada, sem máscara; em linha cheia, a base em cruz com as placas e a haste cortada. */
const planta: Simbolo2D = {
  id: 'planta', nome: 'Planta', vistas: ['planta'], plano: 'xy', substituiGeometria: true,
  primitivos: [
    ...copaEmPlanta(CX, YC),
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sy): Primitivo2D => {
      const a = (c: string, s: number, d: number): string => `${c} + ${s * d}`;
      return retangulo(a(CX, sx, 28), a(YM, sy, 28), a(CX, sx, 498), a(YM, sy, 498));
    })),
    { tipo: 'linha', de: [CX, `${YC} + 46`], ate: [CX, `${YM} - 25`], tracejado: true },
    { tipo: 'mascara', cor: '#6f6a62', borda: true, pontos: [[`${CX} - 38`, `${YM} - 25`], [`${CX} + 38`, `${YM} - 25`], [`${CX} + 38`, `${YM} + 25`], [`${CX} - 38`, `${YM} + 25`]] },
  ],
};

export const FAMILIA_OMBRELONE_LATERAL: Familia = {
  ...nova({
    id: 'fam_ombrelone_lateral',
    nome: 'Ombrelone lateral',
    categoria: 'decoracao',
    descricao: 'Ombrelone de haste lateral com a copa suspensa por braço e tirante, quadrada ou redonda de oito gomos, respiro duplo, cursor com alça, manivela, pé giratório e base em cruz com quatro placas de contrapeso. A frente é o lado da sombra. Item comprado pronto.',
    parametros: [
      comprimento('L', 'Largura da copa', 3000, 2400, 4000, 50),
      comprimento('P', 'Profundidade total, com a base', 3640, 3040, 4640, 50),
      comprimento('A', 'Altura total', 2700, 2500, 3100, 10),
      ...parametrosCopa('L', 'P - 640', 'A - 90'),
      opcao(ESTRUTURA, 'Estrutura', 'comp_grafite', [['comp_grafite', 'Alumínio grafite'], ['comp_branco', 'Alumínio branco'], ['comp_aluminio', 'Alumínio natural']]),
      derivado('yHaste', 'Eixo da haste', 'copaY + 140'),
      derivado('zCabeca', 'Altura da haste', 'zPonta + 490'),
      derivado('zCursor', 'Altura do cursor', 'zPonta - 95'),
      derivado('yTirante', 'Ponto do tirante no braço', 'yHaste - 680'),
      derivado('zTirante', 'Altura do tirante no braço', 'zCursor + (zCoroa - 34 - zCursor) * 628 / (yHaste - 52 - copaY / 2 - 30)'),
    ],
    pecas: [bloco('nominal', 'Ombrelone lateral (comprado pronto)', '0', '0', '0', 'L', 'P', 'A', TECIDO)],
    conectores: [],
    tipos: [
      { id: 'quadrado300', nome: 'Quadrado 3 × 3 m', valores: { forma: 'quadrado', tecido: 'comp_tecido_blackout' } },
      { id: 'redondo300', nome: 'Redondo Ø 3,0 m', valores: { forma: 'octogonal', tecido: 'comp_tecido_linho' } },
      { id: 'redondo350', nome: 'Redondo Ø 3,5 m', valores: { forma: 'octogonal', L: 3500, P: 4140, A: 2800, tecido: 'comp_roupa_verde' } },
    ],
    tipoPadrao: 'quadrado300',
  }),
  corpos: [...base, ...haste, ...armacao, ...varetas(copa), ...tecido(copa)],
  corposSubstituemPecas3d: true,
  simbolos: [planta],
  ifc: { classe: 'IFCBUILDINGELEMENTPROXY' },
};
