import { resolverComponente, pegadaDoComponente, tipoDoNoEletrico } from '@hestia/engine';
import { disciplineOfElement, isComponent, vaDoPonto, type Component, type ConjuntoSimbolos, type Id, type Lang, type Project } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import { textoEtiquetaPotencia } from './planCircuitos.ts';
import { letrasDeComando } from './planComandos.ts';
import { numeroDoCircuito } from './planFiacaoGrupos.ts';
import { simboloLuminariaEmPlanta } from './planLuminaria.ts';
import { simbolosDePlanta } from './planComponentsSimbolos.ts';
import { LIGHT } from './types.ts';
import type { BordaDeSimbolo } from './planEletrodutoUnifilar.ts';

/*
 * Pontos elétricos da planta: a caixa ocupada pelo símbolo de cada um e o bloco de texto dele (circuito, letra do comando e
 * potência). Onde o bloco fica é decidido junto com as chamadas de fiação.
 */

export interface PontoEletrico {
  id: Id;
  componente: Component;
  /** Caixa do símbolo em metros do modelo. */
  caixa: { minX: number; minY: number; maxX: number; maxY: number };
  /** Onde o eletroduto para (só luminárias: nos demais pontos ele já chega à base do símbolo). */
  borda?: BordaDeSimbolo;
  /** Quadro: o eletroduto que para perto dele é levado até a borda do símbolo. */
  quadro?: boolean;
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

/** O maior contorno fechado do símbolo: círculo (muitos lados) ou retângulo. */
function bordaDosTracos(tracos: readonly { pts: readonly Vec2[]; closed: boolean }[]): BordaDeSimbolo | undefined {
  let melhor: BordaDeSimbolo | undefined;
  let area = 0;
  for (const s of tracos) {
    const [i, f] = [s.pts[0], s.pts[s.pts.length - 1]];
    // Círculo desenhado como polilinha que volta ao começo também vale.
    if (s.pts.length < 4 || (!s.closed && Math.hypot(f!.x - i!.x, f!.y - i!.y) > 1e-6)) continue;
    const xs = s.pts.map((q) => q.x);
    const ys = s.pts.map((q) => q.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    if ((x1 - x0) * (y1 - y0) <= area) continue;
    area = (x1 - x0) * (y1 - y0);
    melhor = s.pts.length >= 12 ? { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, r: Math.max(x1 - x0, y1 - y0) / 2 } : { x0, y0, x1, y1 };
  }
  return melhor;
}

function caixaDoSimbolo(p: Project, c: Component, escala: number, conjunto: ConjuntoSimbolos | undefined): Pick<PontoEletrico, 'caixa' | 'borda'> & { nomeEscrito: boolean } {
  const pts: Vec2[] = [];
  const simb = simbolosDePlanta(p, c, LIGHT.inkSoft, 'medium', LIGHT.bg, escala, conjunto, LIGHT.ink);
  for (const l of simb.labels) pts.push(l.at);
  for (const s of simb.strokes) pts.push(...s.pts);
  for (const f of simb.fills) for (const poly of f.polygons) for (const ring of poly) pts.push(...ring);
  const luz = p.componentFamilies?.[c.familyId]?.luz;
  const daLuz = luz === undefined ? [] : simboloLuminariaEmPlanta(c, luz, resolverComponente(p, c).pecas, LIGHT);
  for (const s of daLuz) pts.push(...s.pts);
  let borda = tipoDoNoEletrico(p, c) === 'luminaria' ? bordaDosTracos([...simb.strokes, ...daLuz]) : undefined;
  // Tomada simples: o eletroduto para na ponta do triângulo. Na dupla a ponta não existe no meio e a linha segue até a base.
  const tomadaSimples = /tomada/.test(c.familyId) && !/dupla|tripla/.test(c.familyId);
  if (!simb.substituiGeometria || pts.length === 0) for (const poly of pegadaDoComponente(p, c)) for (const ring of poly) pts.push(...ring);
  if (pts.length === 0) pts.push({ x: c.x, y: c.y });
  const xs = pts.map((q) => q.x);
  const ys = pts.map((q) => q.y);
  if (tomadaSimples) borda = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  const nome = p.quadrosEletricos?.[c.id]?.nome || c.mark;
  const nomeEscrito = Boolean(nome) && simb.labels.some((l) => l.text === nome);
  return { caixa: { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) }, ...(borda ? { borda } : {}), nomeEscrito };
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
    const desenho = caixaDoSimbolo(p, c, escala, conjunto);
    if (tipo === 'quadro') {
      // O símbolo de um conjunto já escreve o nome do quadro junto dele: a fiação só o põe quando falta.
      if (!desenho.nomeEscrito) linhas.push(p.quadrosEletricos?.[c.id]?.nome ?? c.mark ?? '');
    }    else {
      if (cfg.circuito && d && !interruptor) linhas.push(d.numeros.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).join('; '));
      const letra = letras.get(c.id);
      if (cfg.letra && letra !== undefined) linhas.push(letra);
      // Potência: luminárias e tomadas de uso específico; a tomada comum não repete o mesmo número em cada uma.
      if (cfg.potencia && d && !interruptor && d.va > 0 && (tipo === 'luminaria' || d.especial)) linhas.push(textoEtiquetaPotencia(d.va, lang));
    }
    const { nomeEscrito: _nome, ...caixas } = desenho;
    out.push({ id: c.id, componente: c, ...caixas, ...(tipo === 'quadro' ? { quadro: true } : {}), linhas: linhas.filter((l) => l !== '') });
  }
  return out;
}
