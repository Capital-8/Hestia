/* eslint-disable max-lines -- quadro de quantitativos e tabelas de ferros das pranchas no mesmo módulo puro. */
import {
  buildCeilingSchedule,
  buildFloorSchedule,
  buildGuardaCorpoSchedule,
  buildOpeningSchedule,
  buildRampSchedule,
  buildRoofSchedule,
  buildRoomSchedule,
  buildSlabSchedule,
  buildStairSchedule,
  buildWallSchedule,
} from '@hestia/engine';
import { barrasDoElemento, elementosDoDetalheArmadura, formatQuantity, formatarNumeroTabelaFerros, tabelaFerrosDoProjeto, unitsOf, type ArmaduraDetailKind, type Id, type Project, type Quantity, type SheetTableBlock, type SheetViewport, type SheetViewSource } from '@hestia/model';
import { t, type Lang } from '../i18n.ts';
import { tx } from '../detalhamento/textos.ts';
import { ESTILO_DESENHO_DETALHAMENTO, larguraTextoMm } from '../detalhamento/estilo.ts';
import { larguraTextoMm as larguraTextoPapelMm, paperTableHeightMm, paperTablePartsOf, type PaperTableContent, type PaperTableRow } from './paperTable.ts';
import { TABELA_BLOCO_ESPACO_MM } from './tabelaPaginacao.ts';
import { emptyParts, type ViewportParts } from './types.ts';
import { conteudoDaTabelaEstrutura } from './scheduleTablesEstrutura.ts';

/** Quadros/quantitativos do programa desenhados em mm de papel na prancha (mesmo desenho na tela, PDF e DXF). */
const num = (p: Project, q: Quantity, v: number, decimals = 2): string =>
  formatQuantity(unitsOf(p), q, v, { decimals, withUnit: false });

type ScheduleView = Extract<SheetViewSource, { kind: 'scheduleTable' }>;

/**
 * Ids dos elementos escolhidos no quadro de ferros/resumo (ausente = projeto inteiro). A tabela lê o projeto COMPLETO
 * com esse escopo: a geração da armadura das vigas depende dos apoios (pilares/vigas) fora do escopo e um projeto
 * recortado mudaria os cortes e emendas, fazendo o resumo de aço não fechar com as tabelas das peças na folha.
 */
function idsComEscopo(p: Project, view: ScheduleView): readonly Id[] | undefined {
  const temEscopo =
    (Array.isArray(view.elementoIds) && view.elementoIds.length > 0) ||
    view.elementId !== undefined ||
    (typeof view.marca === 'string' && view.marca.trim() !== '');
  if (!temEscopo) return undefined;
  const ids = new Set<Id>();
  if (Array.isArray(view.elementoIds) && view.elementoIds.length > 0) {
    for (const id of view.elementoIds) ids.add(id);
  } else if (view.elementId !== undefined) {
    ids.add(view.elementId);
  } else if (typeof view.marca === 'string' && view.marca.trim() !== '') {
    for (const e of elementosDoDetalheArmadura(p, { marca: view.marca, ...(view.elementKind !== undefined ? { elementKind: view.elementKind as ArmaduraDetailKind } : {}) })) {
      ids.add(e.id);
    }
  }
  return [...ids];
}

