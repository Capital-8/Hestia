import type { Familia } from '../tipos.ts';
import type { Ponto3 } from '../tiposCorpo.ts';
import type { Corpo } from '../tiposCorpo.ts';
import type { DominioLigacao, FluxoLigacao, Ligacao } from '../tiposLigacao.ts';
import type { ClasseIfc, Simbolo2D } from '../tiposRepresentacao.ts';
import { corposMaquinaLavar, corposPiaCozinha, simboloComMascara } from './mepCorposLoucas.ts';
import { corposTanqueLouca } from './tanqueCorpos.ts';
import { simboloPiaCozinhaPlanta, simboloTanqueLavarPlanta } from './mepSimbolosSanitaria.ts';
import { bloco, chapaZ, comprimento, contornoElipse, derivado, nova, placaX, placaY } from './novosApoio.ts';

/*
 * Aparelhos de cozinha e de serviço (ficha M40): pia de bancada, tanque de lavar roupa e máquina de lavar roupa de carga frontal.
 * Louça branca é `mat_ceramica`; metal, `mat_metal`; branco de eletrodoméstico, `mat_eletro`. Medidas em mm; a FRENTE fica em
 * y = 0 e a PAREDE em y = P, e é para lá que saem todas as ligações (direção +y). Não há torneira nem sifão; a cuba é aberta
 * por construção (fundo e quatro chapas), sem furo. Todos os números são valor típico de mercado (conferir).
 */

const CE = 'mat_ceramica';
const EL = 'mat_eletro';
const ME = 'mat_metal';

