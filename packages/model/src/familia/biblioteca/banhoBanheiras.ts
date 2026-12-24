import type { Familia } from '../tipos.ts';
import type { Ponto3 } from '../tiposCorpo.ts';
import type { DominioLigacao, FluxoLigacao, Ligacao } from '../tiposLigacao.ts';
import type { ClasseIfc } from '../tiposRepresentacao.ts';
import { simboloComMascara } from './mepCorposLoucas.ts';
import { corpo } from './mepCorposComum.ts';
import { bloco, comprimento, contornoOval, nova } from './novosApoio.ts';

/*
 * Banheiras (louça) da Biblioteca: banheira de embutir retangular (cuba com borda sobre a alvenaria) e banheira de apoio oval
 * (autoportante, com pedestais). A cuba é REAL: o casco é um perfil oco e o fundo é uma chapa, então a cavidade aparece no 3D
 * sem depender do corte booleano. O material da louça é `comp_branco` (mesma aparência do `mat_ceramica` antigo, que resolve
 * para ele). Medidas em mm; a frente fica em y = 0 e a PAREDE em y = P, de onde saem as ligações (direção +y).
 * Todos os números são valor típico de mercado (conferir).
 */

const LOUCA = 'comp_branco';
const METAL = 'mat_cromado';
const CLASSE: ClasseIfc = 'IFCSANITARYTERMINAL';

/** Ligação redonda de ponto com o sistema padrão do tubo que chega nela. */
function ligacaoPonto(id: string, nome: string, dominio: DominioLigacao, sistema: string, fluxo: FluxoLigacao, posicao: Ponto3, direcao: Ponto3, diametro: string): Ligacao {
  return { id, nome, dominio, sistema, secao: 'redonda', posicao, direcao, diametro, fluxo };
}

/** Contorno oval (pista de `l` × `p`) como pares de expressão, para a máscara de planta. */
function ovalPlanta(l: string, p: string): [string, string][] {
  const c = contornoOval(l, p);
  return c && c.tipo === 'poligono' ? c.pontos.map(([x, y]) => [x, y] as [string, string]) : [];
}

// ───────────────────────── banheira de embutir retangular ─────────────────────────

/** Banheira de embutir retangular: casco de louça com borda de apoio, cuba interna real, ralo e misturador na parede do fundo. */
export const FAMILIA_BANHEIRA_EMBUTIR: Familia = {
  ...nova({
    id: 'fam_banheira_embutir',
    nome: 'Banheira de embutir retangular',
    categoria: 'loucas',
    disciplina: 'hidrossanitario',
    descricao:
      'Banheira retangular de embutir, em louça: casco com parede de 25 mm, fundo, cuba interna livre e borda de apoio em volta. A parede fica em y = P; a alimentação de água fria e quente sai por ela, e o ralo fica no fundo da cuba, saindo para baixo.',
    hospedagem: 'nivel',
    etiqueta: 'louca',
    parametros: [
      comprimento('L', 'Largura', 750, 650, 900, 10),
      comprimento('P', 'Comprimento', 1700, 1400, 1900, 10),
      comprimento('A', 'Altura da borda', 580, 450, 700, 10),
      comprimento('esp', 'Espessura da louça', 25, 15, 40, 1),
    ],
    pecas: [bloco('nominal', 'Caixa nominal', '0', '0', '0', 'L', 'P', 'A', LOUCA, { detalhe3d: ['grosso'] })],
    tipos: [
      { id: 'padrao', nome: 'Banheira embutir 750 × 1700 (580)', valores: { L: 750, P: 1700, A: 580, esp: 25 } },
      { id: 'grande', nome: 'Banheira embutir 800 × 1800 (600)', valores: { L: 800, P: 1800, A: 600, esp: 25 } },
    ],
    tipoPadrao: 'padrao',
  }),
  corpos: [
    corpo('casco', 'Casco da banheira', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: 'L', altura: 'P', espessura: 'esp', raioCanto: '60' }, comprimento: 'A' }, ['L / 2', 'P / 2', '0'], LOUCA),
    corpo('fundo', 'Fundo da cuba', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'L', altura: 'P', raioCanto: '60' }, comprimento: 'esp' }, ['L / 2', 'P / 2', '0'], LOUCA),
    corpo('borda', 'Borda de apoio', 'tampa', { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: 'L + 30', altura: 'P + 30', espessura: '20', raioCanto: '80' }, comprimento: '12' }, ['L / 2', 'P / 2', 'A - 12'], LOUCA),
    corpo('ralo', 'Ralo', 'conexao', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '60', segmentos: '20' }, comprimento: '4' }, ['L / 2', 'P * 0.2', 'esp'], METAL),
  ],
  corposSubstituemPecas3d: true,
  ligacoes: [
    ligacaoPonto('agua_fria', 'Entrada de água fria', 'agua_fria', 'Água fria', 'entrada', ['L / 2 - 90', 'P', 'A - 120'], ['0', '1', '0'], '20'),
    ligacaoPonto('agua_quente', 'Entrada de água quente', 'agua_quente', 'Água quente', 'entrada', ['L / 2 + 90', 'P', 'A - 120'], ['0', '1', '0'], '22'),
    ligacaoPonto('esgoto', 'Saída de esgoto (ralo)', 'esgoto', 'Esgoto primário', 'saida', ['L / 2', 'P * 0.2', '0'], ['0', '0', '-1'], '40'),
  ],
  simbolos: [
    simboloComMascara(
      [['0', '0'], ['L', '0'], ['L', 'P'], ['0', 'P']],
      [
        { tipo: 'polilinha', pontos: [['esp', 'esp'], ['L - esp', 'esp'], ['L - esp', 'P - esp'], ['esp', 'P - esp']], fechada: true },
        { tipo: 'circulo', centro: ['L / 2', 'P * 0.2'], raio: '30' },
      ],
    ),
  ],
  ifc: { classe: CLASSE },
};