function conteudoDaTabela(p: Project, view: ScheduleView, lang: Lang): PaperTableContent {
  const table = view.table;
  const title = (key: Parameters<typeof t>[1]): string => t(lang, key);
  switch (table) {
    case 'openings': {
      const s = buildOpeningSchedule(p, lang);
      const rows: PaperTableRow[] = s.rows.map((r) => ({
        cells: [r.code || '—', r.typeName, num(p, 'length', r.width), num(p, 'length', r.height), String(r.count), num(p, 'area', r.totalArea)],
      }));
      rows.push({ strong: true, cells: [title('rn_sheet_schedule_total'), '', '', '', String(s.totals.count), num(p, 'area', s.totals.totalArea)] });
      return {
        title: title('rn_sheet_schedule_openings'),
        widthMm: 210,
        columns: [
          { label: t(lang, 'rn_col_code'), weight: 0.1 },
          { label: t(lang, 'rn_col_type'), weight: 0.44 },
          { label: t(lang, 'rn_col_width'), weight: 0.1, right: true },
          { label: t(lang, 'rn_col_height'), weight: 0.1, right: true },
          { label: t(lang, 'rn_col_quantity'), weight: 0.1, right: true },
          { label: t(lang, 'rn_col_area'), weight: 0.16, right: true },
        ],
        rows,
      };
    }
    case 'rooms': {
      const s = buildRoomSchedule(p);
      const rows: PaperTableRow[] = s.rows.map((r) => ({
        cells: [r.number, r.name, r.levelName, num(p, 'area', r.area), num(p, 'length', r.perimeter), num(p, 'volume', r.volume, 3)],
      }));
      rows.push({
        strong: true,
        cells: [title('rn_sheet_schedule_total'), String(s.totals.count), '', num(p, 'area', s.totals.area), num(p, 'length', s.totals.perimeter), num(p, 'volume', s.totals.volume, 3)],
      });
      return {
        title: title('rn_sheet_schedule_rooms'),
        widthMm: 200,
        columns: [
          { label: t(lang, 'rn_col_no'), weight: 0.1 },
          { label: t(lang, 'rn_col_room'), weight: 0.32 },
          { label: t(lang, 'rn_col_level'), weight: 0.18 },
          { label: t(lang, 'rn_col_area'), weight: 0.14, right: true },
          { label: t(lang, 'rn_col_perimeter'), weight: 0.12, right: true },
          { label: t(lang, 'rn_col_volume'), weight: 0.14, right: true },
        ],
        rows,
      };
    }
    case 'walls': {
      const s = buildWallSchedule(p, lang);
      const rows: PaperTableRow[] = s.rows.map((r) => ({
        cells: [r.mark, r.typeName, r.levelName, num(p, 'length', r.length), num(p, 'area', r.netFaceArea), num(p, 'volume', r.volume, 3)],
      }));
      rows.push({
        strong: true,
        cells: [title('rn_sheet_schedule_total'), String(s.totals.count), '', num(p, 'length', s.totals.length), num(p, 'area', s.totals.netFaceArea), num(p, 'volume', s.totals.volume, 3)],
      });
      return {
        title: title('rn_sheet_schedule_walls'),
        widthMm: 200,
        columns: [
          { label: t(lang, 'rn_col_mark'), weight: 0.1 },
          { label: t(lang, 'rn_col_type'), weight: 0.28 },
          { label: t(lang, 'rn_col_level'), weight: 0.16 },
          { label: t(lang, 'rn_col_length'), weight: 0.14, right: true },
          { label: t(lang, 'rn_col_net_area'), weight: 0.16, right: true },
          { label: t(lang, 'rn_col_volume'), weight: 0.16, right: true },
        ],
        rows,
      };
    }
    case 'materials': {
      const s = buildWallSchedule(p, lang);
      const rows: PaperTableRow[] = s.volumeByMaterial.map((m) => ({ cells: [m.name, num(p, 'volume', m.volume, 3)] }));
      const total = s.volumeByMaterial.reduce((acc, m) => acc + m.volume, 0);
      rows.push({ strong: true, cells: [title('rn_sheet_schedule_total'), num(p, 'volume', total, 3)] });
      return {
        title: title('rn_sheet_schedule_materials'),
        widthMm: 160,
        columns: [
          { label: t(lang, 'rn_col_material'), weight: 0.72 },
          { label: t(lang, 'rn_col_volume'), weight: 0.28, right: true },
        ],
        rows,
      };
    }
    case 'floors': {
      const s = buildFloorSchedule(p);
      const rows: PaperTableRow[] = s.rows.map((r) => ({
        cells: [r.mark, r.typeName, r.levelName, num(p, 'area', r.area), num(p, 'length', r.perimeter), num(p, 'volume', r.volume, 3)],
      }));
      rows.push({
        strong: true,
        cells: [title('rn_sheet_schedule_total'), String(s.totals.count), '', num(p, 'area', s.totals.area), num(p, 'length', s.totals.perimeter), num(p, 'volume', s.totals.volume, 3)],
      });
      return {
        title: title('rn_sheet_schedule_floors'),
        widthMm: 200,
        columns: [
          { label: t(lang, 'rn_col_mark'), weight: 0.1 },
          { label: t(lang, 'rn_col_type'), weight: 0.28 },
          { label: t(lang, 'rn_col_level'), weight: 0.16 },
          { label: t(lang, 'rn_col_area'), weight: 0.14, right: true },
          { label: t(lang, 'rn_col_perimeter'), weight: 0.14, right: true },
          { label: t(lang, 'rn_col_volume'), weight: 0.18, right: true },
        ],
        rows,
      };
    }
    case 'slabs': {
      const s = buildSlabSchedule(p);
      const rows: PaperTableRow[] = s.rows.map((r) => ({
        cells: [r.mark, r.typeName, r.levelName, num(p, 'area', r.planArea), num(p, 'length', r.perimeter), num(p, 'volume', r.volume, 3)],
      }));
      rows.push({
        strong: true,
        cells: [title('rn_sheet_schedule_total'), String(s.totals.count), '', num(p, 'area', s.totals.planArea), num(p, 'length', s.totals.perimeter), num(p, 'volume', s.totals.volume, 3)],
      });
      return {
        title: title('rn_sheet_schedule_slabs'),
        widthMm: 200,
        columns: [
          { label: t(lang, 'rn_col_mark'), weight: 0.1 },
          { label: t(lang, 'rn_col_type'), weight: 0.28 },
          { label: t(lang, 'rn_col_level'), weight: 0.16 },
          { label: t(lang, 'rn_col_plan_area'), weight: 0.14, right: true },
          { label: t(lang, 'rn_col_perimeter'), weight: 0.14, right: true },
          { label: t(lang, 'rn_col_volume'), weight: 0.18, right: true },
        ],
        rows,
      };
    }
    case 'ceilings': {
      const s = buildCeilingSchedule(p);
      const rows: PaperTableRow[] = s.rows.map((r) => ({
        cells: [r.mark, r.typeName, r.levelName, num(p, 'area', r.area), num(p, 'length', r.perimeter), num(p, 'volume', r.volume, 3)],
      }));
      rows.push({
        strong: true,
        cells: [title('rn_sheet_schedule_total'), String(s.totals.count), '', num(p, 'area', s.totals.area), num(p, 'length', s.totals.perimeter), num(p, 'volume', s.totals.volume, 3)],
      });
      return {
        title: title('rn_sheet_schedule_ceilings'),
        widthMm: 200,
        columns: [
          { label: t(lang, 'rn_col_mark'), weight: 0.1 },
          { label: t(lang, 'rn_col_type'), weight: 0.28 },
          { label: t(lang, 'rn_col_level'), weight: 0.16 },
          { label: t(lang, 'rn_col_area'), weight: 0.14, right: true },
          { label: t(lang, 'rn_col_perimeter'), weight: 0.14, right: true },
          { label: t(lang, 'rn_col_volume'), weight: 0.18, right: true },
        ],
        rows,
      };
    }
    case 'roofs': {
      const s = buildRoofSchedule(p, lang);
      const rows: PaperTableRow[] = s.rows.map((r) => ({
        cells: [r.mark, r.typeName, r.levelName, num(p, 'area', r.planArea), num(p, 'area', r.faceArea), num(p, 'volume', r.volume, 3)],
      }));
      rows.push({
        strong: true,
        cells: [title('rn_sheet_schedule_total'), String(s.totals.count), '', num(p, 'area', s.totals.planArea), num(p, 'area', s.totals.faceArea), num(p, 'volume', s.totals.volume, 3)],
      });
      return {
        title: title('rn_sheet_schedule_roofs'),
        widthMm: 200,
        columns: [
          { label: t(lang, 'rn_col_mark'), weight: 0.1 },
          { label: t(lang, 'rn_col_type'), weight: 0.28 },
          { label: t(lang, 'rn_col_level'), weight: 0.16 },
          { label: t(lang, 'rn_col_plan_area'), weight: 0.14, right: true },
          { label: t(lang, 'rn_col_face_area'), weight: 0.14, right: true },
          { label: t(lang, 'rn_col_volume'), weight: 0.18, right: true },
        ],
        rows,
      };
    }
    case 'stairs': {
      const s = buildStairSchedule(p);
      const rows: PaperTableRow[] = s.rows.map((r) => ({
        cells: [r.mark, r.typeName, r.baseLevelName, String(r.riserCount), num(p, 'length', r.treadMean), num(p, 'area', r.planArea), num(p, 'volume', r.volume, 3)],
      }));
      rows.push({
        strong: true,
        cells: [title('rn_sheet_schedule_total'), String(s.totals.count), '', '', '', num(p, 'area', s.totals.planArea), num(p, 'volume', s.totals.volume, 3)],
      });
      return {
        title: title('rn_sheet_schedule_stairs'),
        widthMm: 210,
        columns: [
          { label: t(lang, 'rn_col_mark'), weight: 0.09 },
          { label: t(lang, 'rn_col_type'), weight: 0.25 },
          { label: t(lang, 'rn_col_level'), weight: 0.16 },
          { label: t(lang, 'rn_col_risers'), weight: 0.1, right: true },
          { label: t(lang, 'rn_col_tread'), weight: 0.1, right: true },
          { label: t(lang, 'rn_col_area'), weight: 0.14, right: true },
          { label: t(lang, 'rn_col_volume'), weight: 0.16, right: true },
        ],
        rows,
      };
    }
    case 'ramps': {
      const s = buildRampSchedule(p);
      const rows: PaperTableRow[] = s.rows.map((r) => ({
        cells: [r.mark, r.typeName, r.baseLevelName, num(p, 'slope', r.slope, 2), num(p, 'length', r.pathLength), num(p, 'area', r.planArea), num(p, 'volume', r.volume, 3)],
      }));
      rows.push({
        strong: true,
        cells: [title('rn_sheet_schedule_total'), String(s.totals.count), '', '', '', num(p, 'area', s.totals.planArea), num(p, 'volume', s.totals.volume, 3)],
      });
      return {
        title: title('rn_sheet_schedule_ramps'),
        widthMm: 210,
        columns: [
          { label: t(lang, 'rn_col_mark'), weight: 0.09 },
          { label: t(lang, 'rn_col_type'), weight: 0.25 },
          { label: t(lang, 'rn_col_level'), weight: 0.16 },
          { label: t(lang, 'rn_col_slope'), weight: 0.1, right: true },
          { label: t(lang, 'rn_col_length'), weight: 0.12, right: true },
          { label: t(lang, 'rn_col_area'), weight: 0.12, right: true },
          { label: t(lang, 'rn_col_volume'), weight: 0.16, right: true },
        ],
        rows,
      };
    }
    case 'railings': {
      const s = buildGuardaCorpoSchedule(p);
      const rows: PaperTableRow[] = s.rows.map((r) => ({
        cells: [r.typeName, r.levelName, num(p, 'length', r.comprimentoDesenvolvido), String(r.balaustres), String(r.postes), num(p, 'volume', r.volume, 3)],
      }));
      const total = s.rows.reduce((acc, r) => acc + r.comprimentoDesenvolvido, 0);
      rows.push({ strong: true, cells: [title('rn_sheet_schedule_total'), String(s.rows.length), num(p, 'length', total), '', '', ''] });
      return {
        title: title('rn_sheet_schedule_railings'),
        widthMm: 190,
        columns: [
          { label: t(lang, 'rn_col_type'), weight: 0.28 },
          { label: t(lang, 'rn_col_level'), weight: 0.18 },
          { label: t(lang, 'rn_col_length'), weight: 0.14, right: true },
          { label: t(lang, 'rn_col_balusters'), weight: 0.14, right: true },
          { label: t(lang, 'rn_col_posts'), weight: 0.12, right: true },
          { label: t(lang, 'rn_col_volume'), weight: 0.14, right: true },
        ],
        rows,
      };
    }
    case 'columns':
    case 'beams':
    case 'footings':
      return conteudoDaTabelaEstrutura(p, table, lang);
    case 'ferros': {
      const escopo = idsComEscopo(p, view);
      const tf = tabelaFerrosDoProjeto(p, { lang, ...(escopo ? { elementoIds: escopo } : {}) });
      const fmt = (v: number, casas: number): string => formatarNumeroTabelaFerros(v, casas, lang);
      const rows: PaperTableRow[] = [];
      for (const g of tf.grupos) {
        const rotulo = g.rotulo ?? g.marca;
        rows.push({ strong: true, cells: [g.pecas > 1 ? `${rotulo} x ${g.pecas} ${t(lang, 'rn_rebar_pieces')}` : rotulo, '', '', '', ''] });
        for (const pos of g.posicoes) {
          rows.push({
            cells: [
              pos.posicao,
              fmt(pos.bitolaMm, 1),
              String(pos.quantidade),
              pos.variaveis ? 'VAR' : String(pos.comprimentoUnitarioCm),
              fmt(pos.comprimentoTotalM, 3),
            ],
          });
        }
        for (const tb of g.totaisPorBitola) {
          rows.push({
            strong: true,
            cells: [title('rn_rebar_total'), `Ø${fmt(tb.bitolaMm, 1)}`, '', '', fmt(tb.comprimentoTotalM, 3)],
          });
        }
      }
      return pesosProporcionais({
        title: title('rn_sheet_schedule_rebar'),
        widthMm: 190,
        grade: true,
        columns: [
          { label: t(lang, 'rn_rebar_col_pos'), weight: 0.16 },
          { label: t(lang, 'rn_rebar_col_diameter'), weight: 0.14, right: true },
          { label: t(lang, 'rn_rebar_col_qty'), weight: 0.12, right: true },
          { label: t(lang, 'rn_rebar_col_unit_cm'), weight: 0.28, right: true },
          { label: t(lang, 'rn_rebar_col_total_m'), weight: 0.30, right: true },
        ],
        rows,
      });
    }
    case 'resumoAco':
    case 'tabelaPesos': {
      const escopo = idsComEscopo(p, view);
      const tf = tabelaFerrosDoProjeto(p, { lang, ...(escopo ? { elementoIds: escopo } : {}), ...(view.perdaPct !== undefined ? { perdaPct: view.perdaPct } : {}) });
      const fmt = (v: number, casas: number): string => formatarNumeroTabelaFerros(v, casas, lang);
      const fator = 1 + tf.perdaPct / 100;
      // Mesma tabela de pesos das peças: classe do aço, bitola, comprimento e peso com 2 casas.
      const porClasse = new Map<string, { material: string; bitolaMm: number; comprimentoTotalM: number; pesoKg: number }>();
      for (const g of tf.grupos) {
        for (const pos of g.posicoes) {
          const material = pos.material?.trim() || '-';
          const k = `${material}|${pos.bitolaMm}`;
          const e = porClasse.get(k) ?? { material, bitolaMm: pos.bitolaMm, comprimentoTotalM: 0, pesoKg: 0 };
          e.comprimentoTotalM += pos.comprimentoTotalM;
          e.pesoKg += pos.pesoTotalKg * fator;
          porClasse.set(k, e);
        }
      }
      const linhas = [...porClasse.values()].sort((a, b) => a.bitolaMm - b.bitolaMm || (a.material < b.material ? -1 : a.material > b.material ? 1 : 0));
      const rows: PaperTableRow[] = linhas.map((b) => ({
        cells: [b.material, `Ø${fmt(b.bitolaMm, 1)}`, fmt(b.comprimentoTotalM, 2), fmt(b.pesoKg, 2)],
      }));
      rows.push({
        strong: true,
        cells: [title('rn_sheet_schedule_total'), '', fmt(tf.resumo.total.comprimentoTotalM, 2), fmt(tf.resumo.total.pesoKg, 2)],
      });
      const pesoLabel = tf.perdaPct > 0
        ? `${t(lang, 'rn_rebar_col_weight')} +${fmt(tf.perdaPct, 2)}%`
        : t(lang, 'rn_rebar_col_weight');
      const notes = table === 'resumoAco'
        ? [
            `${tx(lang, 'volumeConcreto')} = ${formatQuantity(unitsOf(p, lang), 'volume', tf.resumo.volumeConcretoM3, { decimals: 2 })}`,
            `${tx(lang, 'areaForma')} = ${formatQuantity(unitsOf(p, lang), 'area', tf.resumo.areaFormaM2, { decimals: 2 })}`,
          ]
        : undefined;
      const tituloTabela = tituloComEscopo(p, view, title(table === 'tabelaPesos' ? 'rn_sheet_schedule_tabela_pesos' : 'rn_sheet_schedule_resumo_aco'), lang);
      // O título impresso em corpo próprio não pode passar da caixa do quadro (inclusive com o escopo da soma):
      // usa a mesma largura de caracteres do desenho do quadro, com a estimativa do estilo como piso.
      const fonteTitulo = ESTILO_DESENHO_DETALHAMENTO.texto.tituloMm * 0.8;
      const larguraTituloTexto = Math.max(larguraTextoMm(tituloTabela, fonteTitulo), larguraTextoPapelMm(tituloTabela, fonteTitulo));
      const larguraTitulo = 2 * 1.6 + 1.4 + larguraTituloTexto + 1.4;
      return {
        title: tituloTabela,
        widthMm: Math.max(175, larguraTitulo),
        grade: true,
        columns: [
          { label: tx(lang, 'aco'), weight: 0.2 },
          { label: t(lang, 'rn_rebar_col_diameter'), weight: 0.18, right: true },
          { label: t(lang, 'rn_rebar_col_total_m'), weight: 0.32, right: true },
          { label: pesoLabel, weight: 0.3, right: true },
        ],
        rows,
        ...(notes ? { notes } : {}),
      };
    }
  }
}

