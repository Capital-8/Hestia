import type { Vec2 } from '@hestia/geom';
import type { Command } from './commands.ts';
import { t, type Lang } from './i18n.ts';
import { newId } from './ids.ts';
import { dividirLajePorVigas, type OpcoesPaineisLaje, type PainelLajeCalculado } from './lajePaineis.ts';
import { PREFIXOS_MARCA_ESTRUTURAL } from './camposEstruturais.ts';
import { makeSlab } from './slab.ts';
import { marcarGrupoNoLoteAcompanhamento } from './lajePaineisAcompanhamento.ts';
import { isBeam, isSlab, type ApoioBordaLaje, type Id, type Project, type Slab } from './types.ts';

type ComandoDividirLaje = Extract<Command, { type: 'splitSlabByBeams' }>;

const copiarAnel = (r: readonly Vec2[]): Vec2[] => r.map((q) => ({ x: q.x, y: q.y }));

function idLivre(p: Project, base: string, usados: Set<Id>): Id {
  let id = base;
  let n = 2;
  while (usados.has(id) || p.elements[id]) {
    id = `${base}_${n}`;
    n++;
  }
  return id;
}

function montarLaje(
  base: Omit<Slab, 'order'>,
  panel: PainelLajeCalculado,
  id: Id,
  ordem: number,
  grupo: string,
  marca: string,
  mark: string,
  marcaFixa?: boolean,
  origemGrupo?: { boundary: readonly Vec2[]; holes: readonly (readonly Vec2[])[] },
): Slab {
  const limpo: Omit<Slab, 'order'> = { ...base };
  delete limpo.grupoLancamento;
  delete limpo.apoiosBorda;
  delete limpo.balanco;
  delete limpo.armadurasApoio;
  delete limpo.armaduraBalanco;
  delete limpo.marca;
  delete limpo.marcaFixa;
  delete limpo.grupoContorno;
  delete limpo.grupoFuros;
  delete limpo.contornoEditado;
  delete limpo.avisoPainelUnido;
  delete limpo.avisoAcompanhamento;
  return {
    ...limpo,
    id,
    kind: 'slab',
    boundary: copiarAnel(panel.boundary),
    holes: panel.holes.map(copiarAnel),
    mark,
    marca,
    ...(marcaFixa === true ? { marcaFixa: true } : {}),
    grupoLancamento: grupo,
    apoiosBorda: panel.apoiosBorda.map((a) => ({ ...a })),
    ...(panel.balanco ? { balanco: true } : {}),
    ...(origemGrupo
      ? {
          grupoContorno: copiarAnel(origemGrupo.boundary),
          grupoFuros: origemGrupo.holes.map(copiarAnel),
        }
      : {}),
    order: ordem,
  };
}

/** Alocador da numeração estrutural de lajes (LJ1, LJ2…), levantando as marcas usadas uma única vez. */
function alocadorMarcasLaje(p: Project, reservada?: string): () => string {
  const prefixo = PREFIXOS_MARCA_ESTRUTURAL.slab;
  const usadas = new Set<string>();
  if (reservada !== undefined && reservada.trim() !== '') usadas.add(reservada.trim());
  for (const e of Object.values(p.elements)) {
    if (!e || e.kind !== 'slab') continue;
    const m = typeof e.marca === 'string' ? e.marca.trim() : '';
    if (m !== '') usadas.add(m);
  }
  return () => {
    let n = 1;
    let marca = `${prefixo}${n}`;
    while (usadas.has(marca)) {
      n += 1;
      marca = `${prefixo}${n}`;
    }
    usadas.add(marca);
    return marca;
  };
}

