import type { Familia, Parametro } from '../tipos.ts';
import { corposRegistroRealista, simboloRegistroPlanta } from './mepCorposHidro.ts';
import { derivado } from './novosApoio.ts';
import { dimensao, encaixeDe, familiaIncendio, ligacaoIncendio, mm, parametroDe, parametroDn, parametroEncaixe, parametroEspessura, tiposPorDn } from './tuboIncendioApoio.ts';

/*
 * Registro de incêndio (ficha M36). O registro tem corpo cilíndrico de diâmetro Dc = 1,6 De, com eixo em X: as pontas são as de
 * DN (ligações A em −X e B em +X, saindo para fora). Haste vertical (+Z) de diâmetro 0,5 De e volante circular (disco de
 * diâmetro Dv = 1,8 De) no topo. Maciço na v1. Caixa nominal: L no eixo X, A no eixo Z (topo do volante), P no eixo Y.
 * Dimensões de volante e haste são CONFERIR (catálogo). O registro de pressão NÃO entra nesta ficha.
 */

const DISTANCIA_EIXO_PONTA = derivado('Ce', 'Distância eixo-ponta', 'De / 2 + Lf');
const DIAMETRO_CORPO = derivado('Dc', 'Diâmetro do corpo', 'De * 1.6');
const ALTURA_HASTE = derivado('Hh', 'Altura da haste acima do eixo', 'De');
const ESPESSURA_VOLANTE = derivado('Hv', 'Espessura do volante', 'De * 0.3');
const DIAMETRO_VOLANTE = derivado('Dv', 'Diâmetro do volante', 'De * 1.8');

/** Parâmetros do registro (bitola, pontas, corpo, haste e volante). */
function parametrosRegistro(): Parametro[] {
  return [
    parametroDn('DN', 'Diâmetro nominal (DN)', 65),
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

/** Ligações nas duas pontas de DN, saindo do corpo em −X e +X. */
const ligacoesRegistro = () => [
  ligacaoIncendio('a', 'Ponta A', ['0 - Ce', '0', '0'], ['-1', '0', '0'], 'De'),
  ligacaoIncendio('b', 'Ponta B', ['Ce', '0', '0'], ['1', '0', '0'], 'De'),
];

/** Caixa nominal por DN: comprimento dn + 2 Lf, altura 2,1 dn (topo do volante), profundidade `prof` × dn. */
const caixaRegistro = (prof: number) => (dn: number): Record<string, number> => ({
  L: mm(dn + 2 * encaixeDe(dn)),
  A: mm(2.1 * dn),
  P: mm(prof * dn),
});

export const FAMILIA_INC_REGISTRO_GAVETA: Familia = {
  ...familiaIncendio({
    id: 'fam_inc_registro_gaveta',
    nome: 'Registro de gaveta de incêndio',
    categoria: 'conexao_tubo',
    descricao: 'Registro de gaveta para rede de incêndio: corpo cilíndrico com duas pontas de DN (A e B), haste e volante circular no topo. Maciço na v1. Valores típicos de mercado (conferir).',
    parametros: parametrosRegistro(),
    corpos: corposRegistroRealista('gaveta', 'mat_vermelho_incendio', 'mat_latao'),
    ligacoes: ligacoesRegistro(),
    ifc: { classe: 'IFCVALVE', tipoPredefinido: 'ISOLATING' },
    tipos: tiposPorDn(caixaRegistro(1.8)),
    tipoPadrao: 'dn65',
  }),
  simbolos: [simboloRegistroPlanta('RI')],
};
