import { FAMILIA_FORMATO, FAMILIA_VERSAO, type Familia, type Parametro, type Peca } from '../tipos.ts';
import { conectoresDe } from './conectores.ts';
import { chapaCorpo, comprimento, derivado, FITA } from './dormitorioApoio.ts';
import { caixaDeGaveta, deitada, emPe, frente, FRENTE_Z, lateral, QUATRO_BORDAS } from './marcenariaKit.ts';
import { cabeNaChapa, chapaDeFundo, emDuasPartes, emendaEm, emendas, furoPassaFio, modulosDoRack, passaFio, rackDeParede, ripas, sarrafosDeParede, wModulo, xModulo } from './marcenariaPainelPecas.ts';
import { enumerado, material } from './novosApoio.ts';

/*
 * Painel de TV em dois modelos.
 *
 * `ripado` (padrão): rack embaixo e painel em cima. Da parede para a frente, o painel tem sarrafos de pinus de 20 mm, chapa de fundo
 * do corpo e, colados nela, ripas de MDF 18 mm dos dois lados e a placa lisa de MDF 18 mm no meio, com passa-fio. O rack vai preso na
 * parede por travessa: gavetas na largura toda ou, na opção `nicho`, gavetas nos lados e nicho com prateleira no meio. A frente é da
 * cor das ripas e para 22 mm abaixo do tampo: o vão serve de pega. Com profundidade em que não cabe gaveta (caixa
 * de menos de 200 mm), a frente vira porta basculante. A altura do rack acompanha a do conjunto, de 220 a 350 mm.
 *
 * `nichos`: a estante antiga, com fundo, base, topo, laterais, duas divisórias e prateleiras formando nove nichos.
 *
 * Largura da placa para TV de até 1,22 m (55 polegadas) no painel de 1,80 m. Montagem por prática de marcenaria (estimativa),
 * a validar com o marceneiro. Medidas em mm.
 */

const PARAMETROS: Parametro[] = [
  comprimento('L', 'Largura do painel', 1800, 800, 3200, 10),
  comprimento('A', 'Altura', 1200, 600, 2700, 10),
  comprimento('P', 'Profundidade', 300, 200, 600, 10),
  chapaCorpo('mdf18'),
  enumerado('modelo', 'Modelo', 'ripado', [['ripado', 'Painel ripado com rack'], ['nichos', 'Estante de nichos']], 'tipo'),
  enumerado('apoio', 'Apoio do rack', 'suspenso', [['suspenso', 'Suspenso na parede'], ['piso', 'No piso, com rodapé']], 'tipo'),
  enumerado('meioRack', 'Meio do rack', 'gaveta', [['gaveta', 'Gavetas na largura toda'], ['nicho', 'Nicho aberto com prateleira']], 'tipo'),
  comprimento('largRipa', 'Largura da ripa', 30, 20, 80, 5, 'tipo'),
  comprimento('vaoRipa', 'Vão entre ripas', 15, 10, 40, 5, 'tipo'),
  material('materialRipa', 'Material das ripas', 'comp_carvalho'),
  material('materialLisa', 'Material da placa lisa', 'comp_offwhite'),
  derivado('esp', 'Espessura do corpo', 'corpo.esp'),
  derivado('comRack', 'Painel com rack (1) ou estante (0)', 'modelo == "ripado" ? 1 : 0'),
  // Estante de nichos.
  derivado('zInt', 'Topo da base', 'esp'),
  derivado('zTop', 'Base do topo', 'A - esp'),
  derivado('colW', 'Largura de cada nicho da estante', '(L - 4 * esp) / 3'),
  derivado('zPrat1', 'Prateleira baixa', 'zInt + (zTop - zInt) / 3'),
  derivado('zPrat2', 'Prateleira alta', 'zInt + 2 * (zTop - zInt) / 3'),
  // Painel com rack.
  derivado('zRack', 'Cota da base do rack', 'apoio == "piso" ? 60 : 0'),
  derivado('hRack', 'Topo do rack', 'zRack + clamp(floor(A * 0.027) * 10, 220, 350)'),
  ...modulosDoRack('L < 1200 ? 2 : (L <= 2100 ? 3 : (L <= 2700 ? 4 : 5))'),
  derivado('nGav', 'Número de gavetas', 'meioRack == "gaveta" ? nMod : (nMod == 2 ? 1 : (nMod == 5 ? 4 : 2))'),
  derivado('nEsq', 'Gavetas à esquerda', 'ceil(nGav / 2)'),
  derivado('hInt', 'Altura interna do rack', 'hRack - zRack - 2 * esp'),
  derivado('hGav', 'Altura da frente da gaveta', 'hInt - 25'),
  derivado('pCx', 'Profundidade da caixa da gaveta', 'floor((P - esp - 32) / 50) * 50'),
  derivado('hPainel', 'Altura do painel acima do rack', 'A - hRack'),
  derivado('yFundo', 'Face da frente do fundo do painel', 'P - 20 - esp'),
  derivado('passo', 'Passo das ripas', 'largRipa + vaoRipa'),
  derivado('nLado', 'Ripas de cada lado', 'max(1, round(L * 0.15 / passo), ceil((L - 1700) / (2 * passo)))'),
  derivado('wLisa', 'Largura da placa lisa', 'L - 2 * nLado * passo'),
  derivado('hChapa', 'Altura da chapa de fundo', 'comRack == 1 ? hPainel : A'),
  ...emendas('L', 'hChapa'),
  derivado('xCabo', 'Eixo do canal dos cabos', 'nCol == 1 ? L / 2 : L / 2 - 80'),
  derivado('zCabo', 'Cota do passa-fio da TV', 'hRack + round(hPainel * 0.45)'),
];