/** Tira apoios que apontam para borda inexistente ou viga apagada/movida (vira borda livre). */
export function sanitizarApoiosBordaLaje(
  p: Project,
  slab: Slab,
  vigasAlteradas?: ReadonlySet<Id>,
): Slab {
  const apoios = slab.apoiosBorda;
  if (!apoios) return slab;
  const n = slab.boundary.length;
  let mudou = false;
  const saida: ApoioBordaLaje[] = [];
  for (const a of apoios) {
    if (!Number.isInteger(a.borda) || a.borda < 0 || a.borda >= n) {
      mudou = true;
      continue;
    }
    if (a.tipo === 'livre') {
      if (a.vigaId !== undefined) {
        mudou = true;
        saida.push({ borda: a.borda, tipo: 'livre' });
      } else {
        saida.push(a);
      }
      continue;
    }
    const viga = a.vigaId ? p.elements[a.vigaId] : undefined;
    if (!a.vigaId || !isBeam(viga) || viga.levelId !== slab.levelId || vigasAlteradas?.has(a.vigaId)) {
      mudou = true;
      saida.push({ borda: a.borda, tipo: 'livre' });
    } else {
      saida.push(a);
    }
  }
  return mudou ? { ...slab, apoiosBorda: saida } : slab;
}

let varredurasApoios = 0;
let elementosVarridosApoios = 0;

/** Contador de diagnóstico das passagens de manutenção dos apoios pelos elementos do projeto. */
export function estatisticasApoiosLaje(): { varreduras: number; elementos: number } {
  return { varreduras: varredurasApoios, elementos: elementosVarridosApoios };
}

/** Zera os contadores de diagnóstico dos testes de fluidez. */
export function zerarEstatisticasApoiosLaje(): void {
  varredurasApoios = 0;
  elementosVarridosApoios = 0;
}

/** Limpa, nas lajes existentes, os apoios que apontavam para vigas apagadas ou movidas. */
export function limparApoiosDasVigas(p: Project, vigaIds: readonly Id[]): void {
  if (vigaIds.length === 0) return;
  const ids = new Set<Id>(vigaIds);
  for (const e of Object.values(p.elements)) {
    elementosVarridosApoios += 1;
    if (!isSlab(e) || !e.apoiosBorda) continue;
    if (!e.apoiosBorda.some((a) => a.vigaId !== undefined && ids.has(a.vigaId))) continue;
    const next = sanitizarApoiosBordaLaje(p, e, ids);
    if (next !== e) p.elements[e.id] = next;
  }
  varredurasApoios += 1;
}

/** Revalida os apoios nas lajes que apontam para estas vigas pelo nível atual, sem forçar a limpeza. */
export function revalidarApoiosDasVigas(p: Project, vigaIds: readonly Id[]): void {
  if (vigaIds.length === 0) return;
  const ids = new Set<Id>(vigaIds);
  for (const e of Object.values(p.elements)) {
    elementosVarridosApoios += 1;
    if (!isSlab(e) || !e.apoiosBorda) continue;
    if (!e.apoiosBorda.some((a) => a.vigaId !== undefined && ids.has(a.vigaId))) continue;
    const next = sanitizarApoiosBordaLaje(p, e);
    if (next !== e) p.elements[e.id] = next;
  }
  varredurasApoios += 1;
}

/** Grupo de lançamento de uma cópia: sempre novo, nunca o mesmo da origem. */
export function grupoLancamentoDeCopia(origem: string | undefined, novoId: Id): string | undefined {
  if (origem === undefined) return undefined;
  const base = `gl_${novoId}`;
  return base === origem ? `${base}_2` : base;
}

/**
 * Tradutor dos grupos de lançamento de UMA cópia (um `transform` com `copy` ou um nível colado): painéis que tinham o
 * mesmo grupo na origem recebem o mesmo grupo novo, diferente do original e de qualquer outra cópia; grupos diferentes
 * continuam separados. O primeiro painel copiado de cada grupo dá o nome ao grupo novo.
 */
export function criadorDeGruposDeCopia(p: Project): (origem: string | undefined, novoId: Id) => string | undefined {
  const usados = new Set<string>();
  for (const e of Object.values(p.elements)) {
    if (isSlab(e) && e.grupoLancamento !== undefined) usados.add(e.grupoLancamento);
  }
  const porOrigem = new Map<string, string>();
  return (origem, novoId) => {
    if (origem === undefined) return undefined;
    const existente = porOrigem.get(origem);
    if (existente !== undefined) return existente;
    const base = `gl_${novoId}`;
    let novo = base;
    let n = 2;
    while (novo === origem || usados.has(novo)) {
      novo = `${base}_${n}`;
      n += 1;
    }
    usados.add(novo);
    porOrigem.set(origem, novo);
    return novo;
  };
}

