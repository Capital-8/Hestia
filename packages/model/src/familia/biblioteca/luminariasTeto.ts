import type { Familia, Parametro } from '../tipos.ts';
import type { Corpo, Ponto3 } from '../tiposCorpo.ts';
import { corpoEletrico, deEletrico, dimensao, ESPESSURA_CAIXA, familiaEletrica, ligacaoEletrica, parametroDnEletrico, tiposDn } from './eletricaApoio.ts';
import { diametroEntradaEletroduto } from './eletricaEntradas.ts';
import { simboloCaixaEsquematico } from './mepSimbolosEletrica.ts';
import { comprimento, derivado } from './novosApoio.ts';
import {
  circuloPerfil,
  corpoDifusor,
  corpoLuminaria,
  familiaLuminaria,
  ligacoesLuminaria,
  parametroEspessura,
  parametroHInst,
  parametrosComuns,
  parametrosFotometria,
  retanguloPerfil,
  simboloTeto,
  tiposLuminaria,
} from './luminariasApoio.ts';

/*
 * Luminárias de teto (ficha F6): plafon redondo, painel LED quadrado e retangular de embutir, spot embutido e pendente. A base
 * de cada uma é `hInst` (altura de instalação), com o difusor (papel `visor`) na face inferior, de espessura `E`. Os corpos
 * principais são revolução (plafon), extrusão (painéis e spot) e transição de círculos (cúpula do pendente, um cone). A
 * ligação de força sai do topo e a de eletroduto, do lado. Potência, fluxo e temperatura são valores TÍPICOS: CONFERIR.
 * Hospedagem `nivel`: o contrato ainda não tem `teto`, então a altura de instalação é o `hInst` (lacuna registrada na ficha).
 */

/** Entradas de eletroduto acrescentadas nas luminárias de teto (o fundo +Y já existe): esquerda, direita e frente. */
const LADOS_TETO = ['esq', 'dir', 'frente'] as const;

/** Plafon redondo: revolução do corpo (cilindro de raio L / 2) de `hInst + E` até o topo, com difusor circular embaixo. */
export const FAMILIA_PLAFON_REDONDO: Familia = familiaLuminaria({
  id: 'fam_luminaria_plafon_redondo',
  nome: 'Plafon redondo',
  descricao: 'Plafon de sobrepor redondo: corpo de revolução (cilindro de diâmetro L) e difusor circular na face inferior, a partir da altura de instalação hInst. Ponto de força no topo e eletroduto pela lateral. CONFERIR dimensões e fotometria.',
  hospedagem: 'nivel',
  parametros: [...parametrosComuns(), dimensao('L', 'Diâmetro', 300, 1000), dimensao('A', 'Altura', 100, 500), dimensao('P', 'Profundidade (igual ao diâmetro)', 300, 1000), parametroHInst(2500), parametroEspessura(), ...parametrosFotometria(18, 1600, 4000)],
  corpos: [
    corpoLuminaria('corpo', 'Corpo do plafon', { tipo: 'revolucao', perfil: retanguloPerfil('L / 2', 'A - E'), angulo: '360' }, { origem: ['L / 2', 'P / 2', 'hInst + E / 2 + A / 2'] }),
    corpoDifusor('difusor', 'Difusor', { tipo: 'extrusao', perfil: circuloPerfil('L - 10'), comprimento: 'E' }, { origem: ['L / 2', 'P / 2', 'hInst'] }),
  ],
  ligacoes: ligacoesLuminaria({ posicao: ['L / 2', 'P / 2', 'hInst + A'], direcao: ['0', '0', '1'] }, { posicao: ['L / 2', 'P', 'hInst + A / 2'], direcao: ['0', '1', '0'] }, LADOS_TETO),
  tipos: tiposLuminaria({ L: 300, A: 100, P: 300, hInst: 2500, E: 3, potencia: 18, fluxoLuminoso: 1600, temperaturaCor: 4000 }),
  simbolos: [simboloTeto()],
});

/** Corpo e difusor de um painel de embutir: caixa `L × P` de `A − E` acima do difusor `(L − 10) × (P − 10)` de espessura `E`. */
function corposPainel(): Corpo[] {
  return [
    corpoLuminaria('corpo', 'Caixa do painel', { tipo: 'extrusao', perfil: retanguloPerfil('L', 'P'), comprimento: 'A - E' }, { origem: ['L / 2', 'P / 2', 'hInst + E'] }),
    corpoDifusor('difusor', 'Difusor do painel', { tipo: 'extrusao', perfil: retanguloPerfil('L - 10', 'P - 10'), comprimento: 'E' }, { origem: ['L / 2', 'P / 2', 'hInst'] }),
  ];
}

