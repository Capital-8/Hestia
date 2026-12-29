/**
 * O detalhamento na prancha é a MESMA composição da aba de detalhamento (formas por posição em verdadeira grandeza,
 * cores por família, penas do projeto): cada vista da prancha mostra um bloco da composição, em tamanho de papel fixo.
 */
import { footingShapeDims, footingTypeMap, isBeam, isColumn, isFooting, isPile, isRamp, isSlab, isStair, penTableOf, resumoArmaduraProjeto, type Id, type Project } from '@hestia/model';
import type { Lang } from '../i18n.ts';
import { LIGHT } from '../plan/types.ts';
import { partsOf } from '../sheet/convert.ts';
import { emptyParts, type ViewportParts } from '../sheet/types.ts';
import { detalharBloco } from './bloco.ts';
import { tamanhoDoDesenhoMm } from './compor.ts';
import { detalharEstaca } from './estaca.ts';
import { desenharGanchosDe } from './ganchos.ts';
import { marcasIguaisDoElemento } from './iguais.ts';
import { detalharLaje } from './laje.ts';
import { detalharEscada } from './escada.ts';
import { detalharArmacaoDoNivel, nivelEfetivoDaLaje } from './lajeNivel.ts';
import { ajustesDePenas, aplicarPenas, coresDasPenas } from './penas.ts';
import { detalharPilar } from './pilar.ts';
import { quadroDoPilar } from './resumos.ts';
import { detalharSapata } from './sapata.ts';
import type { DesenhoDetalhe, DetalheElemento, OpcoesDetalhe } from './tipos.ts';
import { detalharViga } from './viga.ts';
import { opcoesComEscalasDoDesenho, opcoesComEscalasDoProjeto } from './escalasDetalhamento.ts';

/** Detalhamento do elemento pelo gerador do seu tipo (todos com cache); `null` para o que não é detalhável. */
export function detalharElemento(project: Project, id: Id, opcoes: OpcoesDetalhe = {}): DetalheElemento | null {
  const e = project.elements[id];
  if (!e) return null;
  if (isBeam(e)) return detalharViga(project, id, opcoes);
  if (isColumn(e)) return detalharPilar(project, id, opcoes);
  if (isFooting(e)) {
    const t = footingTypeMap(project)[e.typeId];
    return t && footingShapeDims(t).shape === 'blocoEstaca' ? detalharBloco(project, id, opcoes) : detalharSapata(project, id, opcoes);
  }
  if (isPile(e)) return detalharEstaca(project, id, opcoes);
  if (isSlab(e)) return detalharLaje(project, id, opcoes);
  if (isStair(e) || isRamp(e)) return detalharEscada(project, id, opcoes);
  return null;
}

/** Separador dos ids de desenho reunidos numa só vista. */
const JUNTAR = '+';

/** Desenhos que vão numa mesma vista por serem um conjunto alinhado (lances do pilar com a seção ao lado). */
export interface BlocoDaPrancha {
  /** Ids dos desenhos, juntados com "+": é o que a vista grava. */
  desenho: string;
  desenhos: DesenhoDetalhe[];
  w: number;
  h: number;
  /** Escala do primeiro desenho (a da vista). */
  escala: number;
}

function envoltorio(ds: readonly DesenhoDetalhe[]): { x0: number; y0: number; w: number; h: number } {
  const caixas = ds.map((d) => {
    const t = tamanhoDoDesenhoMm(d);
    const p = d.posicao ?? { x: 0, y: 0 };
    return { x0: p.x, y0: p.y, x1: p.x + t.w, y1: p.y + t.h };
  });
  const x0 = Math.min(...caixas.map((c) => c.x0));
  const y0 = Math.min(...caixas.map((c) => c.y0));
  return { x0, y0, w: Math.max(...caixas.map((c) => c.x1)) - x0, h: Math.max(...caixas.map((c) => c.y1)) - y0 };
}

function blocoDe(desenhos: DesenhoDetalhe[]): BlocoDaPrancha {
  const e = envoltorio(desenhos);
  return { desenho: desenhos.map((d) => d.id).join(JUNTAR), desenhos, w: e.w, h: e.h, escala: desenhos[0]!.escala };
}

const BLOCO_LANCES = 'lances';

const ehLanceOuSecao = (id: string): boolean => id === BLOCO_LANCES || id.startsWith('secao-lance-');

/** A composição dividida nos blocos que a prancha distribui entre as folhas, na ordem de leitura. */
export function blocosDaPrancha(det: DetalheElemento): BlocoDaPrancha[] {
  const lances = det.desenhos.filter((d) => ehLanceOuSecao(d.id));
  const juntos = lances.length > 1;
  const out: BlocoDaPrancha[] = [];
  for (const d of det.desenhos) {
    if (juntos && lances.includes(d)) {
      // Id estável do conjunto: a vista guarda `lances` e resolve as seções de cada lance na hora de desenhar.
      if (d === lances[0]) out.push({ ...blocoDe(lances), desenho: BLOCO_LANCES });
    } else out.push(blocoDe([d]));
  }
  return out;
}