// ───────────────────────── banheira de apoio oval ─────────────────────────

/** Banheira oval autoportante: casco de pista oval com borda, fundo e dois pedestais no piso. */
export const FAMILIA_BANHEIRA_APOIO: Familia = {
  ...nova({
    id: 'fam_banheira_apoio',
    nome: 'Banheira oval de apoio',
    categoria: 'loucas',
    disciplina: 'hidrossanitario',
    descricao:
      'Banheira oval autoportante (de apoio), em louça: casco em pista oval com borda, fundo e dois pedestais no piso. Fica afastada da parede; o misturador de piso e a alimentação saem logo atrás da borda (y = P) e o ralo fica no centro, saindo para baixo.',
    hospedagem: 'nivel',
    etiqueta: 'louca',
    parametros: [
      comprimento('L', 'Largura', 800, 650, 1000, 10),
      comprimento('P', 'Comprimento', 1700, 1500, 1900, 10),
      comprimento('A', 'Altura da borda', 600, 500, 700, 10),
      comprimento('esp', 'Espessura da louça', 12, 8, 25, 1),
      comprimento('hPe', 'Altura dos pedestais', 150, 60, 250, 5),
    ],
    pecas: [bloco('nominal', 'Caixa nominal', '0', '0', '0', 'L', 'P', 'A', LOUCA, { detalhe3d: ['grosso'] })],
    tipos: [
      { id: 'padrao', nome: 'Banheira oval 800 × 1700 (600)', valores: { L: 800, P: 1700, A: 600, esp: 12, hPe: 150 } },
      { id: 'grande', nome: 'Banheira oval 900 × 1800 (620)', valores: { L: 900, P: 1800, A: 620, esp: 12, hPe: 150 } },
    ],
    tipoPadrao: 'padrao',
  }),
  corpos: [
    corpo('casco', 'Casco oval', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: 'L', altura: 'P', espessura: 'esp', raioCanto: 'L / 2' }, comprimento: 'A - hPe' }, ['L / 2', 'P / 2', 'hPe'], LOUCA),
    corpo('fundo', 'Fundo da cuba', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'L', altura: 'P', raioCanto: 'L / 2' }, comprimento: 'esp' }, ['L / 2', 'P / 2', 'hPe'], LOUCA),
    corpo('borda', 'Borda superior', 'tampa', { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: 'L + 12', altura: 'P + 12', espessura: '6', raioCanto: '(L + 12) / 2' }, comprimento: '6' }, ['L / 2', 'P / 2', 'A - 6'], LOUCA),
    corpo('pedestalA', 'Pedestal da frente', 'generico', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: 'L * 0.2', segmentos: '24' }, comprimento: 'hPe' }, ['L / 2', 'P * 0.22', '0'], LOUCA),
    corpo('pedestalB', 'Pedestal do fundo', 'generico', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: 'L * 0.2', segmentos: '24' }, comprimento: 'hPe' }, ['L / 2', 'P * 0.78', '0'], LOUCA),
    corpo('ralo', 'Ralo', 'conexao', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '60', segmentos: '20' }, comprimento: '4' }, ['L / 2', 'P / 2', 'hPe + esp'], METAL),
  ],
  corposSubstituemPecas3d: true,
  ligacoes: [
    ligacaoPonto('agua_fria', 'Misturador de piso: água fria', 'agua_fria', 'Água fria', 'entrada', ['L / 2 - 60', 'P + 20', '40'], ['0', '1', '0'], '20'),
    ligacaoPonto('agua_quente', 'Misturador de piso: água quente', 'agua_quente', 'Água quente', 'entrada', ['L / 2 + 60', 'P + 20', '40'], ['0', '1', '0'], '22'),
    ligacaoPonto('esgoto', 'Saída de esgoto (ralo)', 'esgoto', 'Esgoto primário', 'saida', ['L / 2', 'P / 2', '0'], ['0', '0', '-1'], '40'),
  ],
  simbolos: [
    simboloComMascara(ovalPlanta('L', 'P'), [
      { tipo: 'polilinha', pontos: ovalPlanta('L - 2 * esp', 'P - 2 * esp').map(([x, y]) => [`${x} + esp`, `${y} + esp`] as [string, string]), fechada: true },
      { tipo: 'circulo', centro: ['L / 2', 'P / 2'], raio: '30' },
    ]),
  ],
  ifc: { classe: CLASSE },
};

/** Banheiras da Biblioteca (ficha 0.2.9), na ordem da galeria. */
export const BANHEIRAS: Familia[] = [FAMILIA_BANHEIRA_EMBUTIR, FAMILIA_BANHEIRA_APOIO];