/** Ligações do painel de embutir: força no topo e eletroduto lateral (em y = P). */
function ligacoesPainel() {
  return ligacoesLuminaria({ posicao: ['L / 2', 'P / 2', 'hInst + A'], direcao: ['0', '0', '1'] }, { posicao: ['L / 2', 'P', 'hInst + A / 2'], direcao: ['0', '1', '0'] }, LADOS_TETO);
}

/** Parâmetros de um painel (dimensões nominais, altura de instalação e espessura do difusor, fotometria). */
function parametrosPainel(L: number, P: number, fotometria: [number, number, number]): Parametro[] {
  return [...parametrosComuns(), dimensao('L', 'Largura', L, 2000), dimensao('A', 'Altura', 90, 300), dimensao('P', 'Profundidade', P, 2000), parametroHInst(2500), parametroEspessura(), ...parametrosFotometria(...fotometria)];
}

/** Painel LED quadrado de embutir (600 × 600), com difusor no fundo. */
export const FAMILIA_PAINEL_LED_QUADRADO: Familia = familiaLuminaria({
  id: 'fam_luminaria_painel_led_quadrado',
  nome: 'Painel LED quadrado',
  descricao: 'Painel LED quadrado de embutir (600 × 600 mm): caixa com difusor na face inferior, a partir de hInst. Ponto de força no topo e eletroduto pela lateral. CONFERIR dimensões e fotometria.',
  hospedagem: 'nivel',
  parametros: parametrosPainel(600, 600, [40, 4000, 4000]),
  corpos: corposPainel(),
  ligacoes: ligacoesPainel(),
  tipos: tiposLuminaria({ L: 600, A: 90, P: 600, hInst: 2500, E: 3, potencia: 40, fluxoLuminoso: 4000, temperaturaCor: 4000 }),
  simbolos: [simboloTeto()],
});

/** Painel LED retangular de embutir (1200 × 300), com difusor no fundo. */
export const FAMILIA_PAINEL_LED_RETANGULAR: Familia = familiaLuminaria({
  id: 'fam_luminaria_painel_led_retangular',
  nome: 'Painel LED retangular',
  descricao: 'Painel LED retangular de embutir (1200 × 300 mm): caixa com difusor na face inferior, a partir de hInst. Ponto de força no topo e eletroduto pela lateral. CONFERIR dimensões e fotometria.',
  hospedagem: 'nivel',
  parametros: parametrosPainel(1200, 300, [36, 3600, 4000]),
  corpos: corposPainel(),
  ligacoes: ligacoesPainel(),
  tipos: tiposLuminaria({ L: 1200, A: 90, P: 300, hInst: 2500, E: 3, potencia: 36, fluxoLuminoso: 3600, temperaturaCor: 4000 }),
  simbolos: [simboloTeto()],
});

/** Spot embutido: cilindro de diâmetro L de `A − E` e difusor circular de `(L − 6)` no fundo. */
export const FAMILIA_SPOT_EMBUTIDO: Familia = familiaLuminaria({
  id: 'fam_luminaria_spot_embutido',
  nome: 'Spot embutido',
  descricao: 'Spot de embutir de diâmetro L: cilindro com difusor circular na face inferior, a partir de hInst. Ponto de força no topo e eletroduto pela lateral. CONFERIR dimensões e fotometria.',
  hospedagem: 'nivel',
  parametros: [...parametrosComuns(), dimensao('L', 'Diâmetro', 90, 300), dimensao('A', 'Altura', 110, 300), dimensao('P', 'Profundidade (igual ao diâmetro)', 90, 300), parametroHInst(2500), parametroEspessura(), ...parametrosFotometria(7, 600, 3000)],
  corpos: [
    corpoLuminaria('corpo', 'Corpo do spot', { tipo: 'extrusao', perfil: circuloPerfil('L'), comprimento: 'A - E' }, { origem: ['L / 2', 'P / 2', 'hInst + E'] }),
    corpoDifusor('difusor', 'Difusor do spot', { tipo: 'extrusao', perfil: circuloPerfil('L - 6'), comprimento: 'E' }, { origem: ['L / 2', 'P / 2', 'hInst'] }),
  ],
  ligacoes: ligacoesLuminaria({ posicao: ['L / 2', 'P / 2', 'hInst + A'], direcao: ['0', '0', '1'] }, { posicao: ['L / 2', 'P', 'hInst + A / 2'], direcao: ['0', '1', '0'] }, LADOS_TETO),
  tipos: tiposLuminaria({ L: 90, A: 110, P: 90, hInst: 2500, E: 3, potencia: 7, fluxoLuminoso: 600, temperaturaCor: 3000 }),
  simbolos: [simboloTeto()],
});

