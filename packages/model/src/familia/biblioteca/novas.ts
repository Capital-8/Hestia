import type { Familia } from '../tipos.ts';
import { CONJUNTOS } from './conjuntos.ts';
import { MARCENARIA_NOVA } from './marcenariaNovos.ts';
import { EQUIPAMENTOS_COZINHA } from './equipamentosCozinha.ts';
import { EQUIPAMENTOS_OUTROS } from './equipamentosOutros.ts';
import { GENERICOS_NOVOS, LOUCAS_NOVAS } from './genericosLoucas.ts';
import { SOFAS_CAMAS } from './sofasCamas.ts';
import { ASSENTOS_NOVOS } from './assentos.ts';
import { MESAS_APOIO } from './mesasApoio.ts';
import { MESAS_ESCRITORIO } from './mesasEscritorio.ts';
import { MESAS_JANTAR } from './mesasJantar.ts';
import { BOX_BANHO } from './banhoBox.ts';
import { CHURRASQUEIRAS } from './gourmetChurrasqueira.ts';
import { ESPREGUICADEIRAS } from './externoEspreguicadeira.ts';
import { ESPREGUICADEIRAS_PRAINHA } from './externoEspreguicadeiraPrainha.ts';
import { CLOSET_ACESSORIOS } from './closetAcessorios.ts';
import { ADEGAS } from './adegaClimatizada.ts';
import { DEPURADORES } from './cozinhaDepurador.ts';
import { SECADORAS } from './lavanderiaSecadora.ts';

/** Famílias novas da Biblioteca (fichas "famílias novas"), agrupadas por arquivo. */
export const NOVAS: Familia[] = [...MESAS_JANTAR, ...MESAS_APOIO, ...MESAS_ESCRITORIO, ...ASSENTOS_NOVOS, ...SOFAS_CAMAS, ...CONJUNTOS, ...MARCENARIA_NOVA, ...EQUIPAMENTOS_COZINHA, ...EQUIPAMENTOS_OUTROS, ...GENERICOS_NOVOS, ...LOUCAS_NOVAS, ...BOX_BANHO, ...CHURRASQUEIRAS, ...ESPREGUICADEIRAS, ...ESPREGUICADEIRAS_PRAINHA, ...CLOSET_ACESSORIOS, ...ADEGAS, ...DEPURADORES, ...SECADORAS];
