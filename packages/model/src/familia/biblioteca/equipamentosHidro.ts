import type { Familia, Parametro } from '../tipos.ts';
import type { Ponto3 } from '../tiposCorpo.ts';
import type { DominioLigacao, FluxoLigacao, Ligacao } from '../tiposLigacao.ts';
import type { ClasseIfc, Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { bloco, comprimento, nova } from './novosApoio.ts';

/*
 * Equipamentos hidráulicos (ficha M43): bomba centrífuga, hidrômetro e aquecedor a gás de passagem. Metal é `mat_metal`; a
 * carcaça elétrica (motor e mostrador) e o corpo do aquecedor são `mat_eletro`. Medidas em mm; a FRENTE fica em y = 0 e a
 * parede em y = P. A categoria `equipamento` sozinha cairia em arquitetura, então a família declara `disciplina:
 * 'hidrossanitario'`, que vence. Todos os números são valor típico de mercado (conferir).
 */

const EL = 'mat_eletro';
const ME = 'mat_metal';

/** Ligação redonda de ponto com o sistema padrão do tubo que chega nela. */
function ligacaoPonto(id: string, nome: string, dominio: DominioLigacao, sistema: string, fluxo: FluxoLigacao, posicao: Ponto3, direcao: Ponto3, diametro: string): Ligacao {
  return { id, nome, dominio, sistema, secao: 'redonda', posicao, direcao, diametro, fluxo };
}

/** Símbolo 2D de planta que substitui a projeção automática das peças. */
function simboloPlanta(primitivos: Primitivo2D[]): Simbolo2D {
  return { id: 'planta', nome: 'Planta', vistas: ['planta'], plano: 'xy', substituiGeometria: true, primitivos };
}

/** Quadrilátero fechado de planta, dos cantos (x0, y0) a (x1, y1). */
function retangulo(x0: string, y0: string, x1: string, y1: string): Primitivo2D {
  return { tipo: 'polilinha', pontos: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], fechada: true };
}

/** Acrescenta ligações, símbolo e classe IFC a uma família de `nova` (molde do hidrossanitário). */
function comMep(f: Familia, extra: { ligacoes: Ligacao[]; simbolos: Simbolo2D[]; ifc: ClasseIfc }): Familia {
  return { ...f, ligacoes: extra.ligacoes, simbolos: extra.simbolos, ifc: { classe: extra.ifc } };
}

/** Parâmetro numérico de escopo `tipo` (DN, potência, vazão): o valor de cada tipo vem em `tipos`. */
function numeroTipo(id: string, nome: string, padrao: number): Parametro {
  return { id, nome, tipo: 'numero', escopo: 'tipo', padrao, grupo: 'Tipo' };
}

// ───────────────────────── equipamentos hidráulicos ─────────────────────────

