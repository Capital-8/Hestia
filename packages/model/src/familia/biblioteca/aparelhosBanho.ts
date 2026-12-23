import type { Familia, Parametro } from '../tipos.ts';
import type { Ponto3 } from '../tiposCorpo.ts';
import type { Corpo } from '../tiposCorpo.ts';
import type { DominioLigacao, FluxoLigacao, Ligacao } from '../tiposLigacao.ts';
import type { ClasseIfc, Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { corposChuveiro, corposTorneiraJardim, simboloCircularComMascara, simboloComMascara } from './mepCorposLoucas.ts';
import { bloco, comprimento, contornoElipse, nova } from './novosApoio.ts';

/*
 * Aparelhos de banho (ficha M41): chuveiro elétrico, chuveiro com misturador e torneira de jardim. Metal é `mat_metal`; o
 * corpo elétrico do chuveiro, `mat_eletro`. Medidas em mm; a FRENTE fica em y = 0 e a PAREDE em y = P, e é para lá que saem
 * todas as ligações (direção +y). Não há misturador nem chuveiro automático modelado: o corpo elétrico é só visual.
 * Todos os números são valor típico de mercado (conferir).
 */

const EL = 'mat_eletro';
const ME = 'mat_metal';

/** Ligação redonda de ponto com o sistema padrão do tubo que chega nela. */
function ligacaoPonto(id: string, nome: string, dominio: DominioLigacao, sistema: string, fluxo: FluxoLigacao, posicao: Ponto3, direcao: Ponto3, diametro: string): Ligacao {
  return { id, nome, dominio, sistema, secao: 'redonda', posicao, direcao, diametro, fluxo };
}

/** Quadrilátero fechado de planta, dos cantos (x0, y0) a (x1, y1). */
function retangulo(x0: string, y0: string, x1: string, y1: string): Primitivo2D {
  return { tipo: 'polilinha', pontos: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], fechada: true };
}

/** Acrescenta ligações, símbolo e classe IFC a uma família de `nova` (molde do hidrossanitário). */
function comMep(f: Familia, extra: { ligacoes: Ligacao[]; simbolos: Simbolo2D[]; ifc: ClasseIfc; corpos?: Corpo[] }): Familia {
  return {
    ...f,
    ligacoes: extra.ligacoes,
    simbolos: extra.simbolos,
    ifc: { classe: extra.ifc },
    ...(extra.corpos ? { corpos: extra.corpos, corposSubstituemPecas3d: true } : {}),
  };
}

// ───────────────────────── aparelhos de banho ─────────────────────────

