import type { Familia } from '../tipos.ts';
import type { ClasseIfc, Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { corposSuporteExtintorRealista } from './incendioRealistaCorpos.ts';
import { bloco, comprimento, enumerado, nova } from './novosApoio.ts';

/*
 * Suporte de extintor (0.3.0): de parede e de piso. O extintor é apoiado no prato na altura `hInst`, editável na instância.
 * Medidas em mm; valores típicos de mercado (conferir).
 * Eixos locais: X = largura, Y = profundidade e Z = altura. No tipo parede a face da parede fica em y = 0 e a peça ocupa a
 * sala (y < 0), como a hospedagem de parede; no tipo piso, que nasce solto no chão, a frente fica em y = 0 e o fundo em y = P.
 */

const ME = 'mat_metal';

function simboloPlanta(primitivos: Primitivo2D[]): Simbolo2D {
  return { id: 'planta', nome: 'Planta', vistas: ['planta'], plano: 'xy', substituiGeometria: true, primitivos };
}

function retangulo(x0: string, y0: string, x1: string, y1: string): Primitivo2D {
  return { tipo: 'polilinha', pontos: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], fechada: true };
}

function comMep(f: Familia, ifc: ClasseIfc, simbolos: Simbolo2D[]): Familia {
  // Os corpos substituem as peças no 3D nos dois tipos: os mesmos corpos cinza de parede e, no piso, base e poste.
  return { ...f, ligacoes: [], simbolos, ifc: { classe: ifc }, corpos: corposSuporteExtintorRealista(), corposSubstituemPecas3d: true };
}

export const FAMILIA_INC_SUPORTE_EXTINTOR: Familia = comMep(
  nova({
    id: 'fam_inc_suporte_extintor',
    nome: 'Suporte de extintor',
    categoria: 'equipamento',
    disciplina: 'hidrossanitario',
    descricao:
      'Suporte de extintor de parede ou de piso: chapa de fixação, prateleira de apoio e aba frontal; no tipo de piso, base e poste até a prateleira. O extintor fica apoiado na altura de instalação editável hInst. Símbolo de planta: retângulo com SE. Valores típicos de mercado (conferir).',
    hospedagem: 'parede',
    etiqueta: 'equipamento',
    parametros: [
      enumerado('fixacao', 'Fixação', 'parede', [['parede', 'Parede'], ['piso', 'Piso']]),
      comprimento('L', 'Largura', 300, 150, 600, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('A', 'Altura da chapa de fixação', 200, 50, 1000, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('P', 'Profundidade', 250, 100, 700, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('hInst', 'Altura de instalação do extintor apoiado (piso → apoio)', 1000, 100, 3000, 10), // CONFERIR: valor típico de mercado (conferir)
    ],
    pecas: [
      bloco('chapaFundo', 'Chapa de fixação', '0', 'fixacao == "parede" ? (P - 10) - P : P - 10', 'hInst', 'L', '10', 'A', ME),
      bloco('prateleira', 'Prateleira de apoio', '0', 'fixacao == "parede" ? 0 - P : 0', 'hInst', 'L', 'P', '10', ME),
      bloco('aba', 'Aba frontal', '0', 'fixacao == "parede" ? 0 - P : 0', 'hInst + 10', 'L', '10', '60', ME),
      bloco('basePiso', 'Base de piso', '0', '0', '0', 'L', 'P', '20', ME, { quando: 'fixacao == "piso"' }),
      bloco('poste', 'Poste do suporte de piso', 'L / 2 - 20', 'P - 60', '20', '40', '40', 'hInst - 20', ME, { quando: 'fixacao == "piso"' }),
    ],
    tipos: [
      { id: 'parede', nome: 'Suporte de parede (300 × 250 × 200)', valores: { fixacao: 'parede', L: 300, A: 200, P: 250, hInst: 1000 } },
      { id: 'piso', nome: 'Suporte de piso (300 × 350 × 200)', valores: { fixacao: 'piso', L: 300, A: 200, P: 350, hInst: 1000 } },
    ],
    tipoPadrao: 'parede',
  }),
  'IFCBUILDINGELEMENTPROXY',
  [
    simboloPlanta([
      { tipo: 'mascara', pontos: [['0', '0'], ['L', '0'], ['L', 'fixacao == "parede" ? -P : P'], ['0', 'fixacao == "parede" ? -P : P']], borda: false },
      retangulo('0', 'fixacao == "parede" ? -P : 0', 'L', 'fixacao == "parede" ? 0 : P'),
      { tipo: 'texto', posicao: ['L / 2', 'fixacao == "parede" ? -P / 2 : P / 2'], texto: '"SE"', altura: 'min(L, P) * 0.3' },
    ]),
  ],
);

/** Suporte de extintor (parede e piso). */
export const INCENDIO_SUPORTES: Familia[] = [FAMILIA_INC_SUPORTE_EXTINTOR];