/** Resumo de um grupo de peças diz de quem é a soma: "Resumo de aço - Vigas, Térreo (soma de 14 peças)". */
function tituloComEscopo(p: Project, view: ScheduleView, titulo: string, lang: Lang): string {
  // Só conta quem tem aço: o contrapiso de um pavimento não é peça da soma.
  const pecas = (view.elementoIds ?? []).flatMap((id) => { const e = p.elements[id]; return e && barrasDoElemento(p, id).length > 0 ? [e] : []; });
  if (pecas.length === 0) return titulo;
  const grupos = new Set(pecas.map((e) => (e.kind === 'column' ? 'grupoPilares' : e.kind === 'beam' ? 'grupoVigas' : e.kind === 'slab' || e.kind === 'floor' ? 'grupoLajes' : e.kind === 'stair' ? 'grupoEscadas' : e.kind === 'ramp' ? 'grupoRampas' : 'grupoFundacao')));
  const niveis = new Set(pecas.map((e) => ('levelId' in e ? e.levelId : undefined)));
  const grupo = grupos.size === 1 ? tx(lang, [...grupos][0]!) : '';
  const nivel = niveis.size === 1 ? (p.levels.find((l) => l.id === [...niveis][0])?.name ?? '') : '';
  const onde = [grupo, nivel].filter(Boolean).join(', ');
  return `${titulo}${onde ? ` - ${onde}` : ''} (${pecas.length === 1 ? tx(lang, 'umaPeca') : tx(lang, 'somaDePecas').replace('{n}', String(pecas.length))})`;
}