/** Bomba centrífuga: base, voluta e motor em blocos; sucção na lateral esquerda e recalque para cima. */
export const FAMILIA_BOMBA_CENTRIFUGA: Familia = comMep(
  nova({
    id: 'fam_bomba_centrifuga',
    nome: 'Bomba centrífuga',
    categoria: 'equipamento',
    disciplina: 'hidrossanitario',
    descricao:
      'Bomba centrífuga em blocos: base retangular, voluta sobre a base e motor elétrico ao lado. A sucção sai na lateral esquerda (x = 0) e o recalque para cima (z), ambos em água fria. Medidas nominais; os DNs de sucção e de recalque são do tipo.',
    hospedagem: 'nivel',
    etiqueta: 'equipamento',
    parametros: [
      comprimento('L', 'Comprimento', 400, 300, 700, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('P', 'Largura', 200, 150, 400, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('A', 'Altura', 280, 200, 500, 10), // CONFERIR: valor típico de mercado (conferir)
      numeroTipo('DNs', 'DN de sucção', 32), // CONFERIR: valor típico de mercado (conferir)
      numeroTipo('DNr', 'DN de recalque', 25), // CONFERIR: valor típico de mercado (conferir)
      numeroTipo('cv', 'Potência (cv)', 0.5), // CONFERIR: valor típico de mercado (conferir)
    ],
    pecas: [
      bloco('base', 'Base', '0', '0', '0', 'L', 'P', '30', ME),
      bloco('voluta', 'Voluta', '0', 'P * 0.15', '30', 'L * 0.35', 'P * 0.7', '(A - 30) * 0.7', ME),
      bloco('motor', 'Motor', 'L * 0.35', 'P * 0.1', '30', 'L * 0.65', 'P * 0.8', 'A - 30', EL),
    ],
    tipos: [
      { id: 'cv05', nome: 'Bomba 0,5 cv (400 × 200 × 280)', valores: { L: 400, P: 200, A: 280, DNs: 32, DNr: 25, cv: 0.5 } }, // CONFERIR: valor típico de mercado (conferir)
      { id: 'cv1', nome: 'Bomba 1 cv (480 × 220 × 320)', valores: { L: 480, P: 220, A: 320, DNs: 40, DNr: 32, cv: 1 } }, // CONFERIR: valor típico de mercado (conferir)
    ],
    tipoPadrao: 'cv05',
  }),
  {
    ligacoes: [
      ligacaoPonto('succao', 'Entrada de sucção', 'agua_fria', 'Água fria', 'entrada', ['0', 'P / 2', '30 + (A - 30) * 0.35'], ['-1', '0', '0'], 'DNs'),
      ligacaoPonto('recalque', 'Saída de recalque', 'agua_fria', 'Água fria', 'saida', ['L * 0.2', 'P / 2', '30 + (A - 30) * 0.7'], ['0', '0', '1'], 'DNr'),
    ],
    simbolos: [simboloPlanta([retangulo('0', '0', 'L', 'P'), { tipo: 'circulo', centro: ['L * 0.2', 'P / 2'], raio: 'min(L * 0.2, P * 0.3)' }])],
    ifc: 'IFCPUMP',
  },
);

/** Hidrômetro: corpo metálico atravessado pela tubulação e mostrador elétrico em cima; entrada e saída opostas em x. */
export const FAMILIA_HIDROMETRO: Familia = comMep(
  nova({
    id: 'fam_hidrometro',
    nome: 'Hidrômetro',
    categoria: 'equipamento',
    disciplina: 'hidrossanitario',
    descricao:
      'Hidrômetro em blocos: corpo metálico de comprimento L, com o mostrador elétrico sobre ele. Entrada em x = 0 e saída em x = L, ambas em água fria, no DN do tipo.',
    hospedagem: 'nivel',
    etiqueta: 'equipamento',
    parametros: [
      comprimento('L', 'Comprimento', 165, 50, 400, 5), // CONFERIR: valor típico de mercado (conferir)
      comprimento('P', 'Largura', 90, 50, 400, 5), // CONFERIR: valor típico de mercado (conferir)
      comprimento('A', 'Altura', 120, 50, 400, 5), // CONFERIR: valor típico de mercado (conferir)
      numeroTipo('DN', 'DN', 20), // CONFERIR: valor típico de mercado (conferir)
    ],
    pecas: [
      bloco('corpo', 'Corpo', '0', '0', '0', 'L', 'P', 'P', ME),
      bloco('mostrador', 'Mostrador', 'L * 0.3', 'P * 0.15', 'P', 'L * 0.4', 'P * 0.7', 'A - P', EL),
    ],
    tipos: [
      { id: 'dn20', nome: 'Hidrômetro DN 20 (165 × 90 × 120)', valores: { L: 165, P: 90, A: 120, DN: 20 } }, // CONFERIR: valor típico de mercado (conferir)
      { id: 'dn25', nome: 'Hidrômetro DN 25 (260 × 110 × 140)', valores: { L: 260, P: 110, A: 140, DN: 25 } }, // CONFERIR: valor típico de mercado (conferir)
    ],
    tipoPadrao: 'dn20',
  }),
  {
    ligacoes: [
      ligacaoPonto('a', 'Entrada', 'agua_fria', 'Água fria', 'entrada', ['0', 'P / 2', 'P / 2'], ['-1', '0', '0'], 'DN'),
      ligacaoPonto('b', 'Saída', 'agua_fria', 'Água fria', 'saida', ['L', 'P / 2', 'P / 2'], ['1', '0', '0'], 'DN'),
    ],
    simbolos: [simboloPlanta([retangulo('0', '0', 'L', 'P'), { tipo: 'circulo', centro: ['L / 2', 'P / 2'], raio: 'P / 4' }])],
    ifc: 'IFCFLOWMETER',
  },
);

/** Aquecedor a gás de passagem: corpo alto com a saída de exaustão no topo e as três ligações na base. */
export const FAMILIA_AQUECEDOR_GAS_PASSAGEM: Familia = comMep(
  nova({
    id: 'fam_aquecedor_gas_passagem',
    nome: 'Aquecedor a gás de passagem',
    categoria: 'equipamento',
    disciplina: 'hidrossanitario',
    descricao:
      'Aquecedor a gás de passagem: corpo alto em bloco, com a saída de exaustão no topo. As três ligações ficam na base, apontando para baixo: água fria, água quente e gás. Medidas nominais; a vazão é do tipo.',
    hospedagem: 'nivel',
    etiqueta: 'equipamento',
    parametros: [
      comprimento('L', 'Comprimento', 330, 300, 500, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('P', 'Largura', 190, 150, 300, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('A', 'Altura', 580, 500, 800, 10), // CONFERIR: valor típico de mercado (conferir)
      numeroTipo('vazao', 'Vazão (L/min)', 15), // CONFERIR: valor típico de mercado (conferir)
    ],
    pecas: [
      bloco('corpo', 'Corpo', '0', '0', '0', 'L', 'P', 'A', EL),
      bloco('chamine', 'Saída de exaustão', 'L * 0.35', 'P * 0.3', 'A', 'L * 0.3', 'P * 0.4', '120', ME),
    ],
    tipos: [
      { id: 'l15', nome: 'Aquecedor 15 L/min (330 × 190 × 580)', valores: { L: 330, P: 190, A: 580, vazao: 15 } }, // CONFERIR: valor típico de mercado (conferir)
      { id: 'l25', nome: 'Aquecedor 25 L/min (400 × 220 × 650)', valores: { L: 400, P: 220, A: 650, vazao: 25 } }, // CONFERIR: valor típico de mercado (conferir)
    ],
    tipoPadrao: 'l15',
  }),
  {
    ligacoes: [
      ligacaoPonto('agua_fria', 'Entrada de água fria', 'agua_fria', 'Água fria', 'entrada', ['L * 0.2', 'P / 2', '0'], ['0', '0', '-1'], '20'), // CONFERIR: valor típico de mercado (conferir)
      ligacaoPonto('agua_quente', 'Saída de água quente', 'agua_quente', 'Água quente', 'saida', ['L * 0.5', 'P / 2', '0'], ['0', '0', '-1'], '22'), // CONFERIR: valor típico de mercado (conferir)
      ligacaoPonto('gas', 'Entrada de gás', 'gas', 'Gás', 'entrada', ['L * 0.8', 'P / 2', '0'], ['0', '0', '-1'], '15'), // CONFERIR: valor típico de mercado (conferir)
    ],
    simbolos: [simboloPlanta([retangulo('0', '0', 'L', 'P'), { tipo: 'texto', posicao: ['L / 2', 'P / 2'], texto: '"AQ"', altura: 'P * 0.4' }])],
    ifc: 'IFCBOILER',
  },
);

/** Equipamentos hidráulicos (ficha M43), na ordem da ficha. */
export const EQUIPAMENTOS_HIDRO: Familia[] = [FAMILIA_BOMBA_CENTRIFUGA, FAMILIA_HIDROMETRO, FAMILIA_AQUECEDOR_GAS_PASSAGEM];
