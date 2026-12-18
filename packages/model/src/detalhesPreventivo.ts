/*
 * Detalhes construtivos do projeto preventivo de incêndio (ficha prev-detalhes). Cada detalhe é uma vista de prancha com
 * desenho próprio e cotado, na escala da vista. As medidas são VALORES TÍPICOS (conferir): cada detalhe tem parâmetros
 * editáveis em mm e o desenho, as cotas e as notas acompanham o valor. Este módulo só descreve os detalhes (ids, escala e
 * parâmetros); o desenho fica no pacote `render` e a edição na tela de layout da prancha.
 */

import { t as translate, type Lang } from './i18n.ts';

export type DetalhePreventivoId =
  | 'placas-altura'
  | 'extintor-parede'
  | 'extintor-piso'
  | 'abrigo-mangueira'
  | 'registro-recalque'
  | 'abrigo-gas'
  | 'acionador-central';

/** Um parâmetro editável do detalhe, em mm. `rotuloChave` é a chave do texto nos sete idiomas (pacote `render`). */
export interface ParametroDetalhePreventivo {
  id: string;
  padrao: number;
  min: number;
  max: number;
  /** Passo da edição em mm. */
  passo: number;
}

export interface DefinicaoDetalhePreventivo {
  id: DetalhePreventivoId;
  /** Denominador da escala em que o detalhe nasce (1:20 → 20). */
  escala: number;
  parametros: readonly ParametroDetalhePreventivo[];
}

const p = (id: string, padrao: number, min: number, max: number, passo = 10): ParametroDetalhePreventivo => ({ id, padrao, min, max, passo });

/** Todos os detalhes, na ordem em que a lista da tela os mostra. Valores típicos (conferir pelo responsável técnico). */
export const DETALHES_PREVENTIVO: readonly DefinicaoDetalhePreventivo[] = [
  {
    id: 'placas-altura',
    escala: 25,
    parametros: [
      p('peDireito', 2800, 2300, 6000, 50),
      p('portaAltura', 2100, 1900, 2600, 10),
      p('portaLargura', 900, 700, 2000, 10),
      p('placaLargura', 250, 100, 800, 5),
      p('placaAltura', 160, 80, 600, 5),
      p('folgaVerga', 100, 0, 300, 5),
      p('luminariaAltura', 2300, 2100, 2500, 10),
    ],
  },
  {
    id: 'extintor-parede',
    escala: 20,
    parametros: [
      p('alcaAltura', 1200, 1000, 1600, 10),
      p('extintorAltura', 600, 350, 800, 10),
      p('extintorDiametro', 160, 100, 260, 5),
      p('placaTotal', 700, 400, 1000, 10),
      p('placaLargura', 250, 150, 400, 5),
      p('placaProibidoDiametro', 300, 150, 400, 10),
    ],
  },
  {
    id: 'extintor-piso',
    escala: 20,
    parametros: [
      p('suporteAltura', 150, 50, 400, 10),
      p('extintorAltura', 650, 400, 1000, 10),
      p('extintorDiametro', 170, 100, 260, 5),
      p('cintaAltura', 1000, 600, 1400, 10),
      p('placaAltura', 1800, 1400, 2200, 10),
      p('areaLado', 1000, 600, 1500, 50),
    ],
  },
  {
    id: 'abrigo-mangueira',
    escala: 20,
    parametros: [
      p('caixaLargura', 600, 400, 900, 10),
      p('caixaAltura', 900, 600, 1200, 10),
      p('caixaProfundidade', 170, 120, 300, 5),
      p('baseAltura', 1000, 200, 1500, 10),
      p('mangueiraDiametro', 40, 38, 65, 1),
    ],
  },
  {
    id: 'registro-recalque',
    escala: 10,
    parametros: [
      p('tampaLargura', 500, 400, 800, 10),
      p('tampaProfundidade', 300, 250, 600, 10),
      p('paredeAlvenaria', 150, 100, 250, 5),
      p('caixaInternaLargura', 500, 400, 900, 10),
      p('caixaInternaAltura', 400, 300, 700, 10),
      p('lastroBrita', 50, 30, 150, 5),
      p('concretoMagro', 50, 30, 150, 5),
      p('diametroDreno', 75, 50, 100, 5),
    ],
  },
  {
    id: 'abrigo-gas',
    escala: 20,
    parametros: [
      p('abrigoLargura', 1200, 800, 2000, 10),
      p('abrigoAltura', 900, 600, 1400, 10),
      p('abrigoProfundidade', 550, 400, 900, 10),
      p('paredeEspessura', 150, 100, 250, 5),
      p('ventilacaoLado', 100, 50, 200, 10),
      p('registroDistancia', 50, 30, 100, 5),
    ],
  },
  {
    id: 'acionador-central',
    escala: 20,
    parametros: [
      p('acionadorAltura', 1200, 900, 1350, 10),
      p('centralAltura', 1500, 1200, 1700, 10),
      p('sirenePisoAltura', 2200, 2000, 2600, 10),
      p('centralLargura', 300, 200, 500, 10),
      p('centralAlturaCaixa', 400, 250, 600, 10),
    ],
  },
];

const POR_ID: ReadonlyMap<string, DefinicaoDetalhePreventivo> = new Map(DETALHES_PREVENTIVO.map((d) => [d.id, d]));

export const DETALHES_PREVENTIVO_IDS: readonly DetalhePreventivoId[] = DETALHES_PREVENTIVO.map((d) => d.id);

export const ehDetalhePreventivoId = (x: unknown): x is DetalhePreventivoId => typeof x === 'string' && POR_ID.has(x);

export const definicaoDoDetalhePreventivo = (id: DetalhePreventivoId): DefinicaoDetalhePreventivo => POR_ID.get(id)!;

/**
 * Valores do detalhe: o padrão de cada parâmetro, trocado pelo valor editado quando for número finito, sempre dentro de
 * [min, max]. Chaves desconhecidas são ignoradas (arquivo de outra versão não quebra o desenho).
 */
export function valoresDoDetalhePreventivo(id: DetalhePreventivoId, editados?: Readonly<Record<string, number>>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const par of definicaoDoDetalhePreventivo(id).parametros) {
    const v = editados?.[par.id];
    out[par.id] = typeof v === 'number' && Number.isFinite(v) ? Math.min(par.max, Math.max(par.min, v)) : par.padrao;
  }
  return out;
}

/** Motivo de recusa de um valor editado (parâmetro desconhecido ou fora da faixa), ou null. */
export function valorDetalhePreventivoIssue(id: DetalhePreventivoId, chave: string, valor: number, lang: Lang = 'pt'): string | null {
  const par = definicaoDoDetalhePreventivo(id).parametros.find((x) => x.id === chave);
  if (!par) return translate(lang, 'md_prev_parametro_desconhecido', { chave });
  if (!Number.isFinite(valor) || valor < par.min || valor > par.max) return translate(lang, 'md_prev_valor_faixa', { chave, min: par.min, max: par.max });
  return null;
}
