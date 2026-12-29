import type { Familia, Parametro } from '../tipos.ts';
import { corposRegistroRealista, simboloRegistroPlanta } from './mepCorposHidro.ts';
import { derivado } from './novosApoio.ts';
import {
  dimensao,
  encaixeDe,
  familiaAguaQuente,
  ligacaoAguaQuente,
  mm,
  parametroDe,
  parametroDn,
  parametroEncaixe,
  parametroEspessura,
  tiposPorDn,
} from './tuboAguaQuenteApoio.ts';

/*
 * Registros de água quente em CPVC (ficha M34). Corpo cilíndrico de diâmetro Dc = 1,6 De, com eixo em X: as pontas são as
 * soldáveis de DN (ligações A em −X e B em +X, saindo para fora). Haste vertical (+Z) de diâmetro 0,5 De e volante no topo.
 * Gaveta: volante circular (disco de diâmetro Dv = 1,8 De). Pressão: volante em alavanca (retângulo de Dv × 0,4 De).
 * Ambos maciços na v1. Caixa nominal: L no eixo X, A no eixo Z (topo do volante), P no eixo Y. Dimensões de volante e haste
 * são valores típicos de mercado (conferir), a confirmar no catálogo.
 */

const DISTANCIA_EIXO_PONTA = derivado('Ce', 'Distância eixo-ponta', 'De / 2 + Lf');
const DIAMETRO_CORPO = derivado('Dc', 'Diâmetro do corpo', 'De * 1.6');
const ALTURA_HASTE = derivado('Hh', 'Altura da haste acima do eixo', 'De');
const ESPESSURA_VOLANTE = derivado('Hv', 'Espessura do volante', 'De * 0.3');
const DIAMETRO_VOLANTE = derivado('Dv', 'Diâmetro do volante', 'De * 1.8');

/** Parâmetros comuns aos dois registros (bitola, pontas, corpo, haste e volante). */
function parametrosRegistro(): Parametro[] {
  return [
    parametroDn('DN', 'Diâmetro nominal (DN)', 22),
    parametroDe('DN'),
    parametroEspessura('DN'),
    parametroEncaixe('DN'),
    DISTANCIA_EIXO_PONTA,
    DIAMETRO_CORPO,
    ALTURA_HASTE,
    ESPESSURA_VOLANTE,
    DIAMETRO_VOLANTE,
    dimensao('L', 'Largura'),
    dimensao('A', 'Altura'),
    dimensao('P', 'Profundidade'),
  ];
}

/** Ligações nas duas pontas soldáveis, saindo do corpo em −X e +X. */
const ligacoesRegistro = () => [
  ligacaoAguaQuente('a', 'Ponta A', ['0 - Ce', '0', '0'], ['-1', '0', '0'], 'De'),
  ligacaoAguaQuente('b', 'Ponta B', ['Ce', '0', '0'], ['1', '0', '0'], 'De'),
];

/** Caixa nominal por DN: comprimento dn + 2 Lf, altura 2,1 dn (topo do volante), profundidade `prof` × dn. */
const caixaRegistro = (prof: number) => (dn: number): Record<string, number> => ({
  L: mm(dn + 2 * encaixeDe(dn)),
  A: mm(2.1 * dn),
  P: mm(prof * dn),
});

export const FAMILIA_AQ_REGISTRO_GAVETA: Familia = {
  ...familiaAguaQuente({
    id: 'fam_aq_registro_gaveta',
    nome: 'Registro de gaveta de água quente (CPVC)',
    categoria: 'conexao_tubo',
    descricao: 'Registro de gaveta de CPVC para água quente: corpo cilíndrico com duas pontas soldáveis (A e B), haste e volante circular no topo. Maciço na v1.',
    parametros: parametrosRegistro(),
    corpos: corposRegistroRealista('gaveta', 'mat_latao', 'mat_vermelho_incendio'),
    ligacoes: ligacoesRegistro(),
    ifc: { classe: 'IFCVALVE', tipoPredefinido: 'ISOLATING' },
    tipos: tiposPorDn(caixaRegistro(1.8)),
    tipoPadrao: 'dn22',
  }),
  simbolos: [simboloRegistroPlanta('RG')],
};

export const FAMILIA_AQ_REGISTRO_PRESSAO: Familia = {
  ...familiaAguaQuente({
    id: 'fam_aq_registro_pressao',
    nome: 'Registro de pressão de água quente (CPVC)',
    categoria: 'conexao_tubo',
    descricao: 'Registro de pressão de CPVC para água quente: corpo cilíndrico com duas pontas soldáveis (A e B), haste e volante em alavanca no topo. Maciço na v1.',
    parametros: parametrosRegistro(),
    corpos: corposRegistroRealista('pressao', 'mat_latao', 'mat_cromado'),
    ligacoes: ligacoesRegistro(),
    ifc: { classe: 'IFCVALVE', tipoPredefinido: 'REGULATING' },
    tipos: tiposPorDn(caixaRegistro(1.6)),
    tipoPadrao: 'dn22',
  }),
  simbolos: [simboloRegistroPlanta('RP')],
};
