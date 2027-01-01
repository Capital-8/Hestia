import type { Familia, Parametro } from '../tipos.ts';
import type { Ponto2 } from '../tiposCorpo.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { comForma } from './eletroFormas.ts';
import { calc, contar, medida, opcao, simNao } from './geradoresApoio.ts';
import { linha, retanguloSuave } from './moveisSimbolos.ts';
import { bloco, contornoElipse, nova } from './novosApoio.ts';
import { corposTapete, elipse, OVAL, RET } from './salaTapeteCorpos.ts';

/*
 * Tapete, comprado pronto. Fichas comerciais: 2,00 × 2,50 m de polipropileno com pelo de 9 mm e microdebrum; felpudo 2,00 × 3,00 m com
 * pelo de 15 mm; redondo de 2,00 m com 17 mm de altura; algodão em tear com base de látex; passadeira bouclê de 0,66 × 2,40 m
 * com 6 mm no total. Largura do debrum, espessura da base, franja e desenhos são estimativas e traços próprios.
 * Comprimento em x; a franja fica nas duas pontas e entra na medida total. O tapete pousa no piso, em z = 0.
 */

const CORES: ReadonlyArray<readonly [string, string]> = [
  ['comp_tecido_algodao', 'Cru (algodão)'], ['comp_tecido_linho', 'Cinza claro (linho)'], ['comp_tecido_chenille', 'Areia (bouclê)'],
  ['comp_tecido_la', 'Bege escuro (lã)'], ['comp_tecido_camurca', 'Castanho'], ['comp_tecido_blackout', 'Grafite'], ['comp_tecido_veludo', 'Roxo escuro (veludo)'],
];

const PARAMETROS: Parametro[] = [
  medida('L', 'Comprimento', 2500, 600, 4000, 10),
  medida('A', 'Altura total (base e pelo)', 12, 6, 35, 1),
  medida('P', 'Largura', 2000, 400, 4000, 10),
  opcao('forma', 'Forma', 'ret', [['ret', 'Retangular ou passadeira'], ['oval', 'Redonda ou oval']]),
  opcao('estampa', 'Desenho', 'liso', [['liso', 'Liso'], ['moldura', 'Moldura'], ['listras', 'Listras'], ['losangos', 'Losangos']]),
  contar('nS', 'Número de listras', 9, 3, 30),
  medida('tLos', 'Tamanho do losango', 360, 200, 800, 10),
  simNao('franja', 'Franja nas duas pontas', false),
  medida('cFr', 'Comprimento da franja', 70, 30, 150, 5),
  opcao('cor1', 'Cor do pelo', 'comp_tecido_chenille', CORES),
  opcao('cor2', 'Cor do desenho', 'comp_tecido_algodao', CORES),
  opcao('corDebrum', 'Cor do debrum', 'comp_tecido_la', CORES),
  opcao('corFranja', 'Cor da franja', 'comp_tecido_algodao', CORES),
  calc('fr', 'Franja à vista', `franja && ${RET} ? min(cFr, L * 0.1) : 0`),
  calc('Lc', 'Comprimento sem a franja', 'L - 2 * fr'),
  calc('hB', 'Espessura da base', 'min(3, A * 0.3)'),
  calc('zT', 'Topo do pelo liso', 'A - (estampa == "liso" ? 0 : (estampa == "losangos" ? 1.2 : (estampa == "moldura" ? 0.8 : 0.4)))'),
  calc('rP', 'Raio da borda do pelo', 'min(8, (zT - hB) * 0.48)'),
  calc('hDb', 'Altura do debrum', 'clamp(A * 0.55, 3.5, 9)'),
  calc('eD', 'Pelo do desenho', 'min(3, A * 0.3)'),
  calc('rB', 'Recuo do desenho até a borda', '6 + rP'),
  calc('rM', 'Recuo da faixa da moldura', 'min(110, min(Lc, P) * 0.09)'),
  calc('wFx', 'Largura da faixa da moldura', 'min(50, min(Lc, P) * 0.05)'),
  calc('pS', 'Passo das listras', '(Lc - 2 * rB) / nS'),
  calc('aE', 'Meio comprimento útil', 'Lc / 2 - 30'),
  calc('bE', 'Meia largura útil', 'P / 2 - 30'),
  calc('nX', 'Losangos no comprimento', 'clamp(round(2 * aE / tLos), 2, 8)'),
  calc('nY', 'Losangos na largura', 'clamp(round(2 * bE / (tLos * 1.15)), 1, 8)'),
  calc('cX', 'Comprimento do losango', '2 * aE / nX'),
  calc('cY', 'Largura do losango', '2 * bE / nY'),
  calc('nF', 'Feixes da franja por fileira', 'clamp(round(P / 44), 6, 64)'),
];