/** Largura das colunas proporcional ao conteúdo (cabeçalho e células), sem espalhar valores na folha. */
function pesosProporcionais(content: PaperTableContent): PaperTableContent {
  const pesos = content.columns.map((c, i) => {
    let maior = c.label.length;
    for (const row of content.rows) maior = Math.max(maior, (row.cells[i] ?? '').length);
    return Math.max(4, maior);
  });
  const soma = pesos.reduce((s, w) => s + w, 0) || 1;
  return {
    ...content,
    columns: content.columns.map((c, i) => ({ ...c, weight: pesos[i]! / soma })),
  };
}

/** Conteúdo (linhas, colunas e título) do quadro completo, antes de qualquer quebra em blocos. */
export function scheduleTableContent(p: Project, view: ScheduleView, lang: Lang = 'pt'): PaperTableContent {
  return conteudoDaTabela(p, view, lang);
}

function faixaDoBloco(bloco: SheetTableBlock, total: number): { inicio: number; fim: number } {
  const inicio = Math.min(total, Math.max(0, Math.trunc(Number.isFinite(bloco.linhaInicio) ? bloco.linhaInicio : 0)));
  const fim = Math.min(total, Math.max(inicio, Math.trunc(Number.isFinite(bloco.linhaFim) ? bloco.linhaFim : inicio)));
  return { inicio, fim };
}