/** Pelo derivado, e não por `modelo`, porque as escolhas por clique trocariam o grupo das ferragens. */
const RIPADO = 'comRack == 1';
const NICHOS = 'comRack == 0';
const so = (cond: string, pecas: Peca[]): Peca[] => pecas.map((p) => ({ ...p, quando: p.quando === undefined ? cond : `${cond} && (${p.quando})` }));

/** Módulo da gaveta `i` (as da esquerda primeiro, depois as da direita) e do nicho `i`. */
const K_GAV = '(i <= nEsq ? i : nMod - nGav + i)';
const K_NICHO = 'i + nEsq';
const FRENTE = [`${xModulo(K_GAV)} + 3`, '0', 'zRack + esp + 3', `${wModulo(K_GAV)} - 6`, 'hGav'] as const;
/** Furo do passa-fio no fundo do rack, no meio de cada nicho aberto. */
const furoNicho = (k: number): NonNullable<Peca['usinagens']>[number] => ({
  ...furoPassaFio(`furoNicho${k}`, `${xModulo(`${k} + nEsq`)} + (${wModulo(`${k} + nEsq`)}) / 2 - esp`, '90'), quando: `nMod - nGav >= ${k}`,
});
const RIPA = { nome: 'Ripa vertical', sentido: 'vertical', total: 'nLado', lotes: 1, passo: 'passo', largura: 'largRipa', y: 'yFundo - 18', prof: '18', de: 'hRack', comp: 'hPainel', material: 'materialRipa', secoes: [18] } as const;

