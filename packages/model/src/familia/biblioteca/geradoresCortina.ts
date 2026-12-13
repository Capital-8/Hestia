import type { Familia, Parametro, Peca } from '../tipos.ts';
import type { Corpo } from '../tiposCorpo.ts';
import { bloco, nova } from './novosApoio.ts';
import { caixa } from './geradoresFormas.ts';
import { alca, calc, comCorposNo3d, medida, numero, opcao } from './geradoresApoio.ts';

/*
 * Gerador de CORTINA (0.2.9), pendurada em trilho ou varão, aberta, meio aberta ou fechada, de um ou dos dois lados.
 * As pregas seguem a regra do módulo de tecido (`tecido.ts`): o comprimento de pano (largura a cobrir × franzido) é constante,
 * então ao abrir a cortina o mesmo pano se junta numa pilha menor e as pregas ficam mais fundas (amplitude calculada pela
 * relação entre o pano por prega e a largura por prega). A barra desce até o piso ou fica sobre o peitoril.
 * Medidas em mm. Material do catálogo atual de acabamentos (`ACABAMENTOS_MOVEIS`); os ids de tecido próprios (voil, linho,
 * blackout) virão do catálogo único (feat/materiais-unicos-029): até lá, a cor vem do parâmetro `acab`. O voil é marcado
 * como translúcido no parâmetro `tipo` (o render translúcido fica para depois).
 */

const TIPOS: ReadonlyArray<readonly [string, string]> = [['voil', 'Voil (translúcida)'], ['linho', 'Linho'], ['blackout', 'Blackout (blecaute)']];
const LADOS: ReadonlyArray<readonly [string, string]> = [['dois', 'Duas folhas'], ['esquerda', 'Só esquerda'], ['direita', 'Só direita']];
const SUPORTES: ReadonlyArray<readonly [string, string]> = [['trilho', 'Trilho'], ['varao', 'Varão']];
const BARRAS: ReadonlyArray<readonly [string, string]> = [['piso', 'Até o piso'], ['peitoril', 'Até o peitoril']];
const TECIDOS: ReadonlyArray<readonly [string, string]> = [
  ['comp_offwhite', 'Branco gelo'],
  ['comp_tecido_linho', 'Linho'],
  ['comp_sage', 'Verde sálvia'],
  ['comp_grafite', 'Grafite'],
  ['comp_branco', 'Branco'],
];
const PREGAS = 10;
const PASSOS = 12;

function parametros(): Parametro[] {
  return [
    medida('L', 'Largura da janela', 1400, 400, 4000),
    medida('A', 'Altura do trilho (do piso)', 2500, 1200, 3500),
    medida('P', 'Afastamento da parede', 90, 40, 250, 5),
    medida('transp', 'Transpasse de cada lado', 150, 0, 400, 10),
    opcao('tipo', 'Tipo de cortina', 'voil', TIPOS),
    opcao('lados', 'Folhas', 'dois', LADOS),
    opcao('suporte', 'Suporte', 'trilho', SUPORTES),
    opcao('barra', 'Barra', 'piso', BARRAS),
    medida('hPeit', 'Altura do peitoril', 900, 300, 1400),
    opcao('acab', 'Cor do tecido', 'comp_offwhite', TECIDOS),
    numero('abertura', 'Abertura (0 fechada, 1 aberta)', 0.5, 0, 1, 0.05),
    numero('franzido', 'Franzido (pano por vão)', 2.2, 1.2, 3.5, 0.1),
    calc('W', 'Largura do suporte', 'L + 2 * transp'),
    calc('dois', 'Número de folhas', 'lados == "dois" ? 2 : 1'),
    calc('wFecha', 'Largura de cada folha fechada', 'dois == 2 ? W / 2 + 20 : W'),
    calc('wPilha', 'Pilha da folha toda aberta', 'wFecha * 0.18'),
    calc('wP', 'Largura da folha agora', 'wPilha + (wFecha - wPilha) * (1 - abertura)'),
    calc('pano', 'Comprimento de pano por folha', 'wFecha * franzido'),
    calc('porPrega', 'Largura por prega', `wP / ${PREGAS}`),
    calc('panoPrega', 'Pano por prega', `pano / ${PREGAS}`),
    calc('amp', 'Profundidade da prega', `min(90, sqrt(max(0, panoPrega * panoPrega - porPrega * porPrega)) / 4)`),
    calc('zBarra', 'Cota da barra', 'barra == "piso" ? 15 : hPeit + 25'),
    calc('zTopo', 'Topo do pano', 'A + 10'),
    calc('hPano', 'Altura do pano', 'zTopo - zBarra'),
    calc('yC', 'Plano do pano', 'P / 2'),
  ];
}

