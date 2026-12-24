import { resolverComponente, pegadaDoComponente, tipoDoNoEletrico } from '@hestia/engine';
import { disciplineOfElement, isComponent, vaDoPonto, type Component, type ConjuntoSimbolos, type Id, type Lang, type Project } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import { textoEtiquetaPotencia } from './planCircuitos.ts';
import { letrasDeComando } from './planComandos.ts';
import { numeroDoCircuito } from './planFiacaoGrupos.ts';
import { simboloLuminariaEmPlanta } from './planLuminaria.ts';
import { simbolosDePlanta } from './planComponentsSimbolos.ts';
import { LIGHT } from './types.ts';

/*
 * Pontos elétricos da planta: a caixa ocupada pelo símbolo de cada um e o bloco de texto dele (circuito, letra do comando e
 * potência). Onde o bloco fica é decidido junto com as chamadas de fiação.
 */

export interface PontoEletrico {
  id: Id;
  componente: Component;
  /** Caixa do símbolo em metros do modelo. */
  caixa: { minX: number; minY: number; maxX: number; maxY: number };
  /** Linhas do bloco de texto; vazio = ponto sem texto (caixa de passagem). */
  linhas: string[];
}

export interface CategoriasDoPonto {
  circuito: boolean;
  letra: boolean;
  potencia: boolean;
}

/**
 * O que a planta elétrica escreve nos pontos. Circuito e letra saem sempre: sem eles a planta não se lê (o destaque de
 * circuito e a linha de comando, que os mostravam, não são desenhados nela). Potência sai salvo se o projeto a desligou.
 */
export function categoriasDoPonto(p: Project): CategoriasDoPonto {
  return { circuito: true, letra: true, potencia: p.settings?.etiquetasMep?.potencia !== false };
}

export const ehEletrico = (p: Project, c: Component): boolean =>
  disciplineOfElement(c, p) === 'eletrico' || p.componentFamilies?.[c.familyId]?.disciplina === 'eletrico';

function caixaDoSimbolo(p: Project, c: Component, escala: number, conjunto: ConjuntoSimbolos | undefined): PontoEletrico['caixa'] {
  const pts: Vec2[] = [];
  const simb = simbolosDePlanta(p, c, LIGHT.inkSoft, 'medium', LIGHT.bg, escala, conjunto, LIGHT.ink);
  for (const l of simb.labels) pts.push(l.at);
  for (const s of simb.strokes) pts.push(...s.pts);
  for (const f of simb.fills) for (const poly of f.polygons) for (const ring of poly) pts.push(...ring);
  const luz = p.componentFamilies?.[c.familyId]?.luz;
  if (luz !== undefined) for (const s of simboloLuminariaEmPlanta(c, luz, resolverComponente(p, c).pecas, LIGHT)) pts.push(...s.pts);
  if (!simb.substituiGeometria || pts.length === 0) for (const poly of pegadaDoComponente(p, c)) for (const ring of poly) pts.push(...ring);
  if (pts.length === 0) pts.push({ x: c.x, y: c.y });
  const xs = pts.map((q) => q.x);
  const ys = pts.map((q) => q.y);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

/** Símbolos elétricos visíveis do pavimento (tudo o que não é eletroduto), em ordem de id, com o texto de cada ponto. */
export function pontosDoNivel(p: Project, levelId: Id, hidden: ReadonlySet<Id> | undefined, escala: number, lang: Lang, conjunto?: ConjuntoSimbolos): PontoEletrico[] {
  const cfg = categoriasDoPonto(p);
  const circuitos = Object.values(p.circuitosEletricos ?? {});
  const doPonto = new Map<Id, { numeros: string[]; va: number; especial: boolean }>();
  for (const c of circuitos) {
    for (const pt of c.pontos) {
      const d = doPonto.get(pt.componenteId) ?? { numeros: [], va: 0, especial: false };
      const n = numeroDoCircuito(c.nome);
      if (!d.numeros.includes(n)) d.numeros.push(n);
      d.va += vaDoPonto(pt) || 0;
      d.especial ||= c.tipo === 'tomadas_uso_especifico';
      doPonto.set(pt.componenteId, d);
    }
  }
  const letras = letrasDeComando(p, levelId);
  const out: PontoEletrico[] = [];
  const lista = Object.values(p.elements).filter((e): e is Component => isComponent(e) && e.levelId === levelId && !hidden?.has(e.id) && ehEletrico(p, e));
  for (const c of lista.sort((a, b) => a.id.localeCompare(b.id))) {
    const tipo = tipoDoNoEletrico(p, c);
    if (tipo === 'eletroduto' || tipo === 'eletrocalha') continue;
    const linhas: string[] = [];
    const d = doPonto.get(c.id);
    const interruptor = /interruptor/.test(c.familyId);
    if (tipo === 'quadro') linhas.push(p.quadrosEletricos?.[c.id]?.nome ?? c.mark ?? '');
    else {
      if (cfg.circuito && d && !interruptor) linhas.push(d.numeros.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).join('; '));
      const letra = letras.get(c.id);
      if (cfg.letra && letra !== undefined) linhas.push(letra);
      // Potência: luminárias e tomadas de uso específico; a tomada comum não repete o mesmo número em cada uma.
      if (cfg.potencia && d && !interruptor && d.va > 0 && (tipo === 'luminaria' || d.especial)) linhas.push(textoEtiquetaPotencia(d.va, lang));
    }
    out.push({ id: c.id, componente: c, caixa: caixaDoSimbolo(p, c, escala, conjunto), linhas: linhas.filter((l) => l !== '') });
  }
  return out;
}