const PAINEL_COM_RACK: Peca[] = [
  ...chapaDeFundo({
    id: 'painelBase', nome: 'Fundo do painel', papel: 'painel', y: 'yFundo', z: 'hRack', larg: 'L', alt: 'hPainel', esp: 'esp', chapa: 'corpo', material: 'corpo', xEmenda: 'L / 2', zEmenda: 'hPainel / 2',
    usinagens: [furoPassaFio('furoCabo', 'xCabo', 'zCabo - hRack')],
  }),
  ...sarrafosDeParede({ id: 'sarrafo', nome: 'Sarrafo de fixação na parede', y: 'P - 20', esp: '20', z: 'hRack', alt: 'hPainel', canal: 'xCabo' }),
  ...ripas({ ...RIPA, id: 'ripaEsq', inicio: '0' }),
  ...ripas({ ...RIPA, id: 'ripaDir', inicio: 'L - nLado * passo + vaoRipa' }),
  {
    id: 'placaTv', nome: 'Placa lisa da TV', papel: 'painel', eixo: 'y', origem: ['nLado * passo', 'yFundo - 18', 'hRack'], tamanho: ['wLisa', 'hPainel'], espessura: '18', material: 'materialLisa', chapa: 'mdf18', fita: QUATRO_BORDAS, veio: 'a',
    usinagens: [furoPassaFio('furoTv', 'xCabo - nLado * passo', 'zCabo - hRack')], quando: cabeNaChapa('wLisa', 'hPainel'),
  },
  {
    id: 'placaTvMeia', nome: 'Placa lisa da TV, metade', papel: 'painel', eixo: 'y', origem: ['nLado * passo', 'yFundo - 18', 'hRack + (i - 1) * hPainel / 2'], tamanho: ['wLisa', 'hPainel / 2'], espessura: '18', material: 'materialLisa', chapa: 'mdf18',
    fita: QUATRO_BORDAS, veio: 'a', repetir: '2', quando: `!(${cabeNaChapa('wLisa', 'hPainel')})`,
  },
  passaFio('passaFioTv', 'Passa-fio atrás da TV', 'y', 'xCabo', 'zCabo', 'yFundo - 18'),
  ...rackDeParede({ z: '0', zBase: 'zRack', zTopo: 'hRack', balanco: '0', materialTampo: 'corpo', papelTampo: 'topo', canal: 'xCabo', usinagensFundo: [furoNicho(1), furoNicho(2)] }),
  ...emDuasPartes(emPe('rodapeRack', 'Rodapé recuado do rack', 'rodape', 'esp', '40', '0', 'L - 2 * esp', 'zRack', { quando: 'zRack > 0' }), 'xJunta'),
  frente('frenteGav', 'Frente da gaveta', 'frente_gaveta', ...FRENTE, { material: 'materialRipa', repetir: 'nGav', quando: 'pCx >= 200' }),
  frente('portaBasc', 'Porta basculante', 'porta', ...FRENTE, { material: 'materialRipa', veio: 'a', repetir: 'nGav', quando: 'pCx < 200' }),
  ...caixaDeGaveta({ id: 'gav', nome: 'Gaveta', x: xModulo(K_GAV), vao: wModulo(K_GAV), y: '18', prof: 'pCx', z: 'zRack + esp + 9', alt: 'hInt - 50' }, { repetir: 'nGav', quando: 'pCx >= 200' }),
  deitada('pratNicho', 'Prateleira do aparelho', 'prateleira', `${xModulo(K_NICHO)} + 1`, '20', 'zRack + esp + round((hInt - esp) * 0.5)', `${wModulo(K_NICHO)} - 2`, 'P - esp - 66', { repetir: 'nMod - nGav', quando: 'nMod > nGav && hInt >= 200' }),
  passaFio('passaFioNicho', 'Passa-fio do nicho', 'y', `${xModulo(K_NICHO)} + (${wModulo(K_NICHO)}) / 2`, 'zRack + esp + 90', 'P - esp - 6', { repetir: 'nMod - nGav', quando: 'nMod > nGav' }),
];

const estante = (id: string, nome: string, z: string): Peca =>
  deitada(id, nome, 'prateleira', 'esp + (i - 1) * (colW + esp) + 1', '0', z, 'colW - 2', 'P - esp', { repetir: '3' });