/** Apoios de uma cópia: a viga copiada vira o alvo; a que não foi copiada deixa a borda livre. */
export function remapearApoiosDeCopia(
  apoios: readonly ApoioBordaLaje[] | undefined,
  destinoDoId: (vigaId: Id) => Id | undefined,
): ApoioBordaLaje[] | undefined {
  if (!apoios) return undefined;
  return apoios.map((a) => {
    if (a.tipo === 'livre') return { borda: a.borda, tipo: 'livre' };
    const destino = a.vigaId !== undefined ? destinoDoId(a.vigaId) : undefined;
    return destino !== undefined
      ? { borda: a.borda, tipo: a.tipo, vigaId: destino }
      : { borda: a.borda, tipo: 'livre' };
  });
}

const apoioLivres = (a: ApoioBordaLaje): ApoioBordaLaje =>
  a.tipo === 'livre' && a.vigaId === undefined ? a : { borda: a.borda, tipo: 'livre' };

/** Laje transformada: o apoio só continua se a viga recebeu a mesma transformação. */
const apoioValidoNaLajeTransformada = (a: ApoioBordaLaje, vigasTransformadas: ReadonlySet<Id>): ApoioBordaLaje =>
  a.tipo !== 'livre' && a.vigaId !== undefined && vigasTransformadas.has(a.vigaId) ? a : apoioLivres(a);

/** Laje não transformada: perde o apoio cuja viga se transformou sem ela. */
const apoioValidoNaVigaTransformada = (a: ApoioBordaLaje, vigasTransformadas: ReadonlySet<Id>): ApoioBordaLaje =>
  a.tipo !== 'livre' && a.vigaId !== undefined && vigasTransformadas.has(a.vigaId) ? apoioLivres(a) : a;

/**
 * Depois de mover/girar/espelhar sem cópia: apoio só continua se a laje e a viga receberam a mesma transformação.
 * A laje transformada é ajustada direto; a viga transformada sem a laje exige uma única passagem pelas lajes.
 */
export function ajustarApoiosAposTransformar(
  p: Project,
  lajesTransformadas: ReadonlySet<Id>,
  vigasTransformadas: ReadonlySet<Id>,
): void {
  if (lajesTransformadas.size === 0 && vigasTransformadas.size === 0) return;
  for (const id of lajesTransformadas) {
    const sla = p.elements[id];
    if (!isSlab(sla) || !sla.apoiosBorda) continue;
    let mudou = false;
    const apoios = sla.apoiosBorda.map((a) => {
      const next = apoioValidoNaLajeTransformada(a, vigasTransformadas);
      if (next !== a) mudou = true;
      return next;
    });
    if (mudou) p.elements[id] = { ...sla, apoiosBorda: apoios };
  }
  if (vigasTransformadas.size === 0) return;
  for (const e of Object.values(p.elements)) {
    elementosVarridosApoios += 1;
    if (!isSlab(e) || lajesTransformadas.has(e.id)) continue;
    const apoios = e.apoiosBorda;
    if (!apoios?.some((a) => a.tipo !== 'livre' && a.vigaId !== undefined && vigasTransformadas.has(a.vigaId))) continue;
    p.elements[e.id] = { ...e, apoiosBorda: apoios.map((a) => apoioValidoNaVigaTransformada(a, vigasTransformadas)) };
  }
  varredurasApoios += 1;
}

/** Marca estrutural dos painéis: o primeiro mantém a da laje original (se houver); os demais recebem as livres. */
function marcarPaineis(
  p: Project,
  paineis: readonly PainelLajeCalculado[],
  base: Omit<Slab, 'order'>,
  ids: readonly Id[],
  idIgnorado: Id | undefined,
  montar: (panel: PainelLajeCalculado, id: Id, i: number, marca: string, mark: string, marcaFixa?: boolean) => void,
): void {
  const original = typeof base.marca === 'string' ? base.marca : '';
  const temOriginal = original.trim() !== '';
  const usadosMark = new Set<string>();
  for (const e of Object.values(p.elements)) {
    if (!isSlab(e) || e.id === idIgnorado) continue;
    const m = typeof e.mark === 'string' ? e.mark.trim() : '';
    if (m !== '') usadosMark.add(m);
  }
  const proximaMarca = alocadorMarcasLaje(p, temOriginal ? original : undefined);
  paineis.forEach((panel, i) => {
    const id = ids[i]!;
    const mantem = i === 0 && temOriginal;
    const marca = mantem ? original : proximaMarca();
    let mark = panel.marca;
    if (usadosMark.has(mark.trim())) {
      let n = 1;
      let livre = `L${n}`;
      while (usadosMark.has(livre)) {
        n += 1;
        livre = `L${n}`;
      }
      mark = livre;
    }
    usadosMark.add(mark.trim());
    montar(panel, id, i, marca, mark, mantem && base.marcaFixa === true);
  });
}

