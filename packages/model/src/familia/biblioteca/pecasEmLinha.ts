import type { Familia, Parametro } from '../tipos.ts';
import { corposRegistroRealista, simboloRegistroPlanta } from './mepCorposHidro.ts';
import { derivado } from './novosApoio.ts';
import { dimensao, encaixeDe, familiaAgua, ligacaoAgua, mm, parametroDe, parametroDn, parametroEncaixe, parametroEspessura, tiposPorDn } from './tuboAguaFriaApoio.ts';

/*
 * Peças em linha de água fria (ficha M16): registro de esfera e válvula de retenção. Copiado do registro de gaveta: corpo cilíndrico
 * de eixo X entre as duas pontas soldáveis (A em −X e B em +X, saindo para fora). Esfera: alavanca em vez de volante (haste + barra
 * horizontal). Retenção: tampa de inspeção vertical, sem haste; o sentido do fluxo (de A para B) fica só na descrição.
 * Caixa nominal: L no eixo X, A no eixo Z (topo da alavanca/tampa), P no eixo Y. Medidas de alavanca e tampa são CONFERIR (catálogo).
 */

const DISTANCIA_EIXO_PONTA = derivado('Ce', 'Distância eixo-ponta', 'De / 2 + Lf');

/** Parâmetros comuns às duas peças (bitola, pontas, corpo), com o diâmetro do corpo próprio de cada peça. */
function parametrosRegistro(diametroCorpo: Parametro): Parametro[] {
  return [
    parametroDn('DN', 'Diâmetro nominal (DN)', 25),
    parametroDe('DN'),
    parametroEspessura('DN'),
    parametroEncaixe('DN'),
    DISTANCIA_EIXO_PONTA,
    diametroCorpo,
    dimensao('L', 'Largura'),
    dimensao('A', 'Altura'),
    dimensao('P', 'Profundidade'),
  ];
}

/** Ligações nas duas pontas soldáveis, saindo do corpo em −X e +X. */
const ligacoesRegistro = () => [
  ligacaoAgua('a', 'Ponta A', ['0 - Ce', '0', '0'], ['-1', '0', '0'], 'De'),
  ligacaoAgua('b', 'Ponta B', ['Ce', '0', '0'], ['1', '0', '0'], 'De'),
];

/** Caixa nominal por DN: comprimento dn + 2 Lf, altura `altura` × dn (topo da peça), profundidade `prof` × dn. */
const caixaRegistro = (altura: number, prof: number) => (dn: number): Record<string, number> => ({
  L: mm(dn + 2 * encaixeDe(dn)),
  A: mm(altura * dn),
  P: mm(prof * dn),
});

export const FAMILIA_AGUA_FRIA_REGISTRO_ESFERA: Familia = {
  ...familiaAgua({
    id: 'fam_agua_fria_registro_esfera',
    nome: 'Registro de esfera de água fria',
    categoria: 'conexao_tubo',
    descricao: 'Registro de esfera de água fria: corpo cilíndrico com duas pontas soldáveis (A e B), haste e alavanca horizontal no topo. Maciço na v1.',
    parametros: [...parametrosRegistro(derivado('Dc', 'Diâmetro do corpo', 'De * 1.6')), derivado('Hh', 'Altura da haste', 'De * 0.6'), derivado('Hv', 'Espessura da alavanca', 'De * 0.3'), derivado('Dv', 'Comprimento da alavanca', 'De * 2.2')],
    corpos: corposRegistroRealista('esfera', 'mat_pvc_marrom', 'mat_vermelho_incendio'),
    ligacoes: ligacoesRegistro(),
    ifc: { classe: 'IFCVALVE' },
    tipos: tiposPorDn(caixaRegistro(2.0, 2.2)),
    tipoPadrao: 'dn25',
  }),
  simbolos: [simboloRegistroPlanta('RE')],
};

export const FAMILIA_AGUA_FRIA_VALVULA_RETENCAO: Familia = {
  ...familiaAgua({
    id: 'fam_agua_fria_valvula_retencao',
    nome: 'Válvula de retenção de água fria',
    categoria: 'conexao_tubo',
    descricao: 'Válvula de retenção de água fria: corpo cilíndrico com duas pontas soldáveis (A e B) e tampa de inspeção no topo. Fluxo de A para B. Maciça na v1.',
    parametros: parametrosRegistro(derivado('Dc', 'Diâmetro do corpo', 'De * 1.5')),
    corpos: corposRegistroRealista('retencao', 'mat_pvc_marrom', 'mat_latao'),
    ligacoes: ligacoesRegistro(),
    ifc: { classe: 'IFCVALVE', tipoPredefinido: 'CHECK' },
    tipos: tiposPorDn(caixaRegistro(1.7, 1.5)),
    tipoPadrao: 'dn25',
  }),
  simbolos: [simboloRegistroPlanta('VR')],
};

export const PECAS_EM_LINHA: Familia[] = [FAMILIA_AGUA_FRIA_REGISTRO_ESFERA, FAMILIA_AGUA_FRIA_VALVULA_RETENCAO];
