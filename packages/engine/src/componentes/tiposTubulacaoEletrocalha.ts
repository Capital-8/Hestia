import { TRECHO_MINIMO_ENTRE_CONEXOES } from './conformidadeConexoes.ts';
import type { TipoTubulacao } from './tiposTubulacao.ts';

/*
 * Tipos de tubulação de eletrocalha e leito de cabos (ficha M30 + ficha 031). Bitolas (DN) não se aplicam: a seção é retangular,
 * definida pelo tipo da família. Peça que a linha não tem fica com id vazio: o encontro vira aviso, nunca uma peça inventada.
 */
// CONFERIR: comprimento de barra segue a nota `barra.comprimentoTubo`.
export const TIPOS_ELETROCALHA: readonly TipoTubulacao[] = [
  {
    id: 'eletrocalha_metalica',
    rotulo: 'Eletrocalha metálica',
    dominio: 'eletrocalha',
    linha: 'eletrocalha metálica',
    bitolas: null,
    trechoMinimoEntreConexoes: TRECHO_MINIMO_ENTRE_CONEXOES,
    paresDiretos: [],
    comprimentoBarraDaNota: true,
    semConexoes: false, // sem DN: a calha é de seção retangular, o tipo não restringe bitola
    regras: {
      tubo: 'fam_eletrocalha_reta',
      curva90: 'fam_eletrocalha_curva',
      curva45: 'fam_eletrocalha_curva45',
      te: 'fam_eletrocalha_te',
      juncao45: '',
      luva: '',
      reducao: '',
      tampao: '',
    },
  },
  {
    id: 'eletrocalha_perfurada',
    rotulo: 'Eletrocalha perfilada',
    dominio: 'eletrocalha',
    linha: 'eletrocalha perfilada',
    bitolas: null,
    trechoMinimoEntreConexoes: TRECHO_MINIMO_ENTRE_CONEXOES,
    paresDiretos: [],
    comprimentoBarraDaNota: true,
    semConexoes: false,
    regras: {
      tubo: 'fam_eletrocalha_perfurada_reta',
      curva90: 'fam_eletrocalha_perfurada_curva',
      curva45: 'fam_eletrocalha_perfurada_curva45',
      te: 'fam_eletrocalha_perfurada_te',
      juncao45: '',
      luva: '',
      reducao: '',
      tampao: '',
    },
  },
  {
    id: 'leito_cabos',
    rotulo: 'Leito de cabos',
    dominio: 'eletrocalha',
    linha: 'leito de cabos',
    bitolas: null,
    trechoMinimoEntreConexoes: TRECHO_MINIMO_ENTRE_CONEXOES,
    paresDiretos: [],
    comprimentoBarraDaNota: true,
    semConexoes: false,
    regras: {
      tubo: 'fam_leito_cabos_reta',
      curva90: 'fam_leito_cabos_curva',
      curva45: 'fam_leito_cabos_curva45',
      te: 'fam_leito_cabos_te',
      juncao45: '',
      luva: '',
      reducao: '',
      tampao: '',
    },
  },
];
