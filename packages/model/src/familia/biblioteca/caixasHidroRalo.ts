import type { Familia } from '../tipos.ts';
import type { Corpo } from '../tiposCorpo.ts';
import { corpoCaixa, familiaCaixa, ligacaoCaixa, parametrosRalo, parametrosSifao, tiposRalo } from './caixasHidroApoio.ts';
import { corposGrelhaRaloCentrado } from './mepCorposHidro.ts';
import { simboloCircularComMascara } from './mepCorposLoucas.ts';

/*
 * Ralos (ficha F3): seco e sifonado. A cuba é REVOLUÇÃO de um perfil retangular (anel de parede, 64 segmentos); a grelha é um
 * disco maciço na tampa (CONFERIR: a grelha perfurada não é modelada). No sifonado, o trecho curvo é VARREDURA de um anel com
 * curva de 90° (raio = De), descendo e virando para a saída em +X. Medidas em mm; o diâmetro do ralo é L.
 */

/** Cuba do ralo: revolução de um perfil retangular [L/2 − e, L/2] × [0, A] em 360°. */
function cubaRalo(): Corpo {
  return corpoCaixa(
    'cuba',
    'Cuba do ralo',
    'corpo',
    {
      tipo: 'revolucao',
      perfil: {
        tipo: 'poligono',
        pontos: [
          ['L / 2 - e', '0'],
          ['L / 2', '0'],
          ['L / 2', 'A'],
          ['L / 2 - e', 'A'],
        ],
      },
      angulo: '360',
      segmentos: '64',
    },
    { origem: ['0', '0', '0'] },
  );
}

export const FAMILIA_RALO_SECO: Familia = familiaCaixa({
  id: 'fam_ralo_seco',
  nome: 'Ralo seco',
  descricao: 'Ralo seco de piso: cuba cilíndrica com grelha metálica vazada e saída vertical no fundo, no DN do tipo. CONFERIR dimensões.',
  parametros: parametrosRalo(),
  tipos: tiposRalo(),
  tipoPadrao: 'dn50',
  corpos: [cubaRalo(), ...corposGrelhaRaloCentrado()],
  ligacoes: [
    ligacaoCaixa('saida', 'Saída (fundo)', 'saida', ['0', '0', '0'], ['0', '0', '-1']),
    ligacaoCaixa('entrada_esq', 'Entrada lateral (esquerda)', 'entrada', ['0 - L / 2', '0', 'A * 0.45'], ['-1', '0', '0'], '40'),
    ligacaoCaixa('entrada_dir', 'Entrada lateral (direita)', 'entrada', ['L / 2', '0', 'A * 0.45'], ['1', '0', '0'], '40'),
    ligacaoCaixa('entrada_frente', 'Entrada lateral (frontal)', 'entrada', ['0', '0 - L / 2', 'A * 0.45'], ['0', '-1', '0'], '40'),
    ligacaoCaixa('entrada_tras', 'Entrada lateral (traseira)', 'entrada', ['0', 'L / 2', 'A * 0.45'], ['0', '1', '0'], '40'),
  ],
  simbolos: [
    simboloCircularComMascara('0', '0', 'L / 2', 'L / 2', [
      { tipo: 'circulo', centro: ['0', '0'], raio: 'L / 2 - e' },
      { tipo: 'linha', de: ['-L * 0.3', '0'], ate: ['L * 0.3', '0'] },
    ]),
  ],
  verificacoes: [{ id: 'diametroCabe', severidade: 'erro', condicao: 'DN > L', mensagem: 'DN {DN} maior que o diâmetro do ralo ({L} mm)' }],
});

/** Sifão do ralo: anel varrido por uma curva de 90° (descendo do fundo da cuba e virando para +X). */
const SIFAO: Corpo = corpoCaixa(
  'sifao',
  'Sifão (curva de 90°)',
  'conexao',
  {
    tipo: 'varredura',
    perfil: { tipo: 'anel', diametroExterno: 'De', diametroInterno: 'De - 2 * e' },
    caminho: {
      pontos: [
        ['0', '0', '0'],
        ['0', '0', '0 - Hc'],
        ['Lc', '0', '0 - Hc'],
      ],
      raios: ['Rc'],
      segmentosPorCurva: '12',
    },
  },
  { origem: ['0', '0', '0'] },
);

export const FAMILIA_RALO_SIFONADO: Familia = familiaCaixa({
  id: 'fam_ralo_sifonado',
  nome: 'Ralo sifonado',
  descricao: 'Ralo sifonado de piso: cuba com grelha maciça e sifão curvo de 90° para a saída em +X, no DN do tipo. CONFERIR dimensões.',
  parametros: [...parametrosRalo(), ...parametrosSifao()],
  tipos: tiposRalo(),
  tipoPadrao: 'dn50',
  corpos: [cubaRalo(), ...corposGrelhaRaloCentrado(), SIFAO],
  ligacoes: [
    ligacaoCaixa('saida', 'Saída lateral', 'saida', ['Lc', '0', '0 - Hc'], ['1', '0', '0']),
    ligacaoCaixa('saida_fundo', 'Saída inferior (fundo)', 'saida', ['0', '0', '0 - Hc'], ['0', '0', '-1']),
    ligacaoCaixa('entrada_esq', 'Entrada lateral (esquerda)', 'entrada', ['0 - L / 2', '0', 'A * 0.45'], ['-1', '0', '0'], '40'),
    ligacaoCaixa('entrada_frente', 'Entrada lateral (frontal)', 'entrada', ['0', '0 - L / 2', 'A * 0.45'], ['0', '-1', '0'], '40'),
    ligacaoCaixa('entrada_tras', 'Entrada lateral (traseira)', 'entrada', ['0', 'L / 2', 'A * 0.45'], ['0', '1', '0'], '40'),
  ],
  simbolos: [
    simboloCircularComMascara('0', '0', 'L / 2', 'L / 2', [
      { tipo: 'circulo', centro: ['0', '0'], raio: 'L / 2 - e' },
      { tipo: 'linha', de: ['-L * 0.3', '0'], ate: ['L * 0.3', '0'] },
      { tipo: 'linha', de: ['0', '-L * 0.3'], ate: ['0', 'L * 0.3'] },
      // Contorno da saída do sifão até a boca: é onde o tubo encosta na planta.
      { tipo: 'linha', de: ['L / 2', '0 - De / 2'], ate: ['Lc', '0 - De / 2'] },
      { tipo: 'linha', de: ['L / 2', 'De / 2'], ate: ['Lc', 'De / 2'] },
      { tipo: 'linha', de: ['Lc', '0 - De / 2'], ate: ['Lc', 'De / 2'] },
    ]),
  ],
  verificacoes: [
    { id: 'diametroCabe', severidade: 'erro', condicao: 'DN > L', mensagem: 'DN {DN} maior que o diâmetro do ralo ({L} mm)' },
    { id: 'alturaFecho', severidade: 'aviso', condicao: 'A < 2 * De', mensagem: 'Altura de {A} mm pouca para o fecho hídrico do sifão (CONFERIR)' },
  ],
});