export interface FonteDaPrancha {
  elementId?: Id;
  desenho?: string;
}

const PERFIL = 'cor' as const;

/** Desenho de folha (não de uma peça): os ganchos típicos com todas as bitolas do projeto. */
export const DESENHO_GANCHOS_GERAIS = 'ganchos-gerais';

function ganchosGerais(project: Project, lang: Lang): DetalheElemento {
  const bitolas = Object.keys(resumoArmaduraProjeto(project).porBitola).map(Number).filter((b) => b > 0).sort((a, b) => a - b);
  const d = desenharGanchosDe(bitolas, { lang, perfil: PERFIL, ...(project.detalhamentoEscalas?.ganchos !== undefined ? { escala: project.detalhamentoEscalas.ganchos } : {}) });
  return { elementoId: '', marca: '', desenhos: [{ ...d, id: DESENHO_GANCHOS_GERAIS, posicao: { x: 0, y: 0 } }], avisos: [] };
}

/** Desenhos pedidos por uma vista, com as penas do projeto; vazio quando o elemento ou o desenho já não existem. */
export function desenhosDaVista(project: Project, fonte: FonteDaPrancha, lang: Lang): DesenhoDetalhe[] {
  if (fonte.elementId === undefined || !fonte.desenho) return [];
  const ids = fonte.desenho.split(JUNTAR);
  const pedeLances = ids.includes(BLOCO_LANCES);
  const e = project.elements[fonte.elementId];
  if (!e) return [];
  const ajustes = ajustesDePenas(penTableOf(project), PERFIL);
  const coresTraco = coresDasPenas(ajustes);
  const nivel = ids[0]!.startsWith('nivel-');
  const base: OpcoesDetalhe = {
    lang,
    perfil: PERFIL,
    ...(nivel ? {} : { marcasIguais: marcasIguaisDoElemento(project, fonte.elementId) }),
    ...(Object.keys(coresTraco).length > 0 ? { coresTraco } : {}),
  };
  const opcoes: OpcoesDetalhe = ids[0] === DESENHO_GANCHOS_GERAIS || nivel
    ? opcoesComEscalasDoProjeto(project, base)
    : opcoesComEscalasDoDesenho(project, fonte.elementId, fonte.desenho, base);
  // A planta do pavimento é pedida por uma laje do nível (a vista continua presa a um elemento do modelo).
  const det = ids[0] === DESENHO_GANCHOS_GERAIS
    ? ganchosGerais(project, lang)
    : nivel
      ? (isSlab(e) ? detalharArmacaoDoNivel(project, nivelEfetivoDaLaje(project, e), { ...opcoes, nivelEfetivo: true }) : null)
      // Quadro de pilares (resumo): um bloco por lance, preso ao próprio pilar.
      : ids[0]!.startsWith('quadro-')
        ? { elementoId: e.id, marca: '', desenhos: quadroDoPilar(project, e.id, opcoes), avisos: [] }
        : detalharElemento(project, fonte.elementId, opcoes);
  if (!det) return [];
  const comPenas = aplicarPenas(det, ajustes);
  return comPenas.desenhos.filter((d) => (pedeLances ? ehLanceOuSecao(d.id) : ids.includes(d.id)));
}

/** Tamanho (mm de papel) da vista; independe da escala pedida (o desenho já vem na escala própria). */
export function tamanhoDaVista(project: Project, fonte: FonteDaPrancha, lang: Lang): { w: number; h: number } | null {
  const ds = desenhosDaVista(project, fonte, lang);
  if (ds.length === 0) return null;
  const e = envoltorio(ds);
  return { w: e.w, h: e.h };
}

/** Partes da vista, em mm de papel, centradas em `centro`. */
export function partesDaVista(project: Project, fonte: FonteDaPrancha, lang: Lang, centro: { x: number; y: number }): ViewportParts | null {
  const ds = desenhosDaVista(project, fonte, lang);
  if (ds.length === 0) return null;
  const e = envoltorio(ds);
  const out = emptyParts();
  const esquerda = centro.x - e.w / 2;
  const base = centro.y - e.h / 2;
  for (const d of ds) {
    const k = 1000 / (d.escala > 0 ? d.escala : 50);
    const p = d.posicao ?? { x: 0, y: 0 };
    const x = esquerda + p.x - e.x0;
    const y = base + p.y - e.y0;
    const c = partsOf(d.lista, (q) => ({ x: x + (q.x - d.caixa.minX) * k, y: y + (q.y - d.caixa.minY) * k }), LIGHT);
    out.fills.push(...c.fills);
    out.paths.push(...c.paths);
    out.texts.push(...c.texts);
  }
  return out;
}
