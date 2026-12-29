import type { Familia, Parametro } from '../tipos.ts';
import type { Ponto3 } from '../tiposCorpo.ts';
import type { Corpo } from '../tiposCorpo.ts';
import type { ClasseIfc, Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import type { FluxoLigacao, Ligacao } from '../tiposLigacao.ts';
import { corposAbrigoHidranteRealista, corposRecalqueRealista, corposSprinklerRealista } from './incendioRealistaCorpos.ts';
import { simboloComMascara } from './mepCorposLoucas.ts';
import { bloco, comprimento, contornoElipse, nova } from './novosApoio.ts';

/*
 * Hidrantes e chuveiro automático (ficha M91): abrigo de hidrante de parede, mangotinho com carretel, registro de recalque
 * (caixa de passeio) e chuveiro automático pendente. Todos são equipamentos de incêndio em peças simples (blocos retos e
 * contorno elíptico de 64 lados, sem curva de verdade). Abrigo, mangotinho e recalque têm entrada e passagem; o chuveiro
 * automático tem uma única entrada no topo. O símbolo de planta substitui a projeção das peças.
 * Medidas em mm; alturas, DNs e dimensões são valor típico de mercado (conferir) e as alturas vêm das notas de projeto
 * (`incendio.hidrante.alturaRegistro`, `incendio.sprinkler.distanciaForro`).
 * Eixos locais: X = largura, Y = profundidade (frente em y = 0) e Z = altura. As famílias de parede nascem em z = hInst.
 */

const ME = 'mat_metal';
const PR = 'mat_preto';
const SISTEMA = 'Incêndio';

/** Símbolo 2D de planta que substitui a projeção automática das peças. */
function simboloPlanta(primitivos: Primitivo2D[]): Simbolo2D {
  return { id: 'planta', nome: 'Planta', vistas: ['planta'], plano: 'xy', substituiGeometria: true, primitivos };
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

/** Quadrilátero fechado de planta, dos cantos (x0, y0) a (x1, y1). */
function retangulo(x0: string, y0: string, x1: string, y1: string): Primitivo2D {
  return { tipo: 'polilinha', pontos: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], fechada: true };
}

/** Retângulo de planta de peça de parede: face traseira em y = 0 e corpo na sala (y = −P..0), como a caixa 3D. */
function retanguloParede(x1: string, p: string): Primitivo2D {
  return { tipo: 'polilinha', pontos: [['0', '0'], [x1, '0'], [x1, `-${p}`], ['0', `-${p}`]], fechada: true };
}

/** Ligação redonda de incêndio: sempre no domínio `incendio` e no sistema "Incêndio", com o DN do tipo. */
function ligacaoIncendio(id: string, nome: string, fluxo: FluxoLigacao, posicao: Ponto3, direcao: Ponto3): Ligacao {
  return { id, nome, dominio: 'incendio', sistema: SISTEMA, secao: 'redonda', posicao, direcao, diametro: 'DN', fluxo };
}

/** Bitola (escopo `tipo`): enum de DN, com o padrão indicado. */
function dnEnum(opcoes: readonly number[], padrao: number): Parametro {
  return { id: 'DN', nome: 'Diâmetro nominal (DN)', tipo: 'enum', escopo: 'tipo', padrao, grupo: 'Bitola', opcoes: opcoes.map((dn) => ({ valor: dn, rotulo: `DN ${dn}` })) };
}

// ───────────────────────── abrigo de hidrante ─────────────────────────

export const FAMILIA_INC_HIDRANTE_ABRIGO: Familia = comMep(
  nova({
    id: 'fam_inc_hidrante_abrigo',
    nome: 'Abrigo de hidrante de parede',
    categoria: 'equipamento',
    disciplina: 'hidrossanitario',
    descricao:
      'Abrigo de hidrante de parede: caixa metálica com porta na frente (sala em y < 0, face da parede em y = 0), entrada e passagem do registro na lateral do fundo. A altura da base vai em `hInst` e a do registro em `hReg`. Símbolo de planta: retângulo com a letra H. Valores típicos de mercado (conferir).',
    hospedagem: 'parede',
    etiqueta: 'equipamento',
    parametros: [
      dnEnum([40, 65], 65),
      comprimento('L', 'Largura', 600, 400, 900, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('A', 'Altura', 900, 600, 1200, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('P', 'Profundidade', 200, 120, 300, 5), // CONFERIR: valor típico de mercado (conferir)
      comprimento('hInst', 'Altura da base', 700, 0, 1500, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('hReg', 'Altura do registro', 1300, 800, 1600, 10), // CONFERIR: valor típico de mercado (conferir) — nota incendio.hidrante.alturaRegistro
    ],
    pecas: [
      bloco('caixa', 'Abrigo', '0', '-P', 'hInst', 'L', 'P', 'A', ME),
      bloco('porta', 'Porta', '0', '-P - 10', 'hInst', 'L', '10', 'A', ME),
    ],
    tipos: [
      { id: 'hid_65', nome: 'Abrigo de hidrante DN 65 (600 × 200 × 900)', valores: { DN: 65, L: 600, A: 900, P: 200, hInst: 700, hReg: 1300 } },
      { id: 'hid_40', nome: 'Abrigo de hidrante DN 40 (600 × 200 × 900)', valores: { DN: 40, L: 600, A: 900, P: 200, hInst: 700, hReg: 1300 } },
    ],
    tipoPadrao: 'hid_65',
  }),
  {
    ligacoes: [
      ligacaoIncendio('entrada', 'Entrada de incêndio', 'entrada', ['L / 2 - 100', '0', 'hReg'], ['0', '1', '0']),
      ligacaoIncendio('passagem', 'Passagem para a mangueira', 'saida', ['L / 2 + 100', '0', 'hReg'], ['0', '1', '0']),
    ],
    simbolos: [simboloComMascara([['0', '0'], ['L', '0'], ['L', '-P'], ['0', '-P']], [retanguloParede('L', 'P'), { tipo: 'texto', posicao: ['L / 2', '-P / 2'], texto: '"H"', altura: 'P * 0.8' }], false)],
    corpos: corposAbrigoHidranteRealista(false),
    ifc: 'IFCFIRESUPPRESSIONTERMINAL',
  },
);

// ───────────────────────── mangotinho ─────────────────────────

export const FAMILIA_INC_HIDRANTE_MANGOTINHO: Familia = comMep(
  nova({
    id: 'fam_inc_hidrante_mangotinho',
    nome: 'Mangotinho com carretel',
    categoria: 'equipamento',
    disciplina: 'hidrossanitario',
    descricao:
      'Mangotinho de parede com carretel: caixa metálica com a porta na frente e o carretel preto (contorno elíptico) no centro. Entrada e passagem na lateral do fundo. Símbolo de planta: retângulo com a letra M. Valores típicos de mercado (conferir).',
    hospedagem: 'parede',
    etiqueta: 'equipamento',
    parametros: [
      dnEnum([25, 32], 25),
      comprimento('L', 'Largura', 500, 400, 700, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('A', 'Altura', 700, 500, 1000, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('P', 'Profundidade', 250, 150, 350, 5), // CONFERIR: valor típico de mercado (conferir)
      comprimento('hInst', 'Altura da base', 800, 0, 1500, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('hReg', 'Altura do registro', 1200, 800, 1600, 10), // CONFERIR: valor típico de mercado (conferir)
    ],
    pecas: [
      bloco('caixa', 'Caixa', '0', '-P', 'hInst', 'L', 'P', 'A', ME),
      bloco('carretel', 'Carretel', 'L / 4', '-P * 0.75', 'hInst + A / 4', 'L / 2', 'P / 2', 'A / 2', PR, { contorno: contornoElipse('L / 2', 'P / 2') }),
    ],
    tipos: [
      { id: 'mgt25', nome: 'Mangotinho DN 25 (500 × 250 × 700)', valores: { DN: 25 } },
      { id: 'mgt32', nome: 'Mangotinho DN 32 (500 × 250 × 700)', valores: { DN: 32 } },
    ],
    tipoPadrao: 'mgt25',
  }),
  {
    ligacoes: [
      ligacaoIncendio('entrada', 'Entrada de incêndio', 'entrada', ['L / 2 - 80', '0', 'hReg'], ['0', '1', '0']),
      ligacaoIncendio('passagem', 'Passagem para a mangueira', 'saida', ['L / 2 + 80', '0', 'hReg'], ['0', '1', '0']),
    ],
    simbolos: [simboloComMascara([['0', '0'], ['L', '0'], ['L', '-P'], ['0', '-P']], [retanguloParede('L', 'P'), { tipo: 'texto', posicao: ['L / 2', '-P / 2'], texto: '"M"', altura: 'P * 0.5' }], false)],
    corpos: corposAbrigoHidranteRealista(true),
    ifc: 'IFCFIRESUPPRESSIONTERMINAL',
  },
);

// ───────────────────────── registro de recalque ─────────────────────────

export const FAMILIA_INC_HIDRANTE_RECALQUE: Familia = comMep(
  nova({
    id: 'fam_inc_hidrante_recalque',
    nome: 'Registro de recalque (caixa de passeio)',
    categoria: 'equipamento',
    disciplina: 'hidrossanitario',
    descricao:
      'Registro de recalque em caixa de passeio no nível do piso: caixa metálica com a ligação da rua na frente (y = 0) e a ligação da rede no fundo (y = P). Símbolo de planta: retângulo com as letras RR. Valores típicos de mercado (conferir).',
    hospedagem: 'nivel',
    etiqueta: 'equipamento',
    parametros: [
      comprimento('L', 'Largura', 400, 300, 600, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('P', 'Profundidade', 300, 250, 500, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('A', 'Altura', 400, 300, 600, 10), // CONFERIR: valor típico de mercado (conferir)
      dnEnum([65, 75], 65),
    ],
    pecas: [bloco('caixa', 'Caixa', '0', '0', '0', 'L', 'P', 'A', ME)],
    tipos: [
      { id: 'rec65', nome: 'Registro de recalque DN 65 (400 × 300 × 400)', valores: { DN: 65 } },
      { id: 'rec75', nome: 'Registro de recalque DN 75 (400 × 300 × 400)', valores: { DN: 75 } },
    ],
    tipoPadrao: 'rec65',
  }),
  {
    ligacoes: [
      ligacaoIncendio('rua', 'Entrada da rua', 'entrada', ['L / 2', '0', 'A / 2'], ['0', '-1', '0']),
      ligacaoIncendio('rede', 'Saída para a rede', 'saida', ['L / 2', 'P', 'A / 2'], ['0', '1', '0']),
    ],
    simbolos: [simboloComMascara([['0', '0'], ['L', '0'], ['L', 'P'], ['0', 'P']], [retangulo('0', '0', 'L', 'P'), { tipo: 'texto', posicao: ['L / 2', 'P / 2'], texto: '"RR"', altura: 'P * 0.4' }], false)],
    corpos: corposRecalqueRealista(),
    ifc: 'IFCFIRESUPPRESSIONTERMINAL',
  },
);

// ───────────────────────── chuveiro automático ─────────────────────────

export const FAMILIA_INC_SPRINKLER_PENDENTE: Familia = comMep(
  nova({
    id: 'fam_inc_sprinkler_pendente',
    nome: 'Chuveiro automático pendente',
    categoria: 'equipamento',
    disciplina: 'hidrossanitario',
    descricao:
      'Chuveiro automático pendente: corpo metálico curto (contorno elíptico) com o defletor em disco na base do bico. Uma única entrada no topo, ligada ao ramal de chuveiros. `hInst` é a altura da base do bico: pé-direito menos a nota `incendio.sprinkler.distanciaForro` menos A. Símbolo de planta: círculo com as duas diagonais. Valores típicos de mercado (conferir).',
    hospedagem: 'nivel',
    etiqueta: 'equipamento',
    parametros: [
      comprimento('L', 'Largura', 60, 40, 100, 1), // CONFERIR: valor típico de mercado (conferir)
      comprimento('P', 'Diâmetro (= L)', 60, 40, 100, 1), // CONFERIR: valor típico de mercado (conferir)
      comprimento('A', 'Altura do bico', 90, 60, 150, 1), // CONFERIR: valor típico de mercado (conferir)
      dnEnum([25], 25),
      comprimento('hInst', 'Altura da base do bico (piso)', 2300, 500, 5000, 10), // CONFERIR: valor típico de mercado (conferir) — pé-direito − incendio.sprinkler.distanciaForro − A
    ],
    pecas: [
      bloco('corpo', 'Corpo', 'L / 4', 'P / 4', 'hInst + 8', 'L / 2', 'P / 2', 'A - 8', ME, { contorno: contornoElipse('L / 2', 'P / 2') }),
      bloco('deflector', 'Defletor', '0', '0', 'hInst', 'L', 'P', '8', ME, { contorno: contornoElipse('L', 'P') }),
    ],
    tipos: [{ id: 'spk25', nome: 'Chuveiro automático DN 25 (Ø60 × 90)', valores: { DN: 25, L: 60, P: 60, A: 90, hInst: 2300 } }],
    tipoPadrao: 'spk25',
  }),
  {
    ligacoes: [ligacaoIncendio('entrada', 'Entrada de incêndio (topo)', 'entrada', ['L / 2', 'P / 2', 'hInst + A'], ['0', '0', '1'])],
    simbolos: [
      simboloPlanta([
        { tipo: 'circulo', centro: ['L / 2', 'P / 2'], raio: 'min(L, P) / 2' },
        { tipo: 'linha', de: ['0', '0'], ate: ['L', 'P'] },
        { tipo: 'linha', de: ['0', 'P'], ate: ['L', '0'] },
      ]),
    ],
    corpos: corposSprinklerRealista(),
    ifc: 'IFCFIRESUPPRESSIONTERMINAL',
  },
);

/** Hidrantes e chuveiro automático (ficha M91): abrigo, mangotinho, recalque e chuveiro pendente, nesta ordem. */
export const INCENDIO_HIDRANTES: Familia[] = [
  FAMILIA_INC_HIDRANTE_ABRIGO,
  FAMILIA_INC_HIDRANTE_MANGOTINHO,
  FAMILIA_INC_HIDRANTE_RECALQUE,
  FAMILIA_INC_SPRINKLER_PENDENTE,
];