/** Deslocamento (sentido horário do anel) que faz `b` coincidir com `a`; -1 se não coincide. */
function deslocamentoAnel(a: readonly Vec2[], b: readonly Vec2[], tol = 1e-6): number {
  const n = a.length;
  if (b.length !== n) return -1;
  for (let off = 0; off < n; off++) {
    let ok = true;
    for (let i = 0; i < n; i++) {
      const p = a[i]!;
      const q = b[(i + off) % n]!;
      if (Math.abs(p.x - q.x) > tol || Math.abs(p.y - q.y) > tol) {
        ok = false;
        break;
      }
    }
    if (ok) return off;
  }
  return -1;
}

/** O painel calculado já é exatamente a laje existente: repetir o comando não muda nada (sem entrada no desfazer). */
function mesmoPainelDaFonte(fonte: Slab, panel: PainelLajeCalculado): boolean {
  const off = deslocamentoAnel(panel.boundary, fonte.boundary);
  if (off < 0) return false;
  if (panel.holes.length !== fonte.holes.length) return false;
  for (let i = 0; i < panel.holes.length; i++) {
    if (deslocamentoAnel(panel.holes[i]!, fonte.holes[i]!) < 0) return false;
  }
  if ((fonte.apoiosBorda?.length ?? 0) !== panel.apoiosBorda.length) return false;
  const n = panel.boundary.length;
  for (let i = 0; i < panel.apoiosBorda.length; i++) {
    const calc = panel.apoiosBorda[i]!;
    const origem = fonte.apoiosBorda?.find((a) => a.borda === (i + off) % n);
    if (!origem || origem.tipo !== calc.tipo || (origem.vigaId ?? '') !== (calc.vigaId ?? '')) return false;
  }
  return !!fonte.balanco === !!panel.balanco;
}

