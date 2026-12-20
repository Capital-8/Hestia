import { TRECHO_MINIMO_ENTRE_CONEXOES } from './conformidadeConexoes.ts';
import type { TipoTubulacao } from './tiposTubulacao.ts';

/*
 * Tipos de água fria (ficha 031): o tubo reto genérico de água fria (fichas F2, peças fam_agua_fria_*) e o tubo soldável
 * com bolsa e ponta (catálogo). Bitolas e peças: valor típico de mercado (conferir), dado editável. O tubo cortado soldável
 * mantém o tipo pvc_soldavel original, sem mudança de comportamento.
 */
export const TIPOS_AGUA_FRIA: readonly TipoTubulacao[] = [
  {
    id: 'agua_fria_soldavel',
    rotulo: 'Água fria PVC soldável',
    dominio: 'agua_fria',
    linha: 'água fria PVC soldável',
    bitolas: [20, 25, 32, 40, 50, 60, 75, 85, 110],
    trechoMinimoEntreConexoes: TRECHO_MINIMO_ENTRE_CONEXOES,
    paresDiretos: [],
    regras: {
      tubo: 'fam_tubo_agua_fria',
      curva90: 'fam_agua_fria_joelho90',
      curva45: 'fam_agua_fria_joelho45',
      te: 'fam_agua_fria_te',
      juncao45: '',
      luva: 'fam_agua_fria_luva',
      reducao: 'fam_agua_fria_reducao',
      tampao: '',
      registro: 'fam_agua_fria_registro_gaveta',
      valvula: 'fam_agua_fria_registro_pressao',
    },
  },
  {
    id: 'pvc_soldavel_bolsa',
    rotulo: 'Água fria soldável (bolsa e ponta)',
    dominio: 'agua_fria',
    linha: 'água fria soldável',
    bitolas: [20, 25, 32, 40, 50, 60, 75, 85, 110],
    trechoMinimoEntreConexoes: TRECHO_MINIMO_ENTRE_CONEXOES,
    paresDiretos: [],
    regras: {
      tubo: 'fam_pvc_soldavel_tubo',
      curva90: 'fam_pvc_soldavel_joelho90',
      curva45: 'fam_pvc_soldavel_joelho45',
      te: 'fam_pvc_soldavel_te',
      juncao45: '',
      luva: 'fam_pvc_soldavel_luva',
      reducao: 'fam_pvc_soldavel_luva_reducao',
      tampao: 'fam_pvc_soldavel_tampao',
    },
  },
];
