import type { Familia, Parametro } from '../tipos.ts';
import type { Simbolo2D } from '../tiposRepresentacao.ts';
import { BRANCO, comForma, FUME, GRAFITE } from './eletroFormas.ts';
import { areaSuave, linha, retanguloSuave, simboloPlantaMovel } from './moveisSimbolos.ts';
import { bloco, comprimento, derivado, enumerado, nova } from './novosApoio.ts';
import { corposPurificador } from './purificadorAguaCorpos.ts';

/*
 * Purificador de água compacto, de bancada ou de parede, ligado à rede por mangueira de 1/4".
 *
 * Referências (linha compacta da Electrolux, três frentes diferentes sobre o mesmo gabinete):
 * - PE12 (Pure 4x), frente de toque com o refil à vista: 350 × 160 × 420 mm, 90 W, mangueira de 1/4", 4,3 kg (manual do fabricante).
 * - PE15 (Efficient), duas teclas e visor do refil: 360 × 178 × 422 mm (lojas); a potência não consta e fica 0.
 * - PN10 (Efficient natural), registro giratório, sem refrigeração e sem tomada (usa pilha): 330 × 144 × 209 mm (lojas).
 * São estimativas pelas fotos e pelos desenhos do manual: divisão da profundidade entre gabinete, cabeça e bandeja, alturas da cabeça
 * e do nicho, raios, furos da grade, posição da entrada de água, do dreno e do cabo no canal de trás, ganchos de parede.
 *
 * A frente da bandeja fica em y = 0 e a traseira em y = P. `hInst` é a altura da base: o tampo da bancada ou a cota na parede.
 */

const CINZA_MEDIO = 'comp_cinza_medidor';
const CHUMBO = 'comp_pvc_cinza';

const cor = (id: string, nome: string, padrao: string, opcoes: ReadonlyArray<readonly [string, string]>): Parametro => enumerado(id, nome, padrao, opcoes);
/** Medida que muda com a frente do aparelho. */
const porModelo = (toque: string, teclas: string, registro: string): string => `modelo == "toque" ? ${toque} : (modelo == "teclas" ? ${teclas} : ${registro})`;

const DERIVADOS: Parametro[] = [
  derivado('yC', 'Frente do gabinete (avanço da bandeja)', 'min(138, P * 0.44)'),
  derivado('yS', 'Junta do painel frontal', 'yC + min(46, (P - yC) * 0.42)'),
  derivado('rF', 'Raio das quinas da frente', 'min(L * 0.15, (yS - yC) * 0.62)'),
  derivado('canal', 'Fundo do canal traseiro', 'min(22, (P - yC) * 0.18)'),
  derivado('lCab', 'Largura da cabeça', `L * (${porModelo('0.5', '0.8', '0.66')})`),
  derivado('aCab', 'Avanço da cabeça', 'yC * 0.44'),
  derivado('zNariz', 'Altura da ponta do painel', `A * (${porModelo('0.905', '0.79', '0.875')})`),
  derivado('zGola', 'Altura da base da cabeça', `A * (${porModelo('0.825', '0.715', '0.8')})`),
  derivado('topoP', 'Altura da borda de cima do painel', `A - (${porModelo('5', '5', '10.5')})`),
  derivado('incl', 'Inclinação do painel (graus)', 'atan((topoP - zNariz) / aCab)'),
  derivado('compPainel', 'Comprimento do painel', 'sqrt(pow(topoP - zNariz, 2) + pow(aCab, 2))'),
  derivado('yP', 'Centro do painel: profundidade', 'yC - aCab / 2 + 3'),
  derivado('zP', 'Centro do painel: altura', '(topoP + zNariz) / 2'),
  derivado('rE', 'Raio das quinas do painel', 'min(18, compPainel * 0.35)'),
  derivado('dBotao', 'Diâmetro do registro', 'min(lCab * 0.41, compPainel * 0.7, 42)'),
  derivado('dRefil', 'Diâmetro do refil', 'min(61, L * 0.38)'),
  derivado('yRefil', 'Eixo do refil', 'yC + dRefil / 2 - 1'),
  derivado('zNicho', 'Base do nicho do refil', 'A * 0.41'),
  derivado('dBica', 'Diâmetro da bica', 'min(20, lCab * 0.2)'),
  derivado('yBica', 'Eixo da bica', 'yC - aCab * 0.6'),
  derivado('zBica', 'Altura da saída de água', 'zNariz - A * 0.07'),
  derivado('altBica', 'Comprimento da bica', 'A * 0.07'),
  derivado('rB', 'Raio das quinas da bandeja', 'min(20, yC * 0.16)'),
  derivado('passoFuro', 'Passo dos furos da grade', 'L * 0.06'),
  derivado('xAgua', 'Entrada de água: posição na largura', 'L * 0.62'),
];

const planta = (): Simbolo2D => simboloPlantaMovel(retanguloSuave('0', 'yC', 'L', 'P - yC', '18'), [
  areaSuave('2', '0', 'L - 4', 'yC', '14'),
  areaSuave('L / 2 - lCab / 2', 'yC - aCab', 'lCab', 'aCab', '8'),
  { tipo: 'circulo', centro: ['L / 2', 'yBica'], raio: 'dBica / 2' },
  linha('L * 0.12', 'yS', 'L * 0.88', 'yS'),
]);