/**
 * Pendente: cúpula em cone (transição de círculo de diâmetro L em baixo para L / 2 em cima), com difusor circular embaixo e cabo
 * de suspensão de 3 mm subindo de `hInst + A` por `HC`. Ponto de força no topo do cabo e eletroduto ao lado.
 */
export const FAMILIA_PENDENTE: Familia = familiaLuminaria({
  id: 'fam_luminaria_pendente',
  nome: 'Pendente',
  descricao: 'Pendente de cúpula cônica (diâmetro L embaixo, L / 2 em cima) com difusor, e cabo de suspensão de 3 mm de comprimento HC. Ponto de força no topo do cabo. CONFERIR dimensões, cabo e fotometria.',
  hospedagem: 'nivel',
  parametros: [...parametrosComuns(), dimensao('L', 'Diâmetro da base', 300, 1000), dimensao('A', 'Altura da cúpula', 150, 500), dimensao('P', 'Profundidade (igual ao diâmetro)', 300, 1000), comprimento('HC', 'Comprimento do cabo', 600, 1, 3000, 1), parametroHInst(1800), parametroEspessura(), ...parametrosFotometria(12, 1100, 3000)],
  corpos: [
    corpoLuminaria('cupula', 'Cúpula', { tipo: 'transicao', perfilA: circuloPerfil('L'), perfilB: circuloPerfil('L / 2'), comprimento: 'A - E' }, { origem: ['L / 2', 'P / 2', 'hInst + E'] }),
    corpoDifusor('difusor', 'Difusor do pendente', { tipo: 'extrusao', perfil: circuloPerfil('L - 10'), comprimento: 'E' }, { origem: ['L / 2', 'P / 2', 'hInst'] }),
    corpoLuminaria('cabo', 'Cabo de suspensão', { tipo: 'extrusao', perfil: circuloPerfil('3'), comprimento: 'HC' }, { origem: ['L / 2', 'P / 2', 'hInst + A'] }),
  ],
  ligacoes: ligacoesLuminaria({ posicao: ['L / 2', 'P / 2', 'hInst + A + HC'], direcao: ['0', '0', '1'] }, { posicao: ['L / 2 + De / 2', 'P / 2', 'hInst + A + HC'], direcao: ['0', '0', '1'] }, ['esq', 'dir']),
  tipos: tiposLuminaria({ L: 300, A: 150, P: 300, HC: 600, hInst: 1800, E: 3, potencia: 12, fluxoLuminoso: 1100, temperaturaCor: 3000 }),
  simbolos: [simboloTeto()],
});

/**
 * Caixa de luminária (ficha elet-caixas): caixa horizontal embutida atrás de plafon, painel ou spot embutido. A face
 * inferior/frente fica em z = 0 (encostada no forro) e o corpo sobe para +Z; todas as seis faces têm entrada de eletroduto
 * com bucha, cada uma no centro da face e apontando para fora. Dimensões típicas de mercado (100 × 100 × 50 mm, conferir).
 */
const CX_LUM_FACE: Ponto3 = ['-90', '0', '0'];
const CX_LUM_RX90: Ponto3 = ['90', '0', '0'];
const CX_LUM_RX180: Ponto3 = ['180', '0', '0'];
const CX_LUM_RY_POS: Ponto3 = ['0', '90', '0'];
const CX_LUM_RY_NEG: Ponto3 = ['0', '-90', '0'];
const CX_LUM_MAT = 'mat_pvc_cinza';

