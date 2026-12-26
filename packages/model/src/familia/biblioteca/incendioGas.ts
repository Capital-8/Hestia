import type { Familia, Parametro } from '../tipos.ts';
import type { Corpo, Ponto3 } from '../tiposCorpo.ts';
import type { ClasseIfc, Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import type { FluxoLigacao, Ligacao } from '../tiposLigacao.ts';
import { corposVentilacaoPermanente } from './mepCorposIncendio.ts';
import { simboloComMascara } from './mepCorposLoucas.ts';
import { bloco, comprimento, contornoElipse, derivado, enumerado, nova } from './novosApoio.ts';

/*
 * Gás no preventivo (0.3.0): abrigo de gás (central de botijões) e abertura de ventilação permanente em parede.
 * Medidas em mm; dimensões, alturas e área são valores típicos de mercado (conferir). Não há nome de norma nem de fabricante.
 * Eixos locais: X = largura, Y = profundidade (frente em y = 0), Z = altura. O abrigo nasce no piso; a ventilação nasce na parede.
 */

const ME = 'mat_metal';
const PR = 'mat_preto';
const LA = 'mat_latao';
const SISTEMA_GAS = 'Gás';

function retangulo(x0: string, y0: string, x1: string, y1: string): Primitivo2D {
  return { tipo: 'polilinha', pontos: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], fechada: true };
}

function comMep(f: Familia, extra: { ligacoes: Ligacao[]; simbolos: Simbolo2D[]; ifc: ClasseIfc; corpos?: Corpo[] }): Familia {
  return {
    ...f,
    ligacoes: extra.ligacoes,
    simbolos: extra.simbolos,
    ifc: { classe: extra.ifc },
    ...(extra.corpos ? { corpos: extra.corpos, corposSubstituemPecas3d: true } : {}),
  };
}

function dnGas(opcoes: readonly number[], padrao: number): Parametro {
  return { id: 'DN', nome: 'Diâmetro nominal (DN)', tipo: 'enum', escopo: 'tipo', padrao, grupo: 'Bitola', opcoes: opcoes.map((dn) => ({ valor: dn, rotulo: `DN ${dn}` })) };
}

function ligacaoGas(id: string, nome: string, fluxo: FluxoLigacao, posicao: Ponto3, direcao: Ponto3): Ligacao {
  return { id, nome, dominio: 'gas', sistema: SISTEMA_GAS, secao: 'redonda', posicao, direcao, diametro: 'DN', fluxo };
}

// ───────────────────────── abrigo de gás (central de botijões) ─────────────────────────

