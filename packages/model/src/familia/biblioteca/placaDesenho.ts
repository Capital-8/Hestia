/*
 * Combinações, legenda numerada e quantitativo das placas de sinalização de emergência.
 * A geometria do desenho na planta fica em `placaDesenhoPlanta.ts` e os dados/constantes em `placaDesenhoBase.ts`.
 */
import type { Lang } from '../../i18n.ts';
import type { Component, Id, Project } from '../../types.ts';
import {
  CONTEUDOS_FACE_EMERGENCIA,
  CONTEUDOS_PLACA,
  FACES_PLACA,
  TECNOLOGIAS_FACE,
  type ConteudoFace,
  type FaceDaPlaca,
  type SetaPlaca,
  type TecnologiaFace,
} from './placaFaceTipos.ts';
import { textoPadraoPlaca } from './placaFace.ts';
import {
  dadosPlacaDoComponente,
  fmtCompacto,
  simboloSetaPlaca,
  textoDimensoesPlaca,
  type DadosPlacaDesenho,
} from './placaDesenhoBase.ts';

export * from './placaDesenhoBase.ts';
export * from './placaDesenhoPlanta.ts';

const ORDEM_SETAS: readonly SetaPlaca[] = [
  'direita', 'diag_sup_dir', 'cima', 'diag_sup_esq', 'esquerda',
  'diag_inf_esq', 'baixo', 'diag_inf_dir', 'escada_subindo', 'escada_descendo', 'escada_subindo_esq', 'escada_descendo_esq', null,
];

/** Ordem dos conteúdos na legenda: as placas primeiro; os marcadores do plano de emergência por último. */
const ORDEM_CONTEUDOS: readonly ConteudoFace[] = [...CONTEUDOS_PLACA, ...CONTEUDOS_FACE_EMERGENCIA];

export interface ChaveCombinacaoPlaca {
  conteudo: ConteudoFace;
  tecnologia: TecnologiaFace;
  face: FaceDaPlaca;
  seta: SetaPlaca;
  larguraMm: number;
  alturaMm: number;
}

/** Chave textual determinística da combinação conteúdo + tecnologia + face + seta + tamanho. */
export function chaveCombinacaoPlaca(c: ChaveCombinacaoPlaca): string {
  return `${c.conteudo}|${c.tecnologia}|${c.face}|${c.seta ?? ''}|${fmtCompacto(c.larguraMm)}x${fmtCompacto(c.alturaMm)}`;
}

export interface CombinacaoPlaca extends ChaveCombinacaoPlaca {
  /** Número da legenda e da chamada na planta (1..N). */
  numero: number;
  chave: string;
  quantidade: number;
  componentes: Id[];
  /** Dados do primeiro componente da combinação (para desenho e textos). */
  dados: DadosPlacaDesenho;
}

export interface OpcoesCombinacaoPlaca {
  levelId?: Id;
  planId?: Id;
}

function compararCombinacoes(a: CombinacaoPlaca, b: CombinacaoPlaca): number {
  const ci = ORDEM_CONTEUDOS.indexOf(a.conteudo) - ORDEM_CONTEUDOS.indexOf(b.conteudo);
  if (ci !== 0) return ci;
  const ti = TECNOLOGIAS_FACE.indexOf(a.tecnologia) - TECNOLOGIAS_FACE.indexOf(b.tecnologia);
  if (ti !== 0) return ti;
  const fi = FACES_PLACA.indexOf(a.face) - FACES_PLACA.indexOf(b.face);
  if (fi !== 0) return fi;
  const si = ORDEM_SETAS.indexOf(a.seta) - ORDEM_SETAS.indexOf(b.seta);
  if (si !== 0) return si;
  const li = a.larguraMm - b.larguraMm;
  if (li !== 0) return li;
  return a.alturaMm - b.alturaMm;
}

