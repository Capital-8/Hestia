import type { Familia } from '../tipos.ts';
import { BARRAS_APOIO } from './barrasApoio.ts';
import { CABIDES_BANHEIRO } from './cabideBanheiro.ts';
import { EXAUSTORES_BANHEIRO } from './exaustorBanheiro.ts';
import { FILTROS_BARRO } from './filtroBarro.ts';
import { PURIFICADORES_AGUA } from './purificadorAgua.ts';
import { SABONETEIRAS } from './saboneteira.ts';
import { TANQUINHOS } from './tanquinho.ts';
import { VARAIS } from './varalRoupas.ts';

/** Peças de banheiro, cozinha e lavanderia sem ponto de instalação fixo (entram na biblioteca base). */
export const FALTANTES_BANHO_COZINHA: readonly Familia[] = [...BARRAS_APOIO, ...CABIDES_BANHEIRO, ...SABONETEIRAS, ...FILTROS_BARRO, ...TANQUINHOS, ...VARAIS];

/** Peças com ponto de instalação (água, energia ou duto): entram na biblioteca de instalações. */
export const FALTANTES_BANHO_COZINHA_MEP: readonly Familia[] = [...EXAUSTORES_BANHEIRO, ...PURIFICADORES_AGUA];