/** Contorno em planta de uma folha: face de trás ondulada e a de frente, 3 mm à frente, em pontos de polígono. */
function contornoFolha(direita: boolean): Array<[string, string]> {
  const n = PREGAS * PASSOS;
  const x = (s: number): string => (direita ? `W - wP + wP * ${s}` : `wP * ${s}`);
  const y = (s: number, d: number): string => `amp * sin(${360 * PREGAS * s}) - ${d}`;
  const tras: Array<[string, string]> = [];
  const frente: Array<[string, string]> = [];
  for (let k = 0; k <= n; k++) {
    const s = Math.round((k / n) * 1e6) / 1e6;
    tras.push([x(s), y(s, 0)]);
    frente.unshift([x(s), y(s, 3)]);
  }
  return [...tras, ...frente];
}

function corpos(): Corpo[] {
  const folha = (id: string, nome: string, direita: boolean, q: string): Corpo => ({
    id, nome, papel: 'corpo',
    forma: { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: contornoFolha(direita) }, comprimento: 'hPano' },
    quadro: { origem: ['0', 'yC + 40', 'zBarra'] }, material: 'acab', quando: q,
  });
  return [
    folha('folhaEsq', 'Folha esquerda', false, 'lados != "direita"'),
    folha('folhaDir', 'Folha direita', true, 'lados != "esquerda"'),
    caixa('trilhoCorpo', 'Trilho', 'W / 2', 'yC + 40', 'A + 10', 'W', '34', '24', '4', '2', 'comp_aluminio', { quando: 'suporte == "trilho"' }),
    {
      id: 'varaoCorpo', nome: 'Varão', papel: 'corpo',
      forma: { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '28', segmentos: '24' }, comprimento: 'W + 80', arredondarArestas: '3' },
      quadro: { origem: ['-40', 'yC + 40', 'A + 14'], rotacao: ['0', '90', '0'] }, material: 'comp_aluminio', quando: 'suporte == "varao"',
    },
    caixa('suporteE', 'Suporte esquerdo do varão', '-30', 'yC + 40 - ((yC + 40) - 0) / 2', 'A - 6', '30', 'yC + 40', '40', '4', '2', 'comp_aluminio', { quando: 'suporte == "varao"' }),
    caixa('suporteD', 'Suporte direito do varão', 'W + 30', 'yC + 40 - ((yC + 40) - 0) / 2', 'A - 6', '30', 'yC + 40', '40', '4', '2', 'comp_aluminio', { quando: 'suporte == "varao"' }),
  ];
}

function pecas(): Peca[] {
  return [
    bloco('suporte', 'Trilho ou varão', '0', 'yC + 23', 'A + 10', 'W', '34', '24', 'comp_aluminio'),
    bloco('panoE', 'Folha esquerda (pano)', '0', 'yC + 38', 'zBarra', 'wP', '12', 'hPano', 'acab', { quando: 'lados != "direita"' }),
    bloco('panoD', 'Folha direita (pano)', 'W - wP', 'yC + 38', 'zBarra', 'wP', '12', 'hPano', 'acab', { quando: 'lados != "esquerda"' }),
  ];
}

export const FAMILIA_GERADOR_CORTINA: Familia = comCorposNo3d(nova({
  id: 'fam_gerador_cortina',
  nome: 'Cortina (gerador)',
  categoria: 'mobiliario',
  hospedagem: 'parede',
  descricao: 'Cortina pendurada em trilho ou varão, de uma ou duas folhas, aberta, meio aberta ou fechada (abertura de 0 a 1), com pregas calculadas pelo módulo de tecido (pano constante: abrindo, as pregas ficam mais fundas), barra até o piso ou o peitoril e largura da janela mais transpasse. Voil é translúcido.',
  parametros: parametros(),
  pecas: pecas(),
  corpos: corpos(),
  alcas: [alca('alcaAbertura', 'abertura', ['W / 2', 'yC + 40', 'zBarra + hPano * 0.6'], 'x', 0.7, { sentido: -1, passo: 0.05 })],
  ferragens: [{ id: 'gancho', nome: 'Gancho de cortina', quantidade: '20' }],
  tipos: [
    { id: 'voil_aberta', nome: 'Voil meio aberta (duas folhas)', valores: { abertura: 0.5 } },
    { id: 'voil_fechada', nome: 'Voil fechada', valores: { abertura: 0 } },
    { id: 'linho_aberta', nome: 'Linho aberta (varão)', valores: { tipo: 'linho', acab: 'comp_tecido_linho', suporte: 'varao', abertura: 0.9, franzido: 2.4 } },
    { id: 'blackout_fechada', nome: 'Blackout fechada', valores: { tipo: 'blackout', acab: 'comp_grafite', abertura: 0, franzido: 2 } },
    { id: 'linho_peitoril', nome: 'Linho até o peitoril, uma folha', valores: { tipo: 'linho', acab: 'comp_tecido_linho', barra: 'peitoril', lados: 'esquerda', abertura: 0.3, A: 1500 } },
  ],
  tipoPadrao: 'voil_aberta',
}));

export const GERADORES_CORTINA: Familia[] = [FAMILIA_GERADOR_CORTINA];
