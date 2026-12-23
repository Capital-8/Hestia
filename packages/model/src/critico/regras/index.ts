import type { Regra } from '../tipos.ts';
import { REGRAS_CIRCULACAO } from './circulacao.ts';
import { REGRAS_CONSTRUTIVO } from './construtivo.ts';
import { REGRAS_DIMENSOES } from './dimensoes.ts';
import { REGRAS_ESCADA_CHEGADA } from './escadaChegada.ts';
import { REGRAS_FLUXO } from './fluxo.ts';
import { REGRAS_FUNCIONAIS } from './funcional.ts';
import { REGRAS_LUZ_AR } from './luzAr.ts';
import { REGRAS_MOBILIARIO } from './mobiliario.ts';
import { REGRAS_MOVEIS_QUARTO } from './moveisQuarto.ts';
import { REGRAS_LOTE } from './lote.ts';
import { REGRAS_PORTAS } from './portas.ts';
import { REGRAS_RACIONALIDADE } from './racionalidade.ts';
import { REGRAS_REPROVACAO } from './reprovacoes.ts';
import { REGRAS_PRIVACIDADE } from './privacidade.ts';
import { REGRAS_VERTICAIS } from './verticais.ts';

export const TODAS_AS_REGRAS: readonly Regra[] = [
  ...REGRAS_DIMENSOES,
  ...REGRAS_LUZ_AR,
  ...REGRAS_PRIVACIDADE,
  ...REGRAS_CIRCULACAO,
  ...REGRAS_FLUXO,
  ...REGRAS_FUNCIONAIS,
  ...REGRAS_VERTICAIS,
  ...REGRAS_ESCADA_CHEGADA,
  ...REGRAS_MOBILIARIO,
  ...REGRAS_PORTAS,
  ...REGRAS_RACIONALIDADE,
  ...REGRAS_REPROVACAO,
  ...REGRAS_MOVEIS_QUARTO,
  ...REGRAS_LOTE,
  ...REGRAS_CONSTRUTIVO,
];

export * from './dimensoes.ts';
export * from './luzAr.ts';
export * from './privacidade.ts';
export * from './circulacao.ts';
export * from './fluxo.ts';
export * from './funcional.ts';
export * from './verticais.ts';
export * from './escadaChegada.ts';
export * from './mobiliario.ts';
export * from './portas.ts';
export * from './racionalidade.ts';
export * from './construtivo.ts';
export * from './reprovacoes.ts';
export * from './moveisQuarto.ts';
export * from './lote.ts';
export { moveisDoAmbiente, rotuloUso, vizinhos } from './util.ts';
