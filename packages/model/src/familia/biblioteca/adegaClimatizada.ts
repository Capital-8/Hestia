import type { Familia } from '../tipos.ts';
import { bloco, chapa, chapaZ, comprimento, derivado, FITA_PVC, inteiro, nova, placaX, placaY } from './novosApoio.ts';

/*
 * Adega climatizada de embutir, em duas versões: sob bancada (altura da bancada, 820 mm) e coluna (altura de parede). Corpo em MDF
 * do catálogo, porta de vidro fumê com perfil de alumínio e puxador vertical, prateleiras de madeira para garrafas. A FRENTE fica em
 * y = 0 e o fundo em y = P. Ligações elétricas são do ponto da tomada, não desta família. Medidas em mm; valor típico de mercado
 * (conferir).
 */

/** Fita na borda da frente: `o` na chapa em pé de lado, `s` na chapa deitada. */
const F_LATERAL = { fita: { o: FITA_PVC }, veio: 'b' as const };
const F_DEITADA = { fita: { s: FITA_PVC }, veio: 'b' as const };
const CORPO = chapa('corpo', 'Chapa do corpo', 'mdf18', ['mdf15', 'mdf18', 'mdf25']);
const ESP = derivado('esp', 'Espessura do corpo', 'corpo.esp');

/** Adega de embutir: corpo, prateleiras de garrafas, porta de vidro fumê e puxador. `n` é o número de prateleiras de garrafas. */
function adega(id: string, nome: string, descricao: string, altura: number, faixa: [number, number], nPrat: number): Familia {
  return nova({
    id,
    nome,
    categoria: 'equipamento',
    disciplina: 'arquitetura',
    ifc: { classe: 'IFCFURNITURE' },
    descricao,
    parametros: [
      comprimento('L', 'Largura', 600, 450, 900, 10),
      comprimento('P', 'Profundidade', 550, 500, 650, 10),
      comprimento('A', 'Altura', altura, faixa[0], faixa[1], 10),
      inteiro('nPrat', 'Prateleiras de garrafas', nPrat, 2, 8),
      CORPO,
      ESP,
      derivado('wI', 'Largura interna', 'L - 2 * esp'),
      derivado('vaoP', 'Vão entre prateleiras', '(A - 2 * esp - nPrat * esp - 120) / (nPrat + 1)'),
    ],
    pecas: [
      placaX('latE', 'Lateral esquerda', 'lateral', '0', '18', '0', 'P - 18', 'A', 'esp', 'corpo', F_LATERAL),
      placaX('latD', 'Lateral direita', 'lateral', 'L - esp', '18', '0', 'P - 18', 'A', 'esp', 'corpo', F_LATERAL),
      chapaZ('base', 'Base', 'base', 'esp', '18', '0', 'wI', 'P - 18', 'esp', 'corpo', F_DEITADA),
      chapaZ('topo', 'Topo', 'topo', 'esp', '18', 'A - esp', 'wI', 'P - 18', 'esp', 'corpo', F_DEITADA),
      placaY('fundo', 'Fundo', 'fundo', 'esp', 'P - 6', 'esp', 'wI', 'A - 2 * esp', '6', 'comp_fundo'),
      chapaZ('prateleira', 'Prateleira de garrafas', 'prateleira', 'esp', '18', 'esp + 60 + i * vaoP + (i - 1) * esp', 'wI', 'P - 78', 'esp', 'comp_carvalho', { repetir: 'nPrat' }),
      placaY('porta', 'Porta de vidro fumê', 'porta', '0', '0', '0', 'L', 'A', '18', 'comp_vidro_fume'),
      bloco('puxador', 'Puxador vertical', 'L - 60', '-30', 'A * 0.35', '18', '30', '300', 'comp_aluminio'),
    ],
    ferragens: [
      { id: 'dobradica', nome: 'Dobradiça de porta de vidro', quantidade: '(A <= 900 ? 2 : A <= 1600 ? 3 : A <= 2200 ? 4 : 5)' },
      { id: 'pino', nome: 'Pino de prateleira', quantidade: 'nPrat * 4' },
    ],
    tipos: [
      { id: 'padrao', nome: `${nome} 600 mm`, valores: { L: 600, P: 550, A: altura, nPrat } },
      { id: 'estreita', nome: `${nome} 450 mm`, valores: { L: 450, P: 520, A: altura, nPrat } },
      { id: 'larga', nome: `${nome} 900 mm`, valores: { L: 900, P: 600, A: altura, nPrat: nPrat + 2 } },
    ],
    tipoPadrao: 'padrao',
  });
}

/** Adega sob bancada: 820 mm de altura para caber sob um tampo de 900 mm. */
export const FAMILIA_ADEGA_SOB_BANCADA: Familia = adega(
  'fam_adega_sob_bancada',
  'Adega climatizada sob bancada',
  'Adega climatizada de embutir sob bancada: corpo de MDF, prateleiras de madeira para garrafas, porta de vidro fumê com puxador vertical de alumínio. Altura de 820 mm para caber sob o tampo.',
  820,
  [780, 870],
  4,
);

/** Adega de coluna: corpo alto de embutir na parede, com mais prateleiras de garrafas. */
export const FAMILIA_ADEGA_COLUNA: Familia = adega(
  'fam_adega_coluna',
  'Adega climatizada de coluna',
  'Adega climatizada de coluna, de embutir na parede: corpo alto de MDF, prateleiras de madeira para garrafas, porta de vidro fumê com puxador vertical de alumínio.',
  1800,
  [1500, 2100],
  6,
);

/** Adegas da Biblioteca base (sob bancada e coluna). */
export const ADEGAS: Familia[] = [FAMILIA_ADEGA_SOB_BANCADA, FAMILIA_ADEGA_COLUNA];