/** Chuveiro elétrico: crina redonda, braço até a parede e corpo elétrico acima do braço (só visual). */
export const FAMILIA_CHUVEIRO_ELETRICO: Familia = comMep(
  nova({
    id: 'fam_chuveiro_eletrico',
    nome: 'Chuveiro elétrico',
    categoria: 'loucas',
    disciplina: 'hidrossanitario',
    descricao:
      'Chuveiro elétrico: crina redonda, braço em tubo até a parede e corpo elétrico acima do braço (resistência, só visual; não é modelada por dentro). A frente fica em y = 0 e a parede em y = P, de onde saem a água fria e o ponto de força.',
    hospedagem: 'parede',
    etiqueta: 'louca',
    parametros: [
      comprimento('L', 'Diâmetro da crina', 160, 120, 250, 5), // CONFERIR: valor típico de mercado (conferir)
      comprimento('P', 'Projeção do braço', 300, 200, 450, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('A', 'Espessura', 30, 20, 60, 5), // CONFERIR: valor típico de mercado (conferir) — só a caixa nominal
      comprimento('hInst', 'Altura do braço', 2100, 1800, 2400, 10), // CONFERIR: valor típico de mercado (conferir)
    ],
    pecas: [
      bloco('braco', 'Braço', '(L - 24) / 2', 'L / 2', 'hInst', '24', 'P - L / 2', '24', ME),
      bloco('crina', 'Crina', '0', '0', 'hInst - 20', 'L', 'L', '20', ME, { contorno: contornoElipse('L', 'L') }),
      bloco('corpo', 'Corpo elétrico', 'L / 4', 'L / 4', 'hInst + 24', 'L / 2', 'L / 2', '40', EL),
    ],
    tipos: [
      { id: 'padrao', nome: 'Chuveiro 160 × 300 (2,10 m)', valores: { L: 160, P: 300, A: 30, hInst: 2100 } }, // CONFERIR: valor típico de mercado (conferir)
      { id: 'grande', nome: 'Chuveiro 220 × 380 (2,10 m)', valores: { L: 220, P: 380, A: 30, hInst: 2100 } }, // CONFERIR: valor típico de mercado (conferir)
    ],
    tipoPadrao: 'padrao',
  }),
  {
    ligacoes: [
      ligacaoPonto('esgoto', 'Saída de esgoto', 'esgoto', 'Esgoto primário', 'saida', ['L / 2', 'P', 'hInst'], ['0', '1', '0'], '40'), // CONFERIR: valor típico de mercado (conferir)
      ligacaoPonto('agua_fria', 'Entrada de água fria', 'agua_fria', 'Água fria', 'entrada', ['L / 2', 'P', 'hInst + 12'], ['0', '1', '0'], '20'), // CONFERIR: valor típico de mercado (conferir)
      ligacaoPonto('forca', 'Ponto de força', 'eletrica_forca', 'Elétrica', 'entrada', ['L / 2', 'P', 'hInst + 44'], ['0', '1', '0'], '20'), // CONFERIR: valor típico de mercado (conferir)
      ligacaoPonto('eletroduto', 'Eletroduto de alimentação', 'eletroduto', 'Elétrica', 'entrada', ['L / 2', 'P', 'hInst + 56'], ['0', '1', '0'], '20'), // CONFERIR: valor típico de mercado (conferir)
    ],
    simbolos: [
      simboloCircularComMascara('L / 2', 'L / 2', 'L / 2', 'L / 2', [
        retangulo('L / 2 - 12', 'L / 2', 'L / 2 + 12', 'P'),
        { tipo: 'circulo', centro: ['L / 2', 'L / 2'], raio: 'L * 0.22' },
      ]),
    ],
    corpos: corposChuveiro(true),
    ifc: 'IFCSANITARYTERMINAL',
  },
);

/** Chuveiro com misturador: mesma crina e braço do elétrico, com água fria e água quente na parede. */
export const FAMILIA_CHUVEIRO_MISTURADOR: Familia = comMep(
  nova({
    id: 'fam_chuveiro_misturador',
    nome: 'Chuveiro com misturador',
    categoria: 'loucas',
    disciplina: 'hidrossanitario',
    descricao:
      'Chuveiro com misturador: crina redonda e braço em tubo até a parede, sem corpo elétrico. As duas entradas (água fria e água quente) ficam na parede (y = P), na mesma cota, afastadas 150 mm entre si.',
    hospedagem: 'parede',
    etiqueta: 'louca',
    parametros: [
      comprimento('L', 'Diâmetro da crina', 160, 120, 250, 5), // CONFERIR: valor típico de mercado (conferir)
      comprimento('P', 'Projeção do braço', 300, 200, 450, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('A', 'Espessura', 30, 20, 60, 5), // CONFERIR: valor típico de mercado (conferir) — só a caixa nominal
      comprimento('hInst', 'Altura do braço', 2100, 1800, 2400, 10), // CONFERIR: valor típico de mercado (conferir)
    ],
    pecas: [
      bloco('braco', 'Braço', '(L - 24) / 2', 'L / 2', 'hInst', '24', 'P - L / 2', '24', ME),
      bloco('crina', 'Crina', '0', '0', 'hInst - 20', 'L', 'L', '20', ME, { contorno: contornoElipse('L', 'L') }),
    ],
    tipos: [
      { id: 'padrao', nome: 'Chuveiro 160 × 300 (2,10 m)', valores: { L: 160, P: 300, A: 30, hInst: 2100 } }, // CONFERIR: valor típico de mercado (conferir)
      { id: 'grande', nome: 'Chuveiro 220 × 380 (2,10 m)', valores: { L: 220, P: 380, A: 30, hInst: 2100 } }, // CONFERIR: valor típico de mercado (conferir)
    ],
    tipoPadrao: 'padrao',
  }),
  {
    ligacoes: [
      ligacaoPonto('agua_fria', 'Entrada de água fria', 'agua_fria', 'Água fria', 'entrada', ['L / 2 - 75', 'P', 'hInst + 12'], ['0', '1', '0'], '20'), // CONFERIR: valor típico de mercado (conferir)
      ligacaoPonto('agua_quente', 'Entrada de água quente', 'agua_quente', 'Água quente', 'entrada', ['L / 2 + 75', 'P', 'hInst + 12'], ['0', '1', '0'], '22'), // CONFERIR: valor típico de mercado (conferir)
    ],
    simbolos: [
      simboloCircularComMascara('L / 2', 'L / 2', 'L / 2', 'L / 2', [
        retangulo('L / 2 - 12', 'L / 2', 'L / 2 + 12', 'P'),
        { tipo: 'circulo', centro: ['L / 2', 'L / 2'], raio: 'L * 0.22' },
      ]),
    ],
    corpos: corposChuveiro(false),
    ifc: 'IFCSANITARYTERMINAL',
  },
);

/**
 * Comprimento de instância sem faixa de edição na ficha: só o padrão. A ficha da M41 não trouxe mínimo nem máximo para a
 * largura e a espessura nominais da torneira; o campo fica livre na tela.
 */
function comprimentoLivre(id: string, nome: string, padrao: number): Parametro {
  return { id, nome, tipo: 'comprimento', escopo: 'instancia', padrao, grupo: 'Dimensões' };
}

/** Torneira de jardim: corpo metálico na parede, com uma entrada de água fria. */
export const FAMILIA_TORNEIRA_JARDIM: Familia = comMep(
  nova({
    id: 'fam_torneira_jardim',
    nome: 'Torneira de jardim',
    categoria: 'loucas',
    disciplina: 'hidrossanitario',
    descricao:
      'Torneira de jardim de parede: corpo metálico saliente, com uma única entrada de água fria na parede (y = P). A altura do ponto vai em `hInst`; 0,60 m é o padrão.',
    hospedagem: 'parede',
    etiqueta: 'louca',
    parametros: [
      comprimentoLivre('L', 'Largura', 60), // CONFERIR: valor típico de mercado (conferir)
      comprimento('P', 'Profundidade', 120, 80, 200, 5), // CONFERIR: valor típico de mercado (conferir)
      comprimentoLivre('A', 'Espessura', 80), // CONFERIR: valor típico de mercado (conferir) — só a caixa nominal
      comprimento('hInst', 'Altura do ponto', 600, 300, 1200, 10), // CONFERIR: valor típico de mercado (conferir)
    ],
    pecas: [bloco('corpo', 'Corpo', 'L / 4', '0', 'hInst', 'L / 2', 'P', 'L / 2', ME)],
    tipos: [{ id: 'padrao', nome: 'Torneira de jardim 60 × 120 (0,60 m)', valores: { L: 60, P: 120, A: 80, hInst: 600 } }], // CONFERIR: valor típico de mercado (conferir)
    tipoPadrao: 'padrao',
  }),
  {
    ligacoes: [ligacaoPonto('agua_fria', 'Entrada de água fria', 'agua_fria', 'Água fria', 'entrada', ['L / 2', 'P', 'hInst + L / 4'], ['0', '1', '0'], '20')], // CONFERIR: valor típico de mercado (conferir)
    simbolos: [simboloComMascara([['L / 4', '0'], ['3 * L / 4', '0'], ['3 * L / 4', 'P'], ['L / 4', 'P']], [{ tipo: 'circulo', centro: ['L / 2', 'P / 2'], raio: 'L / 3' }])],
    corpos: corposTorneiraJardim(),
    ifc: 'IFCSANITARYTERMINAL',
  },
);

/** Aparelhos de banho (ficha M41), na ordem da ficha. */
export const APARELHOS_BANHO: Familia[] = [FAMILIA_CHUVEIRO_ELETRICO, FAMILIA_CHUVEIRO_MISTURADOR, FAMILIA_TORNEIRA_JARDIM];
