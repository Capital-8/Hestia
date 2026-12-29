import { DETALHES_PREVENTIVO, LEGENDA_INCENDIO, combinacoesPlaca, equipamentosUsadosNoProjeto, idsPisoAntiderrapante, isComponent, legendaDaVista, linhasQuantitativoPreventivo, planViewsOfLevel, projectSheets, projectView3DPoints, sectionTitleOf, temArmaduraDefinida, temDisciplinaPreventivo, temTabelaFerros, tituloNotasGeraisPreventivo, tituloQuadroEspecificacao, kindDoDetalheArmadura, type ArmaduraDetailKind, type ElementoEstrutural, type Project, type SheetViewSource } from '@hestia/model';
import { listarOpcoesQuadroDeCargas } from '@hestia/engine';
import { legendaSoDePlacas, mepSheetSizeMm, nomeDoDetalhePreventivo, t as tRender } from '@hestia/render';
import { t, type Lang } from './i18n.ts';
import { planKey, viewKey } from './viewIdentity.ts';

/**
 * Lista de vistas da janela "Inserir vistas": o que o projeto oferece, agrupado por tipo (plantas dos níveis, cortes,
 * elevações e 3D), e a faixa de linhas que cabe numa lista de altura fixa com rolagem própria. Sem tela: a janela só
 * desenha o que sai daqui.
 */

export type TipoFonteVista = 'plan' | 'section' | 'elevation' | '3d' | 'legend' | 'table' | 'schedule' | 'armadura' | 'unifilar' | 'esquemaQuadro' | 'preventivoPlano' | 'preventivoDetalhe';

export interface FonteVista {
  /** Chave estável da marcação: `plan:<nível>`, `section:<vista>`, `3d:<ponto>` ou `3d` (enquadramento padrão). */
  key: string;
  /** Nome legível: o do nível, o da vista ou o do ponto de vista salvo. */
  label: string;
  view: SheetViewSource;
}

export interface GrupoVistas {
  tipo: TipoFonteVista;
  titulo: string;
  fontes: FonteVista[];
}

/** Linha da lista rolável: cabeçalho de grupo ou uma vista marcável. */
export type LinhaVistas = { kind: 'grupo'; titulo: string } | { kind: 'vista'; fonte: FonteVista };

/**
 * Chave da fonte que corresponde a uma vista já escolhida (arraste do Navegador, com ou sem Shift): a mesma marcação da
 * lista. A planta de disciplina leva o `planId` na chave (`pv:`), senão o arraste marcaria a planta padrão do nível.
 */
export function chaveDaFonteDeVista(v: SheetViewSource): string | null {
  if (v.kind === 'plan') return planKey(v.levelId, v.planId);
  if (v.kind === 'section') return viewKey({ kind: 'section', viewId: v.sectionId });
  if (v.kind === '3d') return v.pointId ? `3d:${v.pointId}` : '3d';
  if (v.kind === 'mepLegend') return `legend:${v.levelId ?? ''}:${v.planId ?? ''}`;
  if (v.kind === 'loadSchedule') return `load:${v.quadroId ?? 'sem'}`;
  if (v.kind === 'mepTable') return v.table === 'fiacao' ? `table:fiacao:${v.levelId ?? ''}` : `table:${v.table}`;
  if (v.kind === 'preventivoTable') return `preventivo:${v.equipamento}`;
  if (v.kind === 'preventivoNotes') return 'preventivo:notes';
  if (v.kind === 'areaTable') return v.scope === 'levels' ? 'sched:areas-levels' : 'sched:areas';
  if (v.kind === 'scheduleTable') return `sched:${v.table}`;
  if (v.kind === 'armaduraDetail') {
    if (v.elementId !== undefined) return `armadura:el:${v.elementId}`;
    if (typeof v.marca === 'string' && v.marca.trim() !== '') return `armadura:m:${v.elementKind ?? ''}:${v.marca.trim()}`;
    return null;
  }
  if (v.kind === 'sheetList') return 'sched:sheetlist';
  if (v.kind === 'unifilar') return `unif:${v.quadroId ?? 'sem-quadro'}`;
  if (v.kind === 'esquemaQuadro') return `esq:${v.quadroId}`;
  if (v.kind === 'planoEmergencia') return `emerg:${v.levelId}`;
  if (v.kind === 'detalhePreventivo') return `detprev:${v.detalhe}`;
  return null;
}