export const FAMILIA_PURIFICADOR_AGUA: Familia = {
  ...comForma(nova({
    id: 'fam_purificador_agua',
    nome: 'Purificador de água',
    categoria: 'equipamento',
    disciplina: 'hidrossanitario',
    ifc: { classe: 'IFCELECTRICAPPLIANCE', tipoPredefinido: 'USERDEFINED' },
    descricao: 'Purificador de água compacto, de bancada ou de parede, com painel de comando, bica, refil, tampa e bandeja de gotejamento com grade. Três frentes: toque e teclas, que gelam a água e pedem tomada, e registro giratório, só com água natural e sem tomada. Entrada de água fria por mangueira de 1/4" atrás. Deixar 5 cm livres de cada lado, 10 cm atrás e 22 cm em cima.',
    conectores: [],
    parametros: [
      comprimento('L', 'Largura', 160, 130, 260),
      comprimento('A', 'Altura', 350, 300, 450),
      comprimento('P', 'Profundidade com a bandeja', 420, 200, 480),
      comprimento('hInst', 'Altura da base (tampo da bancada ou cota na parede)', 900, 0, 1600, 10),
      enumerado('montagem', 'Montagem', 'bancada', [['bancada', 'Sobre a bancada'], ['parede', 'Na parede, com ganchos']]),
      enumerado('modelo', 'Frente', 'toque', [['toque', 'Toque, com refil à vista (gela)'], ['teclas', 'Duas teclas e visor do refil (gela)'], ['registro', 'Registro giratório (água natural)']], 'tipo'),
      cor('acab', 'Cor', BRANCO, [[BRANCO, 'Branco'], [GRAFITE, 'Preto'], [CHUMBO, 'Cinza']]),
      cor('corGrade', 'Cor da grade, da bica e dos detalhes', CINZA_MEDIO, [[CINZA_MEDIO, 'Cinza'], [GRAFITE, 'Preto'], [BRANCO, 'Branco']]),
      cor('corVisor', 'Cor do visor do refil', 'comp_pvc_azul', [['comp_pvc_azul', 'Azul'], [CHUMBO, 'Cinza'], [FUME, 'Vidro fumê']]),
      { id: 'potencia', nome: 'Potência (W; 0 = não informada)', tipo: 'numero', escopo: 'tipo', padrao: 90, min: 0, max: 1000, passo: 1, grupo: 'Desempenho' },
      ...DERIVADOS,
    ],
    pecas: [bloco('nominal', 'Caixa nominal', '0', '0', 'hInst', 'L', 'P', 'A', 'mat_eletro', { detalhe3d: ['grosso'] })],
    tipos: [
      { id: 'toqueBranco', nome: 'Gelada, toque, branco (160 × 350 × 420)', valores: { L: 160, A: 350, P: 420, modelo: 'toque', acab: BRANCO, corGrade: CINZA_MEDIO, potencia: 90 } },
      { id: 'toquePreto', nome: 'Gelada, toque, preto (160 × 350 × 420)', valores: { L: 160, A: 350, P: 420, modelo: 'toque', acab: GRAFITE, corGrade: GRAFITE, potencia: 90 } },
      { id: 'teclasPreto', nome: 'Gelada, teclas, preto (178 × 360 × 422)', valores: { L: 178, A: 360, P: 422, modelo: 'teclas', acab: GRAFITE, corGrade: GRAFITE, corVisor: CHUMBO, potencia: 0 } },
      { id: 'teclasBranco', nome: 'Gelada, teclas, branco (178 × 360 × 422)', valores: { L: 178, A: 360, P: 422, modelo: 'teclas', acab: BRANCO, corGrade: CINZA_MEDIO, corVisor: CHUMBO, potencia: 0 } },
      { id: 'naturalCinza', nome: 'Natural, registro, cinza (144 × 330 × 209)', valores: { L: 144, A: 330, P: 209, modelo: 'registro', acab: CHUMBO, corGrade: GRAFITE, potencia: 0 } },
      { id: 'naturalBranco', nome: 'Natural, registro, branco (144 × 330 × 209)', valores: { L: 144, A: 330, P: 209, modelo: 'registro', acab: BRANCO, corGrade: CINZA_MEDIO, potencia: 0 } },
    ],
    tipoPadrao: 'toqueBranco',
  }), corposPurificador(), [planta()]),
  ligacoes: [
    { id: 'agua_fria', nome: 'Entrada de água fria (mangueira 1/4")', dominio: 'agua_fria', sistema: 'Água fria', secao: 'redonda', posicao: ['xAgua', 'P', 'hInst + 34'], direcao: ['0', '1', '0'], diametro: '6.35', fluxo: 'entrada', flexivel: true },
  ],
};

export const PURIFICADORES_AGUA: Familia[] = [FAMILIA_PURIFICADOR_AGUA];