/** Ligação redonda de ponto com o sistema padrão do tubo que chega nela. */
function ligacaoPonto(id: string, nome: string, dominio: DominioLigacao, sistema: string, fluxo: FluxoLigacao, posicao: Ponto3, direcao: Ponto3, diametro: string): Ligacao {
  return { id, nome, dominio, sistema, secao: 'redonda', posicao, direcao, diametro, fluxo };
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

// ───────────────────────── aparelhos de cozinha e serviço ─────────────────────────

export const FAMILIA_PIA_COZINHA: Familia = comMep(
  nova({
    id: 'fam_pia_cozinha',
    nome: 'Pia de cozinha',
    categoria: 'loucas',
    disciplina: 'hidrossanitario',
    descricao:
      'Pia de cozinha de bancada, uma cuba: tampo em quatro faixas em volta da cuba e cuba aberta de cinco chapas (fundo e quatro paredes). Sem torneira nem sifão. A frente fica em y = 0 e a parede em y = P, de onde saem as três ligações.',
    etiqueta: 'louca',
    parametros: [
      comprimento('L', 'Largura', 1200, 800, 2000, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('P', 'Profundidade', 550, 450, 700, 5), // CONFERIR: valor típico de mercado (conferir)
      comprimento('A', 'Altura (= hB)', 900, 800, 1000, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('hB', 'Altura do tampo', 900, 800, 1000, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('esp', 'Espessura do tampo', 30, 20, 50, 5), // CONFERIR: valor típico de mercado (conferir)
      comprimento('cL', 'Largura da cuba', 500, 350, 700, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('cP', 'Profundidade da cuba', 400, 300, 500, 5), // CONFERIR: valor típico de mercado (conferir)
      comprimento('cA', 'Altura da cuba', 180, 120, 250, 5), // CONFERIR: valor típico de mercado (conferir)
      comprimento('e', 'Espessura da parede da cuba', 8, 5, 15, 1), // CONFERIR: valor típico de mercado (conferir)
      comprimento('hAF', 'Altura do ponto de água fria', 650, 0, 1500, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('hAQ', 'Altura do ponto de água quente', 650, 0, 1500, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('hEsg', 'Altura do ponto de esgoto', 500, 0, 1500, 10), // CONFERIR: valor típico de mercado (conferir)
      derivado('mf', 'Margem da frente', '(P - cP) / 2'),
    ],
    pecas: [
      bloco('tampoEsq', 'Tampo esquerdo', '0', '0', 'hB - esp', '(L - cL) / 2', 'P', 'esp', ME),
      bloco('tampoDir', 'Tampo direito', '(L + cL) / 2', '0', 'hB - esp', '(L - cL) / 2', 'P', 'esp', ME),
      bloco('tampoFrente', 'Tampo da frente', '(L - cL) / 2', '0', 'hB - esp', 'cL', 'mf', 'esp', ME),
      bloco('tampoFundo', 'Tampo do fundo', '(L - cL) / 2', 'mf + cP', 'hB - esp', 'cL', 'P - mf - cP', 'esp', ME),
      chapaZ('cubaFundo', 'Fundo da cuba', 'base', '(L - cL) / 2 + e', 'mf + e', 'hB - esp - cA', 'cL - 2 * e', 'cP - 2 * e', 'e', ME),
      placaY('cubaFrente', 'Parede frontal da cuba', 'painel', '(L - cL) / 2', 'mf', 'hB - esp - cA', 'cL', 'cA', 'e', ME),
      placaY('cubaTras', 'Parede traseira da cuba', 'painel', '(L - cL) / 2', 'mf + cP - e', 'hB - esp - cA', 'cL', 'cA', 'e', ME),
      placaX('cubaEsq', 'Parede esquerda da cuba', 'lateral', '(L - cL) / 2', 'mf + e', 'hB - esp - cA', 'cP - 2 * e', 'cA', 'e', ME),
      placaX('cubaDir', 'Parede direita da cuba', 'lateral', '(L + cL) / 2 - e', 'mf + e', 'hB - esp - cA', 'cP - 2 * e', 'cA', 'e', ME),
    ],
    tipos: [
      { id: 'pia120', nome: 'Pia 1200 × 550 (0,90 m)', valores: { L: 1200, P: 550, A: 900, hB: 900 } }, // CONFERIR: valor típico de mercado (conferir)
      { id: 'pia100', nome: 'Pia 1000 × 550 (0,90 m)', valores: { L: 1000, P: 550, A: 900, hB: 900 } }, // CONFERIR: valor típico de mercado (conferir)
      { id: 'pia140', nome: 'Pia 1400 × 600 (0,90 m)', valores: { L: 1400, P: 600, A: 900, hB: 900 } }, // CONFERIR: valor típico de mercado (conferir)
    ],
    tipoPadrao: 'pia120',
  }),
  {
    ligacoes: [
      ligacaoPonto('agua_fria', 'Entrada de água fria', 'agua_fria', 'Água fria', 'entrada', ['L / 2 - 75', 'P', 'hAF'], ['0', '1', '0'], '20'), // CONFERIR: valor típico de mercado (conferir)
      ligacaoPonto('agua_quente', 'Entrada de água quente', 'agua_quente', 'Água quente', 'entrada', ['L / 2 + 75', 'P', 'hAQ'], ['0', '1', '0'], '22'), // CONFERIR: valor típico de mercado (conferir)
      ligacaoPonto('esgoto', 'Saída de esgoto', 'esgoto', 'Esgoto primário', 'saida', ['L / 2', 'P', 'hEsg'], ['0', '1', '0'], '50'), // CONFERIR: valor típico de mercado (conferir)
    ],
    simbolos: [simboloPiaCozinhaPlanta()],
    corpos: corposPiaCozinha(),
    ifc: 'IFCSANITARYTERMINAL',
  },
);

export const FAMILIA_TANQUE_LAVAR: Familia = comMep(
  nova({
    id: 'fam_tanque_lavar',
    nome: 'Tanque de lavar roupa',
    categoria: 'loucas',
    disciplina: 'hidrossanitario',
    descricao:
      'Tanque de lavar roupa de louça com coluna: esfregador moldado, ladrão, válvula, sifão e torneira de mesa com engate até o ponto da parede (com o ponto acima do tanque, a torneira passa a ser de parede). A frente fica em y = 0 e a parede em y = P, de onde saem a água fria e o esgoto.',
    etiqueta: 'louca',
    parametros: [
      comprimento('L', 'Largura', 600, 500, 800, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('P', 'Profundidade', 550, 450, 650, 5), // CONFERIR: valor típico de mercado (conferir)
      comprimento('A', 'Altura do topo', 850, 700, 1000, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('cA', 'Altura da cuba', 300, 250, 400, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('e', 'Espessura da parede da cuba', 8, 5, 15, 1), // CONFERIR: valor típico de mercado (conferir)
      comprimento('hAF', 'Altura do ponto de água fria', 650, 0, 1500, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('hEsg', 'Altura do ponto de esgoto', 500, 0, 1500, 10), // CONFERIR: valor típico de mercado (conferir)
    ],
    pecas: [
      bloco('coluna', 'Coluna', 'L / 4', 'P / 4', '0', 'L / 2', 'P / 2', 'A - cA', CE),
      chapaZ('fundo', 'Fundo da cuba', 'base', 'e', 'e', 'A - cA', 'L - 2 * e', 'P - 2 * e', 'e', CE),
      placaY('frente', 'Parede frontal', 'painel', '0', '0', 'A - cA', 'L', 'cA', 'e', CE),
      placaY('traseira', 'Parede traseira', 'painel', '0', 'P - e', 'A - cA', 'L', 'cA', 'e', CE),
      placaX('esquerda', 'Parede esquerda', 'lateral', '0', 'e', 'A - cA', 'P - 2 * e', 'cA', 'e', CE),
      placaX('direita', 'Parede direita', 'lateral', 'L - e', 'e', 'A - cA', 'P - 2 * e', 'cA', 'e', CE),
    ],
    tipos: [
      { id: 'tanque50', nome: 'Tanque 500 × 500 × 850', valores: { L: 500, P: 500, A: 850, cA: 280 } }, // CONFERIR: valor típico de mercado (conferir)
      { id: 'tanque60', nome: 'Tanque 600 × 550 × 850', valores: { L: 600, P: 550, A: 850, cA: 300 } }, // CONFERIR: valor típico de mercado (conferir)
      { id: 'tanque80', nome: 'Tanque 800 × 600 × 850', valores: { L: 800, P: 600, A: 850, cA: 320 } }, // CONFERIR: valor típico de mercado (conferir)
    ],
    tipoPadrao: 'tanque60',
  }),
  {
    ligacoes: [
      ligacaoPonto('agua_fria', 'Entrada de água fria', 'agua_fria', 'Água fria', 'entrada', ['L / 2', 'P', 'hAF'], ['0', '1', '0'], '20'), // CONFERIR: valor típico de mercado (conferir)
      ligacaoPonto('esgoto', 'Saída de esgoto', 'esgoto', 'Esgoto primário', 'saida', ['L / 2', 'P', 'hEsg'], ['0', '1', '0'], '40'), // CONFERIR: valor típico de mercado (conferir)
    ],
    simbolos: [simboloTanqueLavarPlanta()],
    corpos: corposTanqueLouca(),
    ifc: 'IFCSANITARYTERMINAL',
  },
);

export const FAMILIA_MAQUINA_LAVAR_ROUPA: Familia = comMep(
  nova({
    id: 'fam_maquina_lavar_roupa',
    nome: 'Máquina de lavar roupa',
    categoria: 'loucas',
    disciplina: 'hidrossanitario',
    descricao:
      'Máquina de lavar roupa de carga frontal: corpo em bloco com porta circular na frente. A água fria e o esgoto vão para a parede (y = P), onde fica o tubo de espera do esgoto. Sem torneira nem sifão.',
    etiqueta: 'louca',
    parametros: [
      comprimento('L', 'Largura', 600, 550, 700, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('P', 'Profundidade', 650, 550, 750, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('A', 'Altura', 850, 800, 900, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('hAF', 'Altura do ponto de água fria', 600, 0, 1500, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('hEsg', 'Altura do ponto de esgoto', 900, 0, 1500, 10), // CONFERIR: valor típico de mercado (conferir)
      derivado('dP', 'Diâmetro da porta', 'min(L, A) * 0.55'),
    ],
    pecas: [
      bloco('corpo', 'Corpo', '0', '0', '0', 'L', 'P', 'A', EL),
      // Porta circular NA FRENTE: a elipse do contorno vive no plano da chapa, então a chapa é vertical (eixo y,
      // dP × dP) com 10 mm de espessura. O `bloco` do molde poria a elipse na planta (xy), não na frente.
      placaY('porta', 'Porta', 'porta', '(L - dP) / 2', '0', '(A - dP) / 2', 'dP', 'dP', '10', ME, { contorno: contornoElipse('dP', 'dP') }),
    ],
    tipos: [
      { id: 'maq60', nome: 'Máquina 600 × 650 × 850', valores: { L: 600, P: 650, A: 850 } }, // CONFERIR: valor típico de mercado (conferir)
      { id: 'maq70', nome: 'Máquina 700 × 700 × 900', valores: { L: 700, P: 700, A: 900 } }, // CONFERIR: valor típico de mercado (conferir)
    ],
    tipoPadrao: 'maq60',
  }),
  {
    ligacoes: [
      ligacaoPonto('agua_fria', 'Entrada de água fria', 'agua_fria', 'Água fria', 'entrada', ['L * 0.75', 'P', 'hAF'], ['0', '1', '0'], '20'), // CONFERIR: valor típico de mercado (conferir)
      ligacaoPonto('esgoto', 'Saída de esgoto', 'esgoto', 'Esgoto primário', 'saida', ['L * 0.25', 'P', 'hEsg'], ['0', '1', '0'], '50'), // CONFERIR: valor típico de mercado (conferir)
    ],
    simbolos: [
      simboloComMascara(
        [['0', '0'], ['L', '0'], ['L', 'P'], ['0', 'P']],
        [{ tipo: 'circulo', centro: ['L / 2', 'P / 2'], raio: 'dP / 2' }, { tipo: 'linha', de: ['0', 'P * 0.2'], ate: ['L', 'P * 0.2'] }],
      ),
    ],
    corpos: corposMaquinaLavar(),
    ifc: 'IFCSANITARYTERMINAL',
  },
);

/** Aparelhos de cozinha e serviço (ficha M40), na ordem da ficha. */
export const APARELHOS_COZINHA_SERVICO: Familia[] = [FAMILIA_PIA_COZINHA, FAMILIA_TANQUE_LAVAR, FAMILIA_MAQUINA_LAVAR_ROUPA];