/** Grupos na ordem: plantas, cortes, elevações e 3D. Grupo vazio some (o 3D sempre tem o enquadramento padrão). */
function sufixoDoNivel(p: Project, levelId: string): string {
  const nivel = p.levels.find((l) => l.id === levelId);
  return nivel ? ` · ${nivel.name}` : '';
}

export function gruposDeVistas(p: Project, lang: Lang): GrupoVistas[] {
  // Cada nível traz a planta padrão e, logo depois, as plantas de disciplina dele (decisão 0060 §6).
  const plantas: FonteVista[] = p.levels.flatMap((l): FonteVista[] => [
    { key: planKey(l.id), label: l.name, view: { kind: 'plan', levelId: l.id } },
    ...planViewsOfLevel(p, l.id).map((pv): FonteVista => ({ key: planKey(l.id, pv.id), label: `${l.name} · ${pv.name}`, view: { kind: 'plan', levelId: l.id, planId: pv.id } })),
  ]);
  const porTipo = (kind: 'section' | 'elevation'): FonteVista[] =>
    p.views
      .filter((v) => (kind === 'elevation' ? v.kind === 'elevation' : v.kind !== 'elevation'))
      .map((v) => ({ key: viewKey({ kind: 'section', viewId: v.id }), label: sectionTitleOf(v), view: { kind: 'section', sectionId: v.id } }));
  const modelos: FonteVista[] = [
    ...projectView3DPoints(p).map((ponto) => ({ key: `3d:${ponto.id}`, label: ponto.name, view: { kind: '3d' as const, pointId: ponto.id } })),
    { key: '3d', label: t(lang, 'dlc_src_3d_default'), view: { kind: '3d' } },
  ];
  // Legendas elétricas/incêndio/placas e tabelas MEP (G4): só aparecem quando a vista tem o que desenhar.
  const temLegenda = (levelId: string): boolean => {
    if (legendaDaVista(p, levelId).length > 0 || combinacoesPlaca(p, { levelId }).length > 0) return true;
    if (idsPisoAntiderrapante(p, levelId).length > 0) return true;
    const ids = new Set(LEGENDA_INCENDIO.map((i) => i.familiaId));
    return Object.values(p.elements).some((e) => isComponent(e) && e.levelId === levelId && ids.has(e.familyId));
  };
  const legendas: FonteVista[] = p.levels
    .filter((l) => temLegenda(l.id))
    .map((l): FonteVista => ({
      key: `legend:${l.id}:`,
      label: legendaSoDePlacas(p, l.id) ? t(lang, 'm99_legenda_no', { nivel: l.name }) : `${t(lang, 'cvs_ins_legend_name')} · ${l.name}`,
      view: { kind: 'mepLegend', levelId: l.id },
    }));
  const tabelas: FonteVista[] = [];
  for (const q of listarOpcoesQuadroDeCargas(p)) {
    tabelas.push({
      key: `load:${q.quadroId ?? 'sem'}`,
      label: `${t(lang, 'cvs_ins_load_name')} · ${q.nome}`,
      view: { kind: 'loadSchedule', quadroId: q.quadroId },
    });
  }
  const categoriasMep = new Set(['dispositivo_eletrico', 'eletroduto', 'luminaria', 'iluminacao', 'tubulacao', 'conexao_tubo', 'loucas', 'terminal_hidraulico']);
  const temMep = Object.values(p.elements).some((e) => {
    const categoria = e.kind === 'component' ? p.componentFamilies?.[e.familyId]?.categoria : undefined;
    return categoria !== undefined && categoriasMep.has(categoria);
  });
  if (temMep) {
    tabelas.push({ key: 'table:eletrico', label: t(lang, 'cvs_ins_table_electrical'), view: { kind: 'mepTable', table: 'eletrico' } });
    tabelas.push({ key: 'table:hidraulico', label: t(lang, 'cvs_ins_table_hydraulic'), view: { kind: 'mepTable', table: 'hidraulico' } });
  }
  // A legenda dos números de fiação de cada planta elétrica (a mesma que o conjunto automático coloca).
  for (const pv of p.levels.flatMap((l) => planViewsOfLevel(p, l.id)).filter((v) => v.discipline === 'eletrico')) {
    const view: SheetViewSource = { kind: 'mepTable', table: 'fiacao', levelId: pv.levelId, planId: pv.id };
    if (mepSheetSizeMm(p, view, lang)) tabelas.push({ key: `table:fiacao:${pv.levelId}`, label: `${tRender(lang, 'rn_sheet_wiring_table')}${sufixoDoNivel(p, pv.levelId)}`, view });
  }
  if (combinacoesPlaca(p).length > 0) {
    tabelas.push({ key: 'table:placas', label: t(lang, 'cvs_ins_table_plates'), view: { kind: 'mepTable', table: 'placas' } });
  }
  // Quadros de especificação e notas gerais do preventivo (0.3.0): um quadro por equipamento usado; as notas aparecem
  // quando o projeto já tem preventivo (disciplina, equipamento de incêndio ou notas editadas). Projeto sem preventivo
  // continua com a mesma lista de antes.
  const equipamentos = equipamentosUsadosNoProjeto(p);
  for (const eq of equipamentos) {
    tabelas.push({ key: `preventivo:${eq}`, label: tituloQuadroEspecificacao(eq, lang), view: { kind: 'preventivoTable', equipamento: eq } });
  }
  const temIncendio = Object.values(p.elements).some((e) => e.kind === 'component' && e.familyId.startsWith('fam_inc_'));
  if (equipamentos.length > 0 || temIncendio || p.preventivoNotasGerais !== undefined || temDisciplinaPreventivo(p)) {
    tabelas.push({ key: 'preventivo:notes', label: tituloNotasGeraisPreventivo(lang), view: { kind: 'preventivoNotes' } });
  }
  if (linhasQuantitativoPreventivo(p).length > 0 || idsPisoAntiderrapante(p).length > 0) {
    tabelas.push({ key: 'table:incendio', label: t(lang, 'cvs_ins_table_fire'), view: { kind: 'mepTable', table: 'incendio' } });
  }
  // Tabelas e quadros do programa (D-1/D-8): listados quando há o que desenhar; a lista de desenhos aparece quando o
  // projeto já tem prancha (a capa). A área continua na vista própria `areaTable`.
  const doPrograma: FonteVista[] = [];
  const kinds = new Set(Object.values(p.elements).map((e) => e.kind));
  if ((p.areaPlans ?? []).length > 0) doPrograma.push({ key: 'sched:areas', label: t(lang, 'cvs_ins_table_areas'), view: { kind: 'areaTable' } });
  const idsIncendio = new Set(LEGENDA_INCENDIO.map((i) => i.familiaId));
  const temPreventivo = Object.values(p.elements).some((e) => isComponent(e) && (idsIncendio.has(e.familyId) || e.familyId.startsWith('fam_inc_')));
  if ((p.areaPlans ?? []).length > 0 || temPreventivo) {
    doPrograma.push({ key: 'sched:areas-levels', label: t(lang, 'prevp_area_table_name'), view: { kind: 'areaTable', scope: 'levels' } });
  }
  const addTabela = (table: Extract<SheetViewSource, { kind: 'scheduleTable' }>['table'], labelKey: Parameters<typeof t>[1], quando: boolean): void => {
    if (quando) doPrograma.push({ key: `sched:${table}`, label: t(lang, labelKey), view: { kind: 'scheduleTable', table } });
  };
  addTabela('openings', 'cvn_br_sched_openings', kinds.has('door') || kinds.has('window'));
  addTabela('rooms', 'cvn_br_sched_rooms', kinds.has('room'));
  addTabela('walls', 'cvn_br_sched_walls', kinds.has('wall'));
  addTabela('materials', 'cvs_ins_table_materials', kinds.has('wall'));
  addTabela('floors', 'cvn_br_sched_floors', kinds.has('floor'));
  addTabela('slabs', 'cvn_br_sched_slabs', kinds.has('slab'));
  addTabela('ceilings', 'cvn_br_sched_ceilings', kinds.has('ceiling'));
  addTabela('roofs', 'cvn_br_sched_roofs', kinds.has('roof'));
  addTabela('stairs', 'cvn_br_sched_stairs', kinds.has('stair'));
  addTabela('ramps', 'cvn_br_sched_ramps', kinds.has('ramp'));
  addTabela('railings', 'cvs_ins_table_railings', kinds.has('railing'));
  addTabela('columns', 'cvs_ins_table_columns', kinds.has('column'));
  addTabela('beams', 'cvs_ins_table_beams', kinds.has('beam'));
  addTabela('footings', 'cvs_ins_table_footings', kinds.has('footing'));
  addTabela('ferros', 'cvs_ins_table_rebar', temTabelaFerros(p));
  const temArmadura = Object.values(p.elements).some((e) => temArmaduraDefinida(p, e));
  addTabela('resumoAco', 'cvs_ins_table_steel_summary', temArmadura);
  addTabela('tabelaPesos', 'cvs_ins_table_pesos', temArmadura);
  if (projectSheets(p).length > 0) doPrograma.push({ key: 'sched:sheetlist', label: t(lang, 'cvs_ins_table_sheetlist'), view: { kind: 'sheetList' } });
  // Detalhes de armadura (apresentação, sem cálculo): uma entrada por marca (elementos com marca) ou por elemento sem marca.
  const detalhesArmadura: FonteVista[] = [];
  const porMarca = new Map<string, { kind: ArmaduraDetailKind; marca: string; pecas: number }>();
  const elementoDetalhe = (e: ElementoEstrutural, kind: ArmaduraDetailKind): void => {
    if (!temArmaduraDefinida(p, e)) return;
    const marca = typeof e.marca === 'string' ? e.marca.trim() : '';
    if (marca !== '') {
      const k = `${kind}|${marca}`;
      const atual = porMarca.get(k);
      if (atual) atual.pecas += 1;
      else porMarca.set(k, { kind, marca, pecas: 1 });
      return;
    }
    const nome = e.mark?.trim() || e.id;
    detalhesArmadura.push({
      key: `armadura:el:${e.id}`,
      label: t(lang, 'cvs_ins_armadura_element', { nome }),
      view: { kind: 'armaduraDetail', elementId: e.id },
    });
  };
  for (const e of Object.values(p.elements)) {
    const kind = kindDoDetalheArmadura(e);
    if (kind) elementoDetalhe(e as ElementoEstrutural, kind);
  }
  for (const item of porMarca.values()) {
    detalhesArmadura.push({
      key: `armadura:m:${item.kind}:${item.marca}`,
      label: t(lang, 'cvs_ins_armadura_mark', { marca: item.marca, n: item.pecas }),
      view: { kind: 'armaduraDetail', marca: item.marca, elementKind: item.kind },
    });
  }
  detalhesArmadura.sort((a, b) => a.label.localeCompare(b.label));
  const grupos: GrupoVistas[] = [
    { tipo: 'plan', titulo: t(lang, 'cvs_ins_group_plan'), fontes: plantas },
    { tipo: 'section', titulo: t(lang, 'cvs_ins_group_section'), fontes: porTipo('section') },
    { tipo: 'elevation', titulo: t(lang, 'cvs_ins_group_elevation'), fontes: porTipo('elevation') },
    { tipo: '3d', titulo: t(lang, 'cvs_ins_group_3d'), fontes: modelos },
    { tipo: 'legend', titulo: t(lang, 'cvs_ins_group_legend'), fontes: legendas },
    { tipo: 'table', titulo: t(lang, 'cvs_ins_group_table'), fontes: tabelas },
    { tipo: 'schedule', titulo: t(lang, 'cvs_ins_group_schedule'), fontes: doPrograma },
    { tipo: 'armadura', titulo: t(lang, 'cvs_ins_group_armadura'), fontes: detalhesArmadura },
    {
      tipo: 'unifilar',
      titulo: t(lang, 'm67_unifilar_node'),
      fontes: listarOpcoesQuadroDeCargas(p).map((q): FonteVista => ({
        key: `unif:${q.quadroId ?? 'sem-quadro'}`,
        label: q.quadroId === null ? t(lang, 'm52_sem_quadro') : q.nome,
        view: { kind: 'unifilar', ...(q.quadroId === null ? {} : { quadroId: q.quadroId }) },
      })),
    },
    {
      tipo: 'esquemaQuadro',
      titulo: t(lang, 'm67_esquema_quadro_node'),
      fontes: Object.values(p.elements).flatMap((el): FonteVista[] => (el.kind === 'component' && (el.modulos ?? []).length > 0
        ? [{ key: `esq:${el.id}`, label: `${p.componentFamilies?.[el.familyId]?.nome ?? el.id}${sufixoDoNivel(p, el.levelId)}`, view: { kind: 'esquemaQuadro', quadroId: el.id } }]
        : [])),
    },
    {
      tipo: 'preventivoPlano',
      titulo: t(lang, 'cvs_ins_group_prev_plano'),
      fontes: p.levels.map((l): FonteVista => ({ key: `emerg:${l.id}`, label: l.name, view: { kind: 'planoEmergencia', levelId: l.id } })),
    },
    {
      tipo: 'preventivoDetalhe',
      titulo: t(lang, 'cvs_ins_group_prev_detalhes'),
      fontes: DETALHES_PREVENTIVO.map((d): FonteVista => ({ key: `detprev:${d.id}`, label: nomeDoDetalhePreventivo(lang, d.id), view: { kind: 'detalhePreventivo', detalhe: d.id } })),
    },
  ];
  return grupos.filter((g) => g.fontes.length > 0);
}

/** Uma lista só, com o cabeçalho de cada grupo antes das vistas dele. */
export function linhasDeVistas(grupos: readonly GrupoVistas[]): LinhaVistas[] {
  return grupos.flatMap((g): LinhaVistas[] => [{ kind: 'grupo', titulo: g.titulo }, ...g.fontes.map((fonte): LinhaVistas => ({ kind: 'vista', fonte }))]);
}

/**
 * Índices (inclusivos) das linhas que aparecem numa lista de altura fixa, com `linhaPx` por linha, rolada até
 * `rolagemPx` e com `alturaPx` de janela. `folga` linhas a mais de cada lado evitam espaço vazio ao rolar. Lista vazia:
 * primeira 0 e última -1.
 */
export function faixaVisivel(total: number, linhaPx: number, rolagemPx: number, alturaPx: number, folga = 4): { primeira: number; ultima: number } {
  if (total <= 0) return { primeira: 0, ultima: -1 };
  const primeira = Math.min(Math.max(Math.floor(rolagemPx / linhaPx) - folga, 0), total - 1);
  const ultima = Math.min(Math.max(Math.ceil((rolagemPx + alturaPx) / linhaPx) + folga - 1, primeira), total - 1);
  return { primeira, ultima };
}
