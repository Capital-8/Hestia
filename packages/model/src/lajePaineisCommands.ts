import type { Vec2 } from '@hestia/geom';
import type { Command } from './commands.ts';
import { t, type Lang } from './i18n.ts';
import { newId } from './ids.ts';
import { dividirLajePorVigas, type OpcoesPaineisLaje, type PainelLajeCalculado } from './lajePaineis.ts';
import { makeSlab } from './slab.ts';
import { isSlab, type Id, type Project, type Slab } from './types.ts';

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
): Slab {
  const limpo: Omit<Slab, 'order'> = { ...base };
  delete limpo.grupoLancamento;
  delete limpo.apoiosBorda;
  delete limpo.balanco;
  return {
    ...limpo,
    id,
    kind: 'slab',
    boundary: copiarAnel(panel.boundary),
    holes: panel.holes.map(copiarAnel),
    mark: panel.marca,
    grupoLancamento: grupo,
    apoiosBorda: panel.apoiosBorda.map((a) => ({ ...a })),
    ...(panel.balanco ? { balanco: true } : {}),
    order: ordem,
  };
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
      grupoLancamento: c.grupoLancamento ?? `gl_${fonte.id}`,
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
    const base = { ...fonte };
    delete base.apoiosBorda;
    delete base.grupoLancamento;
    delete base.balanco;
    if (!ids.includes(fonte.id)) delete p.elements[fonte.id];
    const grupo = opcoes.grupoLancamento ?? `gl_${fonte.id}`;
    panels.forEach((panel, i) => {
      const id = ids[i]!;
      const ordem = id === fonte.id ? fonte.order : p.nextOrder++;
      p.elements[id] = montarLaje(base, panel, id, ordem, grupo);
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
  panels.forEach((panel, i) => {
    const id = ids[i]!;
    p.elements[id] = montarLaje(limpo, panel, id, p.nextOrder++, grupo);
  });
  return true;
}
