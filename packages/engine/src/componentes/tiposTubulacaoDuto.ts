import { TRECHO_MINIMO_ENTRE_CONEXOES } from './conformidadeConexoes.ts';
import type { TipoTubulacao } from './tiposTubulacao.ts';

/*
 * Tipos de tubulação de duto (ficha 031): no tubo reto o comprimento é o parâmetro P (seção L × A); a bitola é a seção fixa
 * do tipo da família (sem DN). Peças da biblioteca: curvas 90° e 45°, tê, redução e luva (junta) entre trechos.
 */
export const TIPOS_DUTO: readonly TipoTubulacao[] = [
  {
    id: 'duto_retangular',
    rotulo: 'Duto retangular',
    dominio: 'ar_insuflamento',
    linha: 'duto retangular',
    bitolas: null,
    trechoMinimoEntreConexoes: TRECHO_MINIMO_ENTRE_CONEXOES,
    paresDiretos: [],
    semConexoes: false,
    regras: {
      tubo: 'fam_duto_retangular',
      curva90: 'fam_duto_curva_retangular',
      curva45: 'fam_duto_curva45_retangular',
      te: 'fam_duto_te_retangular',
      juncao45: '',
      luva: 'fam_duto_luva_retangular',
      reducao: 'fam_duto_reducao_retangular',
      tampao: '',
    },
  },
  {
    id: 'duto_redondo',
    rotulo: 'Duto redondo',
    dominio: 'ar_insuflamento',
    linha: 'duto redondo',
    bitolas: null,
    trechoMinimoEntreConexoes: TRECHO_MINIMO_ENTRE_CONEXOES,
    paresDiretos: [],
    semConexoes: false,
    regras: {
      tubo: 'fam_duto_redondo',
      curva90: 'fam_duto_curva_redonda',
      curva45: 'fam_duto_curva45_redonda',
      te: 'fam_duto_te_redondo',
      juncao45: '',
      luva: 'fam_duto_luva_redonda',
      reducao: 'fam_duto_reducao',
      tampao: '',
    },
  },
];