/** Eixo da segunda divisória da estante, onde caem as emendas. */
const EIXO_DIV2 = '2.5 * esp + 2 * colW';
const ESTANTE_DE_NICHOS: Peca[] = [
  ...chapaDeFundo({ id: 'painelTras', nome: 'Painel traseiro', papel: 'painel', y: 'P - esp', z: '0', larg: 'L', alt: 'A', esp: 'esp', chapa: 'corpo', material: 'corpo', xEmenda: emendaEm(EIXO_DIV2, 'L'), zEmenda: 'A / 2' }),
  ...emDuasPartes(deitada('base', 'Base', 'base', '0', '0', '0', 'L', 'P - esp', { fita: { ...FRENTE_Z, l: FITA, o: FITA } }), EIXO_DIV2),
  ...emDuasPartes(deitada('topo', 'Topo', 'topo', '0', '0', 'A - esp', 'L', 'P - esp', { fita: { ...FRENTE_Z, l: FITA, o: FITA } }), EIXO_DIV2),
  lateral('latE', 'Lateral esquerda', '0', '0', 'esp', 'P - esp', 'A - 2 * esp'),
  lateral('latD', 'Lateral direita', 'L - esp', '0', 'esp', 'P - esp', 'A - 2 * esp'),
  lateral('div1', 'Divisória 1', 'esp + colW', '0', 'esp', 'P - esp', 'A - 2 * esp', { papel: 'divisoria' }),
  lateral('div2', 'Divisória 2', 'esp + 2 * colW + esp', '0', 'esp', 'P - esp', 'A - 2 * esp', { papel: 'divisoria' }),
  estante('pratBaixa', 'Prateleira baixa', 'zPrat1'),
  estante('pratAlta', 'Prateleira alta', 'zPrat2'),
];

export const FAMILIA_PAINEL_TV: Familia = {
  formato: FAMILIA_FORMATO,
  versao: FAMILIA_VERSAO,
  id: 'fam_painel_tv',
  nome: 'Painel de TV',
  categoria: 'mobiliario',
  descricao: 'Painel de TV ripado com placa lisa no meio, passa-fio e rack embaixo com gavetas (ou nicho no meio), tudo preso na parede. O modelo "nichos" traz a estante de nove nichos.',
  unidade: 'mm',
  hospedagem: 'parede',
  origem: 'canto',
  parametros: PARAMETROS,
  planos: [
    { id: 'pEsq', nome: 'Esquerda', eixo: 'x', posicao: '0' },
    { id: 'pDir', nome: 'Direita', eixo: 'x', posicao: 'L' },
    { id: 'pFrente', nome: 'Frente', eixo: 'y', posicao: '0' },
  ],
  pecas: [...so(RIPADO, PAINEL_COM_RACK), ...so(NICHOS, ESTANTE_DE_NICHOS)],
  aninhados: [],
  ferragens: [
    { id: 'minifix', nome: 'Parafuso minifix', quantidade: `${NICHOS} ? 12 : 8 + (nMod - 1) * 4` },
    { id: 'pino', nome: 'Pino de prateleira', quantidade: `${NICHOS} ? 24 : (hInt >= 200 ? 4 * (nMod - nGav) : 0)` },
    { id: 'corredica', nome: 'Corrediça telescópica (par)', quantidade: 'nGav', quando: `${RIPADO} && pCx >= 200` },
    { id: 'dobradica', nome: 'Dobradiça da porta basculante', quantidade: 'nGav * 2', quando: `${RIPADO} && pCx < 200` },
  ],
  conectores: conectoresDe('painel'),
  tipos: [
    { id: 'tv1800', nome: 'Painel 1,80 m', valores: { L: 1800 } },
    { id: 'tv2000', nome: 'Painel 2,00 m', valores: { L: 2000 } },
    { id: 'tv2400', nome: 'Painel 2,40 m', valores: { L: 2400 } },
  ],
  tipoPadrao: 'tv1800',
};