export const FAMILIA_INC_ABRIGO_GAS: Familia = comMep(
  nova({
    id: 'fam_inc_abrigo_gas',
    nome: 'Abrigo de gás (central de botijões)',
    categoria: 'equipamento',
    disciplina: 'hidrossanitario',
    descricao:
      'Abrigo de gás para central de botijões: caixa metálica paramétrica para 1, 2 ou 4 botijões, com L, A e P editáveis, duas portas ventiladas por venezianas e registro de corte rápido na frente. Entrada e saída de gás na lateral direita. Símbolo de planta: retângulo com AG. Valores típicos de mercado (conferir).',
    hospedagem: 'nivel',
    etiqueta: 'equipamento',
    parametros: [
      enumerado('botijoes', 'Botijões', '2', [['1', '1 botijão'], ['2', '2 botijões'], ['4', '4 botijões']]),
      dnGas([15, 20, 25], 20),
      comprimento('L', 'Largura', 900, 400, 3000, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('A', 'Altura', 900, 500, 2500, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('P', 'Profundidade', 450, 250, 1500, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('hReg', 'Altura do registro de corte rápido', 800, 200, 2000, 10), // CONFERIR: valor típico de mercado (conferir)
    ],
    pecas: [
      bloco('caixa', 'Caixa do abrigo', '0', '0', '0', 'L', 'P', 'A', ME),
      bloco('portaEsq', 'Porta esquerda ventilada', '0', '-10', '0', 'L / 2 - 5', '10', 'A', ME),
      bloco('portaDir', 'Porta direita ventilada', 'L / 2 + 5', '-10', '0', 'L / 2 - 5', '10', 'A', ME),
      bloco('venezianaEsq', 'Veneziana da porta esquerda', '50', '-16', 'A * 0.25 + (i - 1) * A * 0.22', 'L / 2 - 100', '6', '40', PR, { repetir: '3' }),
      bloco('venezianaDir', 'Veneziana da porta direita', 'L / 2 + 50', '-16', 'A * 0.25 + (i - 1) * A * 0.22', 'L / 2 - 100', '6', '40', PR, { repetir: '3' }),
      bloco('registro', 'Registro de corte rápido', 'L - 80', '-40', 'hReg', '60', '60', '80', LA, { contorno: contornoElipse('60', '60') }),
      bloco('volante', 'Volante do registro', 'L - 100', '-48', 'hReg + 50', '100', '10', '40', ME),
    ],
    tipos: [
      { id: 'gas1', nome: 'Abrigo de gás para 1 botijão (500 × 450 × 900)', valores: { botijoes: '1', DN: 20, L: 500, A: 900, P: 450, hReg: 800 } },
      { id: 'gas2', nome: 'Abrigo de gás para 2 botijões (900 × 450 × 900)', valores: { botijoes: '2', DN: 20, L: 900, A: 900, P: 450, hReg: 800 } },
      { id: 'gas4', nome: 'Abrigo de gás para 4 botijões (1600 × 450 × 900)', valores: { botijoes: '4', DN: 20, L: 1600, A: 900, P: 450, hReg: 800 } },
    ],
    tipoPadrao: 'gas2',
  }),
  {
    ligacoes: [
      ligacaoGas('entrada', 'Entrada de gás (dos botijões)', 'entrada', ['L', 'P / 4', 'hReg'], ['1', '0', '0']),
      ligacaoGas('saida', 'Saída de gás (rede)', 'saida', ['L', 'P * 3 / 4', 'hReg'], ['1', '0', '0']),
    ],
    simbolos: [
      simboloComMascara(
        [['0', '0'], ['L', '0'], ['L', 'P'], ['0', 'P']],
        [retangulo('0', '0', 'L', 'P'), { tipo: 'texto', posicao: ['L / 2', 'P / 2'], texto: '"AG"', altura: 'min(L, P) * 0.3' }],
        false,
      ),
    ],
    ifc: 'IFCBUILDINGELEMENTPROXY',
  },
);

// ───────────────────────── abertura de ventilação permanente ─────────────────────────

export const FAMILIA_INC_VENTILACAO_PERMANENTE: Familia = comMep(
  nova({
    id: 'fam_inc_ventilacao_permanente',
    nome: 'Ventilação permanente em parede',
    categoria: 'equipamento',
    disciplina: 'hidrossanitario',
    descricao:
      'Abertura de ventilação permanente em parede, em par (inferior e superior) ou única, com largura, altura e profundidade editáveis e área livre calculada em cm² a partir das aberturas. Símbolo de planta: retângulo com VP. Valores típicos de mercado (conferir).', // units-ok: ficha da família de catálogo: parâmetro calculado em cm², unidade fixa do próprio parâmetro
    hospedagem: 'parede',
    etiqueta: 'equipamento',
    parametros: [
      enumerado('modo', 'Aberturas', 'par', [['par', 'Par (inferior e superior)'], ['unica', 'Única']]),
      comprimento('L', 'Largura de cada abertura', 100, 10, 1000, 5), // CONFERIR: valor típico de mercado (conferir)
      comprimento('A', 'Altura de cada abertura', 100, 10, 1000, 5), // CONFERIR: valor típico de mercado (conferir)
      comprimento('P', 'Profundidade da abertura', 30, 5, 500, 5), // CONFERIR: valor típico de mercado (conferir)
      comprimento('hInf', 'Altura da base da abertura inferior', 300, 0, 3000, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('hSup', 'Altura da base da abertura superior', 2100, 0, 3000, 10), // CONFERIR: valor típico de mercado (conferir)
      derivado('areaLivre', 'Área livre (cm²)', '(modo == "par" ? 2 : 1) * L * A / 100'), // units-ok: ficha da família de catálogo: parâmetro calculado em cm², unidade fixa do próprio parâmetro
    ],
    pecas: [
      bloco('inferior', 'Abertura inferior', '0', '0', 'hInf', 'L', 'P', 'A', PR),
      bloco('superior', 'Abertura superior', '0', '0', 'hSup', 'L', 'P', 'A', PR, { quando: 'modo == "par"' }),
    ],
    tipos: [
      { id: 'par', nome: 'Par de aberturas 100 × 100 mm (inferior e superior)', valores: { modo: 'par', L: 100, A: 100, P: 30, hInf: 300, hSup: 2100 } },
      { id: 'unica', nome: 'Abertura única 100 × 100 mm', valores: { modo: 'unica', L: 100, A: 100, P: 30, hInf: 300, hSup: 2100 } },
    ],
    tipoPadrao: 'par',
  }),
  {
    ligacoes: [],
    corpos: corposVentilacaoPermanente(),
    simbolos: [
      simboloComMascara(
        [['0', '0'], ['L', '0'], ['L', 'P'], ['0', 'P']],
        [
          retangulo('0', '0', 'L', 'P'),
          { tipo: 'linha', de: ['0', 'P * 0.25'], ate: ['L', 'P * 0.25'] },
          { tipo: 'linha', de: ['0', 'P * 0.75'], ate: ['L', 'P * 0.75'] },
          { tipo: 'texto', posicao: ['L / 2', 'P / 2'], texto: '"VP"', altura: 'min(P * 0.7, L * 0.35)' },
        ],
        false,
      ),
    ],
    ifc: 'IFCBUILDINGELEMENTPROXY',
  },
);

/** Gás no preventivo: abrigo de gás e ventilação permanente, nesta ordem. */
export const INCENDIO_GAS: Familia[] = [FAMILIA_INC_ABRIGO_GAS, FAMILIA_INC_VENTILACAO_PERMANENTE];