/** Faixas dos blocos nas linhas do conteúdo (índices limitados ao total de linhas). */
function faixasDosBlocos(blocos: readonly SheetTableBlock[], total: number): { inicio: number; fim: number }[] {
  return blocos.map((b) => faixaDoBloco(b, total));
}

const ehLinhaDeGrupo = (r: PaperTableRow | undefined): boolean =>
  !!r && r.strong === true && (r.cells[0] ?? '') !== '' && r.cells.slice(1).every((c) => c === '');

/** Linha repetida no topo do bloco que começa no meio do grupo de uma peça: "MARCA (continuação)". */
function continuacaoDoBloco(rows: readonly PaperTableRow[], inicio: number, lang: Lang): PaperTableRow | null {
  if (inicio <= 0 || inicio >= rows.length || ehLinhaDeGrupo(rows[inicio])) return null;
  for (let i = inicio - 1; i >= 0; i--) {
    if (ehLinhaDeGrupo(rows[i])) {
      return { strong: true, cells: [`${rows[i]!.cells[0] ?? ''} (${t(lang, 'rn_rebar_continuation')})`, '', '', '', ''] };
    }
  }
  return null;
}

/** Tamanho (mm de papel) do quadro, contando as linhas: o mesmo usado na inserção e no desenho. */
export function scheduleTableSizeMm(p: Project, view: ScheduleView, lang: Lang = 'pt'): { w: number; h: number } {
  const content = conteudoDaTabela(p, view, lang);
  if (Array.isArray(view.blocos) && view.blocos.length > 0) {
    const faixas = faixasDosBlocos(view.blocos, content.rows.length);
    const alturas = faixas.map(({ inicio, fim }, i) => {
      const extra = fim > inicio && continuacaoDoBloco(content.rows, inicio, lang) ? 1 : 0;
      const notas = i === faixas.length - 1 ? (content.notes?.length ?? 0) : 0;
      return paperTableHeightMm(fim - inicio + extra, notas);
    });
    const w = view.blocos.length * content.widthMm + Math.max(0, view.blocos.length - 1) * TABELA_BLOCO_ESPACO_MM;
    return { w, h: Math.max(0, ...alturas) };
  }
  return { w: content.widthMm, h: paperTableHeightMm(content.rows.length, content.notes?.length ?? 0) };
}