/** Planta: contorno fino, linha interna e a franja; sem máscara, para o tapete não apagar o móvel que está por cima. */
function simbolos(): Simbolo2D[] {
  const fechada = (pontos: Ponto2[]): Primitivo2D => ({ tipo: 'polilinha', pontos, fechada: true });
  const dentro = 'min(70, min(Lc, P) * 0.07)';
  const fios = Array.from({ length: 25 }, (_, k) => `P * ${(k + 0.5) / 25}`);
  const simbolo = (id: string, quando: string, primitivos: Primitivo2D[]): Simbolo2D =>
    ({ id, nome: 'Planta', vistas: ['planta'], plano: 'xy', substituiGeometria: true, quando, primitivos });
  const reto = [
    fechada(retanguloSuave('fr', '0', 'Lc', 'P', '15')),
    fechada(retanguloSuave(`fr + ${dentro}`, dentro, `Lc - 2 * ${dentro}`, `P - 2 * ${dentro}`, '8')),
  ];
  const noCentro = (ps: Ponto2[]): Ponto2[] => ps.map(([x, y]) => [`L / 2 + ${x}`, `P / 2 + ${y}`]);
  return [
    simbolo('planta', `${RET} && fr == 0`, reto),
    simbolo('plantaFranja', `${RET} && fr > 0`, [...reto, ...fios.flatMap((y) => [linha('0', y, 'fr', y), linha('L - fr', y, 'L', y)])]),
    simbolo('plantaOval', OVAL, [fechada(noCentro(elipse('L / 2', 'P / 2', 64))), fechada(noCentro(elipse(`L / 2 - ${dentro}`, `P / 2 - ${dentro}`, 64)))]),
  ];
}

const FAMILIA_TAPETE: Familia = comForma(nova({
  id: 'fam_tapete',
  nome: 'Tapete',
  categoria: 'decoracao',
  etiqueta: 'tapete',
  ifc: { classe: 'IFCFURNITURE' },
  descricao: 'Tapete pronto retangular, redondo, oval ou passadeira: base de juta e látex, pelo de borda macia com altura ajustável, debrum costurado e franja opcional nas pontas. Liso ou com moldura, listras ou losangos.',
  parametros: PARAMETROS,
  pecas: [
    bloco('base', 'Base de juta e látex', 'fr', '0', '0', 'Lc', 'P', 'hB', 'comp_tecido_linho', { quando: RET }),
    bloco('pelo', 'Pelo', 'fr', '0', 'hB', 'Lc', 'P', 'A - hB', 'cor1', { quando: RET }),
    bloco('baseOval', 'Base de juta e látex', '0', '0', '0', 'L', 'P', 'hB', 'comp_tecido_linho', { contorno: contornoElipse('L', 'P'), quando: OVAL }),
    bloco('peloOval', 'Pelo', '0', '0', 'hB', 'L', 'P', 'A - hB', 'cor1', { contorno: contornoElipse('L', 'P'), quando: OVAL }),
    bloco('franjaEsq', 'Franja', '0', '0', '0', 'fr', 'P', '5', 'corFranja', { quando: 'fr > 0' }),
    bloco('franjaDir', 'Franja', 'L - fr', '0', '0', 'fr', 'P', '5', 'corFranja', { quando: 'fr > 0' }),
  ],
  tipos: [
    { id: 't200x250', nome: '2,00 × 2,50 m, moldura', valores: { L: 2500, P: 2000, A: 12, estampa: 'moldura', cor1: 'comp_tecido_chenille', cor2: 'comp_tecido_algodao', corDebrum: 'comp_tecido_la' } },
    { id: 't200x300', nome: '2,00 × 3,00 m, losangos, pelo de 15 mm', valores: { L: 3000, P: 2000, A: 18, estampa: 'losangos', cor1: 'comp_tecido_algodao', cor2: 'comp_tecido_blackout', corDebrum: 'comp_tecido_algodao' } },
    { id: 't150x200', nome: '1,50 × 2,00 m, listras com franja', valores: { L: 2000, P: 1500, A: 10, estampa: 'listras', franja: true, cor1: 'comp_tecido_algodao', cor2: 'comp_tecido_la', corDebrum: 'comp_tecido_algodao' } },
    { id: 'redondo200', nome: 'Redondo de 2,00 m', valores: { L: 2000, P: 2000, A: 17, forma: 'oval', estampa: 'liso', cor1: 'comp_tecido_la', corDebrum: 'comp_tecido_la' } },
    { id: 'passadeira240', nome: 'Passadeira 0,66 × 2,40 m', valores: { L: 2400, P: 660, A: 6, estampa: 'moldura', cor1: 'comp_tecido_linho', cor2: 'comp_tecido_blackout', corDebrum: 'comp_tecido_blackout' } },
  ],
  tipoPadrao: 't200x250',
}), corposTapete(), simbolos());

/** Tapete. */
export const TAPETES: Familia[] = [FAMILIA_TAPETE];