function corposCaixaLuminaria(): Corpo[] {
  const D = diametroEntradaEletroduto();
  const bucha = (id: string, origem: Ponto3, rotacao?: Ponto3): Corpo => ({
    ...corpoEletrico(id, `Bucha ${id}`, 'generico', { tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: `(${D}) + 7`, diametroInterno: D, segmentos: '16' }, comprimento: '4' }, { origem, ...(rotacao ? { rotacao } : {}) }),
    material: CX_LUM_MAT,
  });
  return [
    { ...corpoEletrico('parede', 'Parede da caixa de luminária', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: 'L', altura: 'P', espessura: 'e' }, comprimento: 'A - e' }, { origem: ['L / 2', 'P / 2', '0'] }), material: CX_LUM_MAT },
    { ...corpoEletrico('fundo', 'Fundo da caixa de luminária', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'L', altura: 'P', raioCanto: '4' }, comprimento: 'e' }, { origem: ['L / 2', 'P / 2', 'A - e'] }), material: CX_LUM_MAT },
    bucha('bucha_esq', ['0', 'P / 2', 'A / 2'], CX_LUM_RY_POS),
    bucha('bucha_dir', ['L', 'P / 2', 'A / 2'], CX_LUM_RY_NEG),
    bucha('bucha_frente', ['L / 2', '0', 'A / 2'], CX_LUM_FACE),
    bucha('bucha_tras', ['L / 2', 'P', 'A / 2'], CX_LUM_RX90),
    bucha('bucha_base', ['L / 2', 'P / 2', '0']),
    bucha('bucha_fundo', ['L / 2', 'P / 2', 'A'], CX_LUM_RX180),
  ];
}

const ENTRADAS_CAIXA_LUMINARIA: ReadonlyArray<{ id: string; nome: string; pos: Ponto3; dir: Ponto3 }> = [
  { id: 'eletroduto_esq', nome: 'Entrada de eletroduto: esquerda', pos: ['0', 'P / 2', 'A / 2'], dir: ['-1', '0', '0'] },
  { id: 'eletroduto_dir', nome: 'Entrada de eletroduto: direita', pos: ['L', 'P / 2', 'A / 2'], dir: ['1', '0', '0'] },
  { id: 'eletroduto_frente', nome: 'Entrada de eletroduto: frente', pos: ['L / 2', '0', 'A / 2'], dir: ['0', '-1', '0'] },
  { id: 'eletroduto_tras', nome: 'Entrada de eletroduto: trás', pos: ['L / 2', 'P', 'A / 2'], dir: ['0', '1', '0'] },
  { id: 'eletroduto_base', nome: 'Entrada de eletroduto: base', pos: ['L / 2', 'P / 2', '0'], dir: ['0', '0', '-1'] },
  { id: 'eletroduto_fundo', nome: 'Entrada de eletroduto: fundo', pos: ['L / 2', 'P / 2', 'A'], dir: ['0', '0', '1'] },
];

export const ID_CAIXA_LUMINARIA = 'fam_caixa_luminaria';

export const FAMILIA_CAIXA_LUMINARIA: Familia = {
  ...familiaEletrica({
    id: ID_CAIXA_LUMINARIA,
    nome: 'Caixa de luminária',
    categoria: 'dispositivo_eletrico',
    descricao: 'Caixa de luminária para embutir atrás de plafon, painel ou spot (100 × 100 × 50 mm típicos, conferir): parede, fundo, buchas e entradas de eletroduto nas quatro laterais, na base e no fundo, cada uma no centro da face e apontando para fora. Embutida no forro, com a frente em z = 0.',
    hospedagem: 'nivel',
    parametros: [parametroDnEletrico([20, 25], 20), deEletrico(), dimensao('L', 'Largura', 100), dimensao('A', 'Altura', 50), dimensao('P', 'Profundidade', 100), derivado('e', 'Espessura da parede', ESPESSURA_CAIXA)],
    corpos: corposCaixaLuminaria(),
    ligacoes: ENTRADAS_CAIXA_LUMINARIA.map((e) => ligacaoEletrica(e.id, e.nome, 'eletroduto', e.pos, e.dir, { diametro: diametroEntradaEletroduto() })),
    simbolos: [simboloCaixaEsquematico('4x4')],
    ifc: { classe: 'IFCJUNCTIONBOX', tipoPredefinido: 'POWER' },
    tipos: tiposDn([20, 25], () => ({ L: 100, A: 50, P: 100 })),
    tipoPadrao: 'dn20',
  }),
  montagemTeto: { modo: 'embutida', espessuraMm: 0 },
};

/** Caixas de luminária (ficha elet-caixas), registradas à parte de LUMINARIAS_TETO, que tem ids fechados por teste. */
export const CAIXAS_LUMINARIA: Familia[] = [FAMILIA_CAIXA_LUMINARIA];

/** Luminárias de teto da ficha F6, na ordem de apresentação. */
export const LUMINARIAS_TETO: Familia[] = [FAMILIA_PLAFON_REDONDO, FAMILIA_PAINEL_LED_QUADRADO, FAMILIA_PAINEL_LED_RETANGULAR, FAMILIA_SPOT_EMBUTIDO, FAMILIA_PENDENTE];