/** Aplica `splitSlabByBeams`: divide uma laje existente ou cria lajes a partir de um contorno livre, num só passo de desfazer. */
export function applyLajePaineisCommand(p: Project, c: ComandoDividirLaje, lang: Lang = 'pt'): boolean {
  const existenteId: Id | undefined =
    c.slabId ?? (c.id !== undefined && p.elements[c.id] !== undefined ? c.id : undefined);
  if (existenteId !== undefined) {
    const fonte = p.elements[existenteId];
    if (!isSlab(fonte)) throw new Error(t(lang, 'md_cmd_element_missing_id', { id: existenteId }));
    const opcoes: OpcoesPaineisLaje = {
      ...(c.dividir !== undefined ? { dividir: c.dividir } : {}),
      grupoLancamento: c.grupoLancamento ?? fonte.grupoLancamento ?? `gl_${fonte.id}`,
    };
    if (c.dividir === false) return true;
    const res = dividirLajePorVigas(p, {
      boundary: fonte.boundary,
      holes: fonte.holes,
      typeId: fonte.typeId,
      levelId: fonte.levelId,
      heightOffset: fonte.heightOffset,
      ...opcoes,
    });
    const panels = res.paineis;
    if (panels.length === 0) return true;
    if (c.ids === undefined && panels.length === 1 && mesmoPainelDaFonte(fonte, panels[0]!)) return true;
    const usados = new Set<Id>();
    const ids = panels.map((_, i) => {
      let id = c.ids?.[i];
      if (id !== undefined) {
        if (usados.has(id)) throw new Error(t(lang, 'md_cmd_slab_id_exists'));
        if (id !== fonte.id && p.elements[id]) throw new Error(t(lang, 'md_cmd_slab_id_exists'));
      } else if (i === 0) {
        id = fonte.id;
      } else {
        id = idLivre(p, `${fonte.id}_${i + 1}`, usados);
      }
      usados.add(id);
      return id;
    });
    const origemGrupo = {
      boundary: fonte.grupoContorno ?? fonte.boundary,
      holes: fonte.grupoFuros ?? fonte.holes,
    };
    const base = { ...fonte };
    delete base.apoiosBorda;
    delete base.grupoLancamento;
    delete base.balanco;
    if (!ids.includes(fonte.id)) delete p.elements[fonte.id];
    const grupo = c.grupoLancamento ?? fonte.grupoLancamento ?? `gl_${fonte.id}`;
    if (fonte.grupoLancamento !== undefined) marcarGrupoNoLoteAcompanhamento(fonte.grupoLancamento);
    marcarGrupoNoLoteAcompanhamento(grupo);
    const ordens = ids.map((id) => (id === fonte.id ? fonte.order : p.nextOrder++));
    marcarPaineis(p, panels, base, ids, fonte.id, (panel, id, i, marca, mark, marcaFixa) => {
      p.elements[id] = montarLaje(base, panel, id, ordens[i]!, grupo, marca, mark, marcaFixa, origemGrupo);
    });
    return true;
  }

  // Criação a partir de contorno livre (template `slab` ou campos soltos).
  const template =
    c.slab ??
    (c.boundary !== undefined
      ? makeSlab({
          id: c.id ?? newId('sl'),
          typeId: c.typeId ?? '',
          levelId: c.levelId ?? '',
          boundary: c.boundary,
          ...(c.holes !== undefined ? { holes: c.holes } : {}),
          ...(c.heightOffset !== undefined ? { heightOffset: c.heightOffset } : {}),
        })
      : undefined);
  if (!template) throw new Error(t(lang, 'md_cmd_slab_min_points'));
  if (template.boundary.length < 3) throw new Error(t(lang, 'md_cmd_slab_min_points'));
  if (!p.slabTypes[template.typeId]) throw new Error(t(lang, 'md_cmd_slab_type_missing'));
  const baseId = c.id ?? template.id;
  if (c.ids?.[0] !== baseId && p.elements[baseId]) throw new Error(t(lang, 'md_cmd_slab_id_exists'));
  const baseTemplate: Omit<Slab, 'order'> = { ...template, id: baseId };
  const grupo = c.grupoLancamento ?? `gl_${baseId}`;
  if (template.grupoLancamento !== undefined) marcarGrupoNoLoteAcompanhamento(template.grupoLancamento);
  marcarGrupoNoLoteAcompanhamento(grupo);
  const res = dividirLajePorVigas(p, {
    boundary: baseTemplate.boundary,
    holes: baseTemplate.holes,
    typeId: baseTemplate.typeId,
    levelId: baseTemplate.levelId,
    heightOffset: baseTemplate.heightOffset,
    dividir: c.dividir,
    grupoLancamento: grupo,
  });
  const panels = res.paineis;
  if (panels.length === 0) return true;
  const usados = new Set<Id>();
  const ids = panels.map((_, i) => {
    let id = c.ids?.[i];
    if (id !== undefined) {
      if (usados.has(id) || p.elements[id]) throw new Error(t(lang, 'md_cmd_slab_id_exists'));
    } else if (i === 0) {
      id = baseId;
    } else {
      id = idLivre(p, `${baseId}_${i + 1}`, usados);
    }
    usados.add(id);
    return id;
  });
  const limpo: Omit<Slab, 'order'> = { ...baseTemplate };
  delete limpo.grupoLancamento;
  delete limpo.apoiosBorda;
  delete limpo.balanco;
  const origemGrupo = { boundary: baseTemplate.boundary, holes: baseTemplate.holes };
  delete limpo.armadurasApoio;
  delete limpo.armaduraBalanco;
  const ordens = ids.map(() => p.nextOrder++);
  marcarPaineis(p, panels, limpo, ids, baseId, (panel, id, i, marca, mark, marcaFixa) => {
    p.elements[id] = montarLaje(limpo, panel, id, ordens[i]!, grupo, marca, mark, marcaFixa, origemGrupo);
  });
  return true;
}