function componentesOrdenados(p: Project): Component[] {
  return Object.values(p.elements)
    .filter((e): e is Component => e.kind === 'component')
    .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Cache por projeto imutável e filtro de vista: redesenhar/selecionar não recalcula as combinações. */
const CACHE_COMBINACOES_PLACA = new WeakMap<Project, Map<string, CombinacaoPlaca[]>>();

/** Combinações de placas do projeto inteiro, com número único (1..M) que não muda entre pavimentos. */
function combinacoesPlacaGlobais(p: Project): CombinacaoPlaca[] {
  let porChaveCache = CACHE_COMBINACOES_PLACA.get(p);
  if (!porChaveCache) {
    porChaveCache = new Map();
    CACHE_COMBINACOES_PLACA.set(p, porChaveCache);
  }
  const guardadas = porChaveCache.get('');
  if (guardadas) return guardadas;
  const porChave = new Map<string, CombinacaoPlaca>();
  for (const c of componentesOrdenados(p)) {
    const dados = dadosPlacaDoComponente(p, c);
    if (!dados) continue;
    const base: ChaveCombinacaoPlaca = {
      conteudo: dados.conteudo,
      tecnologia: dados.tecnologia,
      face: dados.face,
      seta: dados.seta,
      larguraMm: dados.larguraMm,
      alturaMm: dados.alturaMm,
    };
    const chave = chaveCombinacaoPlaca(base);
    const atual = porChave.get(chave);
    if (atual) {
      atual.quantidade += 1;
      atual.componentes.push(c.id);
    } else {
      porChave.set(chave, { ...base, chave, numero: 0, quantidade: 1, componentes: [c.id], dados });
    }
  }
  const ordenadas = [...porChave.values()].sort(compararCombinacoes);
  const resultado = ordenadas.map((c, i) => ({ ...c, numero: i + 1 }));
  porChaveCache.set('', resultado);
  return resultado;
}

/** Combinações de placas do projeto (ou de um nível), com o número único do projeto inteiro (1..M) e a quantidade do escopo. */
export function combinacoesPlaca(p: Project, opcoes: OpcoesCombinacaoPlaca = {}): CombinacaoPlaca[] {
  const globais = combinacoesPlacaGlobais(p);
  if (opcoes.levelId === undefined) return globais;
  const chaveCache = `${opcoes.levelId}|${opcoes.planId ?? ''}`;
  let porChaveCache = CACHE_COMBINACOES_PLACA.get(p);
  if (!porChaveCache) {
    porChaveCache = new Map();
    CACHE_COMBINACOES_PLACA.set(p, porChaveCache);
  }
  const guardadas = porChaveCache.get(chaveCache);
  if (guardadas) return guardadas;
  const doNivel: CombinacaoPlaca[] = [];
  for (const c of globais) {
    const comps = c.componentes.filter((id) => (p.elements[id] as { levelId?: Id } | undefined)?.levelId === opcoes.levelId);
    if (comps.length === 0) continue;
    doNivel.push({ ...c, quantidade: comps.length, componentes: comps });
  }
  porChaveCache.set(chaveCache, doNivel);
  return doNivel;
}

interface TextosLegendaPlaca {
  fotoluminescente: string;
  iluminada: string;
  simples: string;
  dupla: string;
}

const TEXTOS_LEGENDA_PLACA: Readonly<Record<Lang, TextosLegendaPlaca>> = {
  pt: { fotoluminescente: 'Fotoluminescente', iluminada: 'Iluminada', simples: 'Simples', dupla: 'Dupla' },
  en: { fotoluminescente: 'Photoluminescent', iluminada: 'Illuminated', simples: 'Single', dupla: 'Double' },
  es: { fotoluminescente: 'Fotoluminiscente', iluminada: 'Iluminada', simples: 'Sencilla', dupla: 'Doble' },
  de: { fotoluminescente: 'Nachleuchtend', iluminada: 'Leuchtend', simples: 'Einfach', dupla: 'Doppelt' },
  fr: { fotoluminescente: 'Photoluminescent', iluminada: 'Éclairé', simples: 'Simple', dupla: 'Double' },
  it: { fotoluminescente: 'Fotoluminescente', iluminada: 'Illuminato', simples: 'Singola', dupla: 'Doppia' },
  pl: { fotoluminescente: 'Fotoluminescencyjny', iluminada: 'Podświetlany', simples: 'Pojedyncza', dupla: 'Dwustronna' },
};

/** Linha da legenda numerada: conteúdo (+ seta) + tecnologia + face + tamanho. */
export function rotuloLegendaPlaca(comb: Pick<CombinacaoPlaca, 'conteudo' | 'tecnologia' | 'face' | 'seta' | 'larguraMm' | 'alturaMm'>, lang: Lang = 'pt'): string {
  const t = TEXTOS_LEGENDA_PLACA[lang];
  const seta = simboloSetaPlaca(comb.seta);
  const conteudo = `${textoPadraoPlaca(comb.conteudo, lang)}${seta !== '' ? ` ${seta}` : ''}`;
  const tech = comb.tecnologia === 'iluminada' ? t.iluminada : t.fotoluminescente;
  const face = comb.face === 'dupla' ? t.dupla : t.simples;
  return `${conteudo} · ${tech} · ${face} · ${textoDimensoesPlaca(comb.larguraMm, comb.alturaMm)}`;
}

export interface LinhaQuantitativoPlaca extends ChaveCombinacaoPlaca {
  numero: number;
  chave: string;
  quantidade: number;
  rotulo: string;
}

/** Quantitativo de placas por combinação (conteúdo + tecnologia + face + seta + tamanho). */
export function quantitativosPlacas(p: Project, lang: Lang = 'pt', opcoes: OpcoesCombinacaoPlaca = {}): LinhaQuantitativoPlaca[] {
  return combinacoesPlaca(p, opcoes).map((c) => ({
    numero: c.numero,
    chave: c.chave,
    conteudo: c.conteudo,
    tecnologia: c.tecnologia,
    face: c.face,
    seta: c.seta,
    larguraMm: c.larguraMm,
    alturaMm: c.alturaMm,
    quantidade: c.quantidade,
    rotulo: rotuloLegendaPlaca(c, lang),
  }));
}