/** Desenho do quadro na caixa da vista, em mm de papel. */
export function scheduleTablePartsOf(p: Project, vp: SheetViewport, view: ScheduleView, lang: Lang = 'pt'): ViewportParts {
  const content = conteudoDaTabela(p, view, lang);
  if (!Array.isArray(view.blocos) || view.blocos.length === 0) return paperTablePartsOf(vp, content, lang);
  const out = emptyParts();
  const faixas = faixasDosBlocos(view.blocos, content.rows.length);
  for (const [i, { inicio, fim }] of faixas.entries()) {
    const rows = content.rows.slice(inicio, fim);
    const cont = rows.length > 0 ? continuacaoDoBloco(content.rows, inicio, lang) : null;
    const rowsDoBloco = cont ? [cont, ...rows] : rows;
    const ultimo = i === faixas.length - 1;
    const blocoContent: PaperTableContent = { ...content, rows: rowsDoBloco, ...(ultimo ? {} : { notes: undefined }) };
    const h = paperTableHeightMm(rowsDoBloco.length, ultimo ? (content.notes?.length ?? 0) : 0);
    const x = vp.at.x + i * (content.widthMm + TABELA_BLOCO_ESPACO_MM);
    const y = vp.at.y + Math.max(0, vp.size.h - h);
    const partes = paperTablePartsOf({ at: { x, y }, size: { w: content.widthMm, h } }, blocoContent, lang);
    out.fills.push(...partes.fills);
    out.paths.push(...partes.paths);
    out.texts.push(...partes.texts);
    if (partes.images) out.images = [...(out.images ?? []), ...partes.images];
  }
  return out;
}

