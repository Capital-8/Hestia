/* eslint-disable max-lines -- legenda e tabelas MEP no mesmo módulo; cresceu com as linhas de eletroduto da legenda. */
import { COR_ELETRODUTO } from '../plan/planEletrodutoUnifilar.ts';
import {
  configDaFiacao,
  dimensionarProjeto,
  linhasQuantitativoPreventivoCompleto,
  listarOpcoesQuadroDeCargas,
  montarDiagramaUnifilar,
  montarQuadroDeCargas,
  quantitativosEletricosDoProjeto,
  quantitativosHidraulicosDoProjeto,
  type QuantitativosEletricos,
  type QuantitativosHidraulicos,
} from '@hestia/engine';
import {
  CAMPOS_ESPECIFICACAO,
  correnteGeralDoQuadro,
  FONTE_CHAMADA_MM,
  RAIO_CHAMADA_MM,
  FAMILIA_PISO_ANTIDERRAPANTE,
  conjuntoSimbolosAtivo,
  especificacaoDoEquipamento,
  legendaDaVista,
  dnPredominanteDoEletroduto,
  itensLegendaPreventivo,
  nomeDoTipoPreventivo,
  notasGeraisPreventivo,
  rotuloCampoEspecificacao,
  rotuloColunaNotasPreventivo,
  rotuloLegendaPlaca,
  tituloNotasGeraisPreventivo,
  tituloQuadroEspecificacao,
  unidadesPisoAntiderrapante,
  unitsOf,
  type PapelCondutor,
  type Project,
  type SheetViewport,
  type SheetViewSource,
  formatQuantity,
} from '@hestia/model';
import { simboloAtivoParaLegenda } from '@hestia/engine';
import { desenharSimboloNaCaixa } from './simboloNaLegenda.ts';
import { tracosDoFio } from '../plan/planFiacaoGrupos.ts';
import { desenharTabelaDeFiacao, tamanhoDaTabelaDeFiacao } from './tabelaFiacao.ts';
import { larguraTexto } from './preventivo/desenho.ts';
import { fmtNumLang as fmtNum, nomeSimboloEletrico, t, type Lang } from '../i18n.ts';
import { usoLegivel } from './usoDoQuadro.ts';
import { emptyParts, type SheetPoint, type SheetText, type ViewportParts } from './types.ts';

/*
 * Legendas e tabelas MEP na prancha (G4 da vistoria de 11/12): legenda elétrica automática das famílias usadas na vista,
 * quadro de cargas e quantitativos elétricos/hidráulicos desenhados em mm de papel, como o quadro geral de áreas. O título
 * e os cabeçalhos vêm do i18n do render (sete idiomas); os valores são os mesmos do projeto, sem cálculo novo.
 */

const INK = '#16181c';
const GREY = '#8a929c';
const TITLE_MM = 4.2;
const HEAD_MM = 2.5;
const BODY_MM = 2.5;
const NOTE_MM = 2.1;
const LINE_MM = 0.15;
const BORDER_MM = 0.25;
const PAD_MM = 4;
const TITLE_H_MM = 12;
/** Folga entre a moldura e o título ou a primeira coluna: o texto não encosta no traço. */
const FOLGA_MOLDURA_MM = 2;
const HEAD_H_MM = 7.5;
const ROW_H_MM = 6.4;
const NOTE_H_MM = 10;
/** Largura (mm de papel) de cada coluna da legenda e altura máxima antes de refluir para a coluna seguinte. */
const LEGEND_COL_W_MM = 130;
const LEGEND_MAX_COL_H_MM = 250;
/** Recuo do topo da caixa até a primeira linha da legenda e folga mínima antes da borda inferior (mm). */
const LEGEND_FIRST_ROW_GAP_MM = 4.5;
const LEGEND_BOTTOM_GAP_MM = 5;

export type TabelaMep = 'eletrico' | 'hidraulico' | 'placas' | 'incendio';

/** Tamanho da caixa (mm de papel) de cada tipo de legenda/tabela, já contando as linhas. */
export interface TamanhoTabelaMep {
  w: number;
  h: number;
}

const tituloDe = (view: SheetViewSource, lang: Lang): string => {
  if (view.kind === 'mepLegend') return t(lang, view.part === 'fire' ? 'rn_sheet_legend_fire' : view.part === 'hydraulic' ? 'rn_sheet_legend_hydraulic' : 'rn_sheet_legend_electrical');
  if (view.kind === 'loadSchedule') return t(lang, 'rn_sheet_load_schedule');
  if (view.kind === 'mepTable') return t(lang, view.table === 'eletrico' ? 'rn_sheet_mep_table_electrical' : view.table === 'hidraulico' ? 'rn_sheet_mep_table_hydraulic' : view.table === 'incendio' ? 'rn_sheet_fire_table' : 'rn_sheet_plate_table');
  if (view.kind === 'preventivoTable') return tituloQuadroEspecificacao(view.equipamento, lang);
  if (view.kind === 'preventivoNotes') return tituloNotasGeraisPreventivo(lang);
  return '';
};

/** Uma célula já formatada (texto + alinhamento à direita quando número). */
interface Celula {
  texto: string;
  direita?: boolean;
}

interface LinhaTabela {
  celulas: Celula[];
  /** Linha de total/negrito: só recebe uma linha acima, como no quadro de áreas. */
  forte?: boolean;
}

interface ConteudoTabela {
  titulo: string;
  colunas: string[];
  larguras: number[];
  linhas: LinhaTabela[];
  larguraMm: number;
}

const decimal = (p: Project): ',' | '.' => unitsOf(p).decimalSymbol;
const numero = (p: Project, n: number, casas: number): string => fmtNum(n, casas, decimal(p));
const ou = (texto: string | null | undefined, vazio = '-'): string => (texto && texto.length > 0 ? texto : vazio);

/** Linhas do quadro de cargas, com a sugestão do dimensionamento básico (a conferir). */
function conteudoQuadroDeCargas(p: Project, view: Extract<SheetViewSource, { kind: 'loadSchedule' }>, lang: Lang): ConteudoTabela {
  const opcoes = listarOpcoesQuadroDeCargas(p);
  const quadroId = view.quadroId === undefined ? (opcoes[0]?.quadroId ?? null) : view.quadroId;
  const quadro = montarQuadroDeCargas(p, quadroId);
  const dim = dimensionarProjeto(p);
  const linhas: LinhaTabela[] = quadro.linhas.map((l) => {
    const d = dim[l.circuitoId]?.final;
    return {
      celulas: [
        { texto: l.nome },
        { texto: ou(l.notas.trim() ? `${l.tipo}: ${l.notas.trim()}` : l.tipo) },
        { texto: String(l.tensao), direita: true },
        { texto: String(l.pontos.tomadas + l.pontos.interruptores + l.pontos.luminarias + l.pontos.outros), direita: true },
        { texto: `${numero(p, l.potenciaVA, 0)} VA`, direita: true },
        { texto: l.comprimentoM === null ? '—' : `${numero(p, l.comprimentoM, 2)} m`, direita: true },
        { texto: d?.secaoSugeridaMm2 === null || d?.secaoSugeridaMm2 === undefined ? '-' : `${numero(p, d.secaoSugeridaMm2, 1)} mm²`, direita: true }, // units-ok: seção sugerida do condutor em mm² (grandeza técnica fixa)
        { texto: d?.disjuntorSugeridoA === null || d?.disjuntorSugeridoA === undefined ? '-' : `${numero(p, d.disjuntorSugeridoA, 0)} A`, direita: true },
        { texto: d?.quedaPct === null || d?.quedaPct === undefined ? '-' : `${numero(p, d.quedaPct, 2)}%`, direita: true },
      ],
    };
  });
  const diagrama = montarDiagramaUnifilar(p, quadroId);
  const geral = diagrama.alimentacao.disjuntorGeralA;
  const correnteA = correnteGeralDoQuadro(quadro.linhas.map((l) => ({ tensao: l.tensao, potenciaVA: l.potenciaVA })));
  const moduloQuadro = quadroId === null ? undefined : p.elements[quadroId];
  const fases = moduloQuadro?.kind === 'component' ? (moduloQuadro.modulos ?? []).filter((m) => m.fase !== undefined) : [];
  const contagemFase = { R: 0, S: 0, T: 0 } as Record<string, number>;
  for (const m of fases) if (m.fase !== undefined) contagemFase[m.fase] = (contagemFase[m.fase] ?? 0) + 1;
  const fasesTexto = fases.length > 0 ? `R ${contagemFase.R} · S ${contagemFase.S} · T ${contagemFase.T}` : (diagrama.alimentacao.tensoesV.join(' / ') || '—');
  linhas.push({
    forte: true,
    celulas: [
      { texto: `${quadro.circuitos} circuito(s)` },
      { texto: '' },
      { texto: '' },
      { texto: '' },
      { texto: `${numero(p, quadro.totalVA, 0)} VA`, direita: true },
      { texto: '' },
      { texto: '' },
      { texto: '' },
      { texto: '' },
    ],
  });
  const linhaResumo = (rotulo: string, valor: string): void => {
    linhas.push({ celulas: [{ texto: rotulo }, { texto: valor }, { texto: '' }, { texto: '' }, { texto: '' }, { texto: '' }, { texto: '' }, { texto: '' }, { texto: '' }] });
  };
  linhaResumo('Geral', geral === null ? '—' : `${numero(p, geral, 0)} A`);
  const { caboInsuficienteA } = diagrama.alimentacao;
  if (caboInsuficienteA !== undefined) linhaResumo(t(lang, 'rn_quadro_cabo_insuficiente'), `${numero(p, caboInsuficienteA, 0)} A`);
  linhaResumo('Demanda', `${numero(p, quadro.totalVA, 0)} VA`);
  linhaResumo('Fases', fases.length > 0 ? `R ${contagemFase.R} · S ${contagemFase.S} · T ${contagemFase.T}` : fasesTexto);
  linhaResumo('Corrente', correnteA === null ? '—' : `${numero(p, correnteA, 1)} A`);
  return {
    titulo: `${tituloDe(view, lang)} — ${quadro.nome}${usoLegivel(quadro.uso, lang)}`,
    colunas: [
      t(lang, 'rn_col_circuit'),
      t(lang, 'rn_col_description'),
      t(lang, 'rn_col_voltage'),
      t(lang, 'rn_col_points'),
      t(lang, 'rn_col_power'),
      t(lang, 'rn_col_length'),
      t(lang, 'rn_col_conductor'),
      t(lang, 'rn_col_breaker'),
      t(lang, 'rn_col_drop'),
    ],
    larguras: [22, 54, 16, 12, 26, 24, 26, 26, 24],
    linhas,
    larguraMm: 230,
  };
}

/** Linhas do quantitativo elétrico, achatadas como na janela: projeto e circuitos, sem repetir o item. */
function linhasQuantitativoEletrico(q: QuantitativosEletricos, p: Project, lang: Lang): LinhaTabela[] {
  const linhas: LinhaTabela[] = [];
  const add = (escopo: string, grupo: string, item: string, quantidade: number, medida: number | null, unidade: 'm' | 'VA' | null): void => {
    linhas.push({
      celulas: [
        { texto: escopo },
        { texto: grupo },
        { texto: item },
        { texto: String(quantidade), direita: true },
        { texto: medida === null ? '' : numero(p, medida, unidade === 'm' ? 2 : 0), direita: true },
        { texto: unidade ?? '' },
      ],
    });
  };
  const dn = (b: number | null): string => (b === null ? t(lang, 'rn_sheet_no_scale') : `DN ${Math.round(b)}`);
  for (const l of q.eletrodutos) add('Projeto', 'Eletroduto', dn(l.bitola), l.trechos, l.comprimentoM, 'm');
  for (const l of q.curvas) add('Projeto', 'Curva', dn(l.bitola), l.quantidade, null, null);
  for (const l of q.luvas) add('Projeto', 'Luva', dn(l.bitola), l.quantidade, null, null);
  for (const l of q.caixas) add('Projeto', 'Caixa', l.nome, l.quantidade, null, null);
  for (const l of q.quadros) add('Projeto', 'Quadro', l.nome, 1, null, null);
  add('Projeto', 'Ponto', 'Tomada', q.pontos.tomadas, null, null);
  add('Projeto', 'Ponto', 'Interruptor', q.pontos.interruptores, null, null);
  add('Projeto', 'Ponto', 'Luminária', q.pontos.luminarias, null, null);
  for (const c of q.circuitos) {
    const pontos = c.pontos.tomadas + c.pontos.interruptores + c.pontos.luminarias + c.pontos.outros;
    add(c.nome, 'Potência', `${c.rotuloTipo}, ${pontos} ponto(s)`, pontos, c.totalVA, 'VA');
  }
  for (const c of q.cabos ?? []) {
    // units-ok: seção do condutor em mm² e comprimento em metros (grandezas do projeto)
    add('Projeto', 'Cabo', `${numero(p, c.secaoMm2, c.secaoMm2 % 1 === 0 ? 0 : 1)} mm² ${c.corNome}`, c.condutores, c.comprimentoComSobraM, 'm');
  }
  const materialHumano = (m: { tipo: string; corrente: number; capacidadeInterrupcaoKa?: number }): { grupo: string; item: string } => {
    const a = numero(p, m.corrente, 0);
    const tipo = m.tipo;
    if (tipo === 'DPS') {
      const kA = m.capacidadeInterrupcaoKa ?? m.corrente;
      const sigla = t(lang, 'rn_unif_dps');
      return { grupo: sigla, item: `${sigla} ${numero(p, kA, kA % 1 === 0 ? 0 : 1)} kA` };
    }
    if (tipo === 'DR2P') return { grupo: t(lang, 'rn_mat_group_diferencial'), item: t(lang, 'rn_mat_dr_bipolar', { a }) };
    if (tipo === 'DR4P') return { grupo: t(lang, 'rn_mat_group_diferencial'), item: t(lang, 'rn_mat_dr_tetrapolar', { a }) };
    if (tipo === 'CEGO') return { grupo: t(lang, 'rn_mat_group_acessorio'), item: t(lang, 'rn_mat_tampa_cega') };
    if (tipo === 'TAMPA') return { grupo: t(lang, 'rn_mat_group_acessorio'), item: t(lang, 'rn_mat_tampa') };
    if (tipo === 'ESPACADOR') return { grupo: t(lang, 'rn_mat_group_acessorio'), item: t(lang, 'rn_mat_espacador') };
    const item = tipo === 'CAIXA_MOLDADA' ? t(lang, 'rn_mat_caixa_moldada', { a })
      : tipo === 'GERAL' ? t(lang, 'rn_mat_geral', { a })
        : tipo === '1P' ? t(lang, 'rn_mat_disjuntor_unipolar', { a })
          : tipo === '2P' ? t(lang, 'rn_mat_disjuntor_bipolar', { a })
            : tipo === '3P' ? t(lang, 'rn_mat_disjuntor_tripolar', { a })
              : tipo === '4P' ? t(lang, 'rn_mat_disjuntor_tetrapolar', { a })
                : tipo === '1P_N' ? t(lang, 'rn_mat_disjuntor_unipolar_neutro', { a })
                  : tipo === 'SECCIONADOR' ? t(lang, 'rn_mat_seccionador', { a })
                    : tipo === 'CONTATOR' ? t(lang, 'rn_mat_contator', { a })
                      : tipo === 'RELE_IMPULSO' ? t(lang, 'rn_mat_rele_impulso', { a })
                        : tipo === 'TOMADA_DIN' ? t(lang, 'rn_mat_tomada_din', { a })
                          : t(lang, 'rn_mat_dispositivo', { a });
    return { grupo: t(lang, 'rn_mat_group_disjuntor'), item };
  };
  for (const qm of q.materiaisQuadros ?? []) {
    for (const m of qm.itens) {
      const { grupo, item } = materialHumano(m);
      add(qm.quadroNome, grupo, item, m.quantidade, null, null);
    }
  }
  return linhas.filter((l) => l.celulas[3]?.texto !== '0');
}

const GRUPO_HIDRO: Readonly<Record<string, ChaveTextoRender>> = {
  tubo: 'rn_hidro_grupo_tubo', barra: 'rn_hidro_grupo_barra', total: 'rn_hidro_grupo_total',
  curva90: 'rn_hidro_grupo_curva90', curva45: 'rn_hidro_grupo_curva45', te: 'rn_hidro_grupo_te',
  juncao45: 'rn_hidro_grupo_juncao45', luva: 'rn_hidro_grupo_luva', reducao: 'rn_hidro_grupo_reducao', tampao: 'rn_hidro_grupo_tampao',
};

function rotuloGrupoHidro(grupo: string, lang: Lang): string {
  const chave = GRUPO_HIDRO[grupo];
  return chave === undefined ? grupo : t(lang, chave);
}

function linhasQuantitativoHidraulico(q: QuantitativosHidraulicos, p: Project, lang: Lang): LinhaTabela[] {
  const linhas: LinhaTabela[] = [];
  const dn = (b: number | null): string => (b === null ? '—' : `DN ${Math.round(b)}`);
  const par = (l: { bitola: number | null; bitola2: number | null }): string => {
    if (l.bitola === null && l.bitola2 === null) return '—';
    if (l.bitola2 !== null) return l.bitola === null ? `DN — x ${Math.round(l.bitola2)}` : `DN ${Math.round(l.bitola)} x ${Math.round(l.bitola2)}`;
    return dn(l.bitola);
  };
  for (const l of q.tubos) linhas.push({ celulas: [{ texto: rotuloGrupoHidro('tubo', lang) }, { texto: `${l.nome}, ${dn(l.bitola)}` }, { texto: String(l.trechos), direita: true }, { texto: numero(p, l.comprimentoM, 2), direita: true }, { texto: '' }] });
  for (const l of q.conexoes) linhas.push({ celulas: [{ texto: rotuloGrupoHidro(l.categoria, lang) }, { texto: `${l.nome}, ${par(l)}` }, { texto: String(l.quantidade), direita: true }, { texto: '' }, { texto: '' }] });
  if (q.totalBarras > 0) linhas.push({ forte: true, celulas: [{ texto: rotuloGrupoHidro('total', lang) }, { texto: t(lang, 'rn_hidro_barras_sobra') }, { texto: String(q.totalBarras), direita: true }, { texto: numero(p, q.totalTubosM, 2), direita: true }, { texto: numero(p, q.totalSobraM, 2), direita: true }] });
  return linhas;
}

function conteudoMepTable(p: Project, view: Extract<SheetViewSource, { kind: 'mepTable' }>, lang: Lang): ConteudoTabela {
  if (view.table === 'eletrico') {
    return {
      titulo: tituloDe(view, lang),
      colunas: [t(lang, 'rn_col_circuit'), t(lang, 'rn_col_group'), t(lang, 'rn_col_item'), t(lang, 'rn_col_quantity'), t(lang, 'rn_col_measure'), t(lang, 'rn_col_unit')],
      larguras: [28, 34, 68, 20, 22, 14],
      linhas: linhasQuantitativoEletrico(quantitativosEletricosDoProjeto(p), p, lang),
      larguraMm: 210,
    };
  }
  if (view.table === 'placas') {
    return {
      titulo: tituloDe(view, lang),
      colunas: [t(lang, 'rn_col_no'), t(lang, 'rn_col_description'), t(lang, 'rn_col_quantity')],
      larguras: [16, 150, 24],
      linhas: itensLegendaPreventivo(p, { lang })
        .filter((i) => i.placa !== undefined)
        .map((i) => ({
          celulas: [{ texto: String(i.numero) }, { texto: i.rotulo }, { texto: String(i.quantidade), direita: true }],
        })),
      larguraMm: 200,
    };
  }
  if (view.table === 'incendio') {
    return {
      titulo: tituloDe(view, lang),
      colunas: [t(lang, 'rn_col_no'), t(lang, 'rn_col_description'), t(lang, 'rn_col_type'), t(lang, 'rn_col_quantity')],
      larguras: [14, 116, 34, 24],
      linhas: linhasQuantitativoPreventivoCompleto(p, lang).map((l) => ({
        celulas: [
          { texto: l.numero === undefined ? '' : String(l.numero) },
          { texto: l.rotulo },
          { texto: l.unidade === 'm' || l.tipoId === 'combinacao' || /^dn\d+$/i.test(l.tipoId) ? '' : nomeDoTipoPreventivo(p, l.familiaId, l.tipoId, lang) },
          {
            texto: l.unidade === 'm'
              ? formatQuantity(unitsOf(p, lang), 'length', l.quantidade, { decimals: 1 })
              : l.unidade === 'm2'
                ? `${formatQuantity(unitsOf(p, lang), 'area', l.quantidade, { decimals: 2 })} · ${unidadesPisoAntiderrapante(l.unidades ?? 0, lang)}`
                : String(l.quantidade),
            direita: true,
          },
        ],
      })),
      larguraMm: 200,
    };
  }
  return {
    titulo: tituloDe(view, lang),
    colunas: [t(lang, 'rn_col_group'), t(lang, 'rn_col_item'), t(lang, 'rn_col_quantity'), t(lang, 'rn_col_length'), t(lang, 'rn_col_remainder')],
    larguras: [34, 84, 22, 28, 24],
    linhas: linhasQuantitativoHidraulico(quantitativosHidraulicosDoProjeto(p), p, lang),
    larguraMm: 200,
  };
}

/** Linhas numeradas da legenda de incêndio (itens e placas) da vista, na ordem única 1..N. */
function itensLegendaIncendioDaVista(p: Project, levelId: string | undefined, lang: Lang) {
  return itensLegendaPreventivo(p, { ...(levelId === undefined ? {} : { levelId }), lang });
}

/** A legenda do pavimento só tem placas de sinalização (sem símbolo elétrico nem de incêndio): o título e o rótulo são os da sinalização. */
export function legendaSoDePlacas(p: Project, levelId?: string, planId?: string): boolean {
  if (legendaDaVista(p, levelId, planId).length > 0) return false;
  const itens = itensLegendaIncendioDaVista(p, levelId, 'pt');
  return itens.length > 0 && itens.every((i) => i.placa !== undefined);
}

type ItemLegendaEletricaRender = ReturnType<typeof legendaDaVista>[number];
type ItemLegendaIncendioRender = ReturnType<typeof itensLegendaIncendioDaVista>[number];
type LinhaLegenda =
  | { tipo: 'numero' }
  | { tipo: 'eletrico'; item: ItemLegendaEletricaRender }
  | { tipo: 'nota'; texto: string }
  | { tipo: 'titulo-incendio' }
  | { tipo: 'incendio'; item: ItemLegendaIncendioRender }
  | { tipo: 'titulo-placas' }
  | { tipo: 'placa'; item: ItemLegendaIncendioRender };
type ChaveTextoRender = Parameters<typeof t>[1];

interface ConteudoLegenda {
  tituloChave: ChaveTextoRender;
  itens: ItemLegendaEletricaRender[];
  incendio: ItemLegendaIncendioRender[];
  placas: ItemLegendaIncendioRender[];
  linhas: LinhaLegenda[];
}

/** Título traduzido de uma vista de legenda MEP (inteira ou de uma das partes da divisão). */
export function tituloLegendaMep(p: Project, view: Extract<SheetViewSource, { kind: 'mepLegend' }>, lang: Lang = 'pt'): string {
  return t(lang, chaveTituloLegenda(p, view, lang));
}

function chaveTituloLegenda(p: Project, view: Extract<SheetViewSource, { kind: 'mepLegend' }>, lang: Lang): ChaveTextoRender {
  if (view.part === 'electrical') return 'rn_sheet_legend_electrical';
  if (view.part === 'hydraulic') return 'rn_sheet_legend_hydraulic';
  if (view.part === 'fire') {
    const todos = itensLegendaIncendioDaVista(p, view.levelId, lang);
    const temIncendio = todos.some((i) => i.placa === undefined);
    const temPlacas = todos.some((i) => i.placa !== undefined);
    if (temIncendio && temPlacas) return 'rn_sheet_legend_fire_signage';
    if (temPlacas) return 'rn_sheet_legend_plates';
    return 'rn_sheet_legend_fire';
  }
  if (legendaSoDePlacas(p, view.levelId, view.planId)) return 'rn_sheet_legend_plates';
  const itens = legendaDaVista(p, view.levelId, view.planId);
  // Legendas só com sistemas hidrossanitários (linha na cor do sistema) não são "elétricas".
  const soCores = itens.length > 0 && itens.every((i) => i.cor !== undefined || i.familiaId.startsWith('sistema:'));
  const temEletrico = itens.some((i) => !i.familiaId.startsWith('sistema:') && !i.familiaId.startsWith('fam_inc_'));
  const temHidro = itens.some((i) => i.familiaId.startsWith('sistema:'));
  return soCores || (!temEletrico && temHidro) ? 'rn_sheet_legend_hydraulic' : 'rn_sheet_legend_electrical';
}

function conteudoLegenda(p: Project, view: Extract<SheetViewSource, { kind: 'mepLegend' }>, lang: Lang): ConteudoLegenda {
  const todosEletricos = legendaDaVista(p, view.levelId, view.planId);
  const incendioTodos = itensLegendaIncendioDaVista(p, view.levelId, lang);
  const mostrarIncendio = view.part !== 'electrical' && view.part !== 'hydraulic';
  const soEletrica = view.part === 'fire'
    ? []
    : view.part === 'electrical'
      ? todosEletricos.filter((i) => !i.familiaId.startsWith('sistema:') && !i.familiaId.startsWith('fam_inc_'))
      : view.part === 'hydraulic'
        ? todosEletricos.filter((i) => i.familiaId.startsWith('sistema:'))
        : todosEletricos;
  // A planta desenha todo eletroduto com o mesmo traço (o diâmetro vai escrito no trecho): uma linha só, sem uma por DN.
  const temLinha = soEletrica.some((i) => i.familiaId === 'eletroduto_teto_parede' || i.familiaId === 'eletroduto_piso');
  const itens = soEletrica.filter((i) => !temLinha || i.dnMm === undefined);
  const incendio = mostrarIncendio ? incendioTodos.filter((i) => i.placa === undefined) : [];
  const placas = mostrarIncendio ? incendioTodos.filter((i) => i.placa !== undefined) : [];
  const linhas: LinhaLegenda[] = [];
  for (const item of itens) linhas.push({ tipo: 'eletrico', item });
  const dn = soEletrica.some((i) => i.familiaId.startsWith('eletroduto_dn:')) ? dnPredominanteDoEletroduto(p) : null;
  if (dn !== null) linhas.push({ tipo: 'nota', texto: t(lang, 'rn_legend_conduit_default', { dn }) });
  if (itens.some((i) => i.chave === 'condutor_fase')) linhas.push({ tipo: 'numero' });
  if (incendio.length > 0) {
    linhas.push({ tipo: 'titulo-incendio' });
    for (const item of incendio) linhas.push({ tipo: 'incendio', item });
  }
  if (placas.length > 0) {
    // Só placas: o título da legenda já é o da sinalização, sem repetir o subtítulo.
    if (itens.length > 0 || incendio.length > 0) linhas.push({ tipo: 'titulo-placas' });
    for (const item of placas) linhas.push({ tipo: 'placa', item });
  }
  return { tituloChave: chaveTituloLegenda(p, view, lang), itens, incendio, placas, linhas };
}

const passoLinhaLegenda = (linha: LinhaLegenda): number => (linha.tipo === 'titulo-incendio' || linha.tipo === 'titulo-placas' ? HEAD_H_MM + 1 : 6);
const linhaEhTitulo = (linha: LinhaLegenda): boolean => linha.tipo === 'titulo-incendio' || linha.tipo === 'titulo-placas';

/**
 * Reflow da legenda em colunas de mesma largura, por altura máxima (mm de papel). Cada coluna repete o mesmo
 * tamanho de letra e de símbolo; os títulos de seção nunca ficam sozinhos no pé da coluna. `maxCols` limita as
 * colunas ao que a caixa da vista comporta (arquivo antigo com a caixa estreita continua recortando como antes).
 */
function layoutLegenda(
  p: Project,
  view: Extract<SheetViewSource, { kind: 'mepLegend' }>,
  lang: Lang,
  maxHeightMm: number,
  maxCols = Number.POSITIVE_INFINITY,
): { conteudo: ConteudoLegenda; colunas: LinhaLegenda[][] } {
  const conteudo = conteudoLegenda(p, view, lang);
  const topo = maxHeightMm - PAD_MM;
  const base = PAD_MM;
  const yInicio = topo - TITLE_H_MM - LEGEND_FIRST_ROW_GAP_MM;
  const minY = base + LEGEND_BOTTOM_GAP_MM;
  const colunas: LinhaLegenda[][] = [[]];
  let y = yInicio;
  for (let i = 0; i < conteudo.linhas.length; i++) {
    const linha = conteudo.linhas[i]!;
    const passo = passoLinhaLegenda(linha);
    const seguinte = conteudo.linhas[i + 1];
    // Título de seção precisa caber junto com a primeira linha que ele encabeça.
    const cabe = y >= minY && (!linhaEhTitulo(linha) || !seguinte || y - passo >= minY);
    if (!cabe && colunas[colunas.length - 1]!.length > 0) {
      if (colunas.length >= maxCols) break;
      colunas.push([]);
      y = yInicio;
    }
    colunas[colunas.length - 1]!.push(linha);
    y -= passo;
  }
  return { conteudo, colunas };
}

/** Altura natural da legenda em uma coluna (fórmula histórica), usada quando tudo cabe em uma só coluna. */
function alturaNaturalLegenda(conteudo: ConteudoLegenda): number {
  const notas = conteudo.linhas.filter((l) => l.tipo === 'nota').length;
  const linhas = notas + conteudo.itens.length + conteudo.incendio.length + conteudo.placas.length + (conteudo.incendio.length + conteudo.placas.length > 0 ? 2 : 0);
  return TITLE_H_MM + HEAD_H_MM + Math.max(1, linhas) * 6 + PAD_MM * 2 + 2;
}

function conteudoPreventivoTable(p: Project, view: Extract<SheetViewSource, { kind: 'preventivoTable' }>, lang: Lang): ConteudoTabela {
  const valores = especificacaoDoEquipamento(p, view.equipamento, lang);
  return {
    titulo: tituloDe(view, lang),
    colunas: CAMPOS_ESPECIFICACAO.map((campo) => rotuloCampoEspecificacao(campo, lang)),
    larguras: [62, 34, 46, 54],
    linhas: [{ celulas: CAMPOS_ESPECIFICACAO.map((campo) => ({ texto: valores[campo] })) }],
    larguraMm: 200,
  };
}

function conteudoPreventivoNotes(p: Project, view: Extract<SheetViewSource, { kind: 'preventivoNotes' }>, lang: Lang): ConteudoTabela {
  const linhas = notasGeraisPreventivo(p, lang);
  return {
    titulo: tituloDe(view, lang),
    colunas: [t(lang, 'rn_col_no'), rotuloColunaNotasPreventivo(lang)],
    larguras: [16, 180],
    linhas: linhas.length === 0
      ? [{ celulas: [{ texto: '—' }, { texto: t(lang, 'rn_sheet_empty') }] }]
      : linhas.map((texto, i) => ({ celulas: [{ texto: String(i + 1) }, { texto }] })),
    larguraMm: 200,
  };
}

function conteudoTabela(p: Project, view: SheetViewSource, lang: Lang): ConteudoTabela | null {
  if (view.kind === 'loadSchedule') return conteudoQuadroDeCargas(p, view, lang);
  if (view.kind === 'mepTable') return conteudoMepTable(p, view, lang);
  if (view.kind === 'preventivoTable') return conteudoPreventivoTable(p, view, lang);
  if (view.kind === 'preventivoNotes') return conteudoPreventivoNotes(p, view, lang);
  return null;
}

/** Tamanho (mm de papel) da legenda/tabela, contando as linhas — o mesmo usado na inserção e no desenho. */
export function mepSheetSizeMm(p: Project, view: SheetViewSource, lang: Lang = 'pt'): TamanhoTabelaMep | null {
  if (view.kind === 'mepLegend') {
    const { conteudo, colunas } = layoutLegenda(p, view, lang, LEGEND_MAX_COL_H_MM);
    const cols = Math.max(1, colunas.length);
    const largura = cols * LEGEND_COL_W_MM;
    const natural = alturaNaturalLegenda(conteudo);
    const altura = cols === 1 ? Math.min(LEGEND_MAX_COL_H_MM, natural) : LEGEND_MAX_COL_H_MM;
    return { w: largura, h: altura };
  }
  if (view.kind === 'mepTable' && view.table === 'fiacao') return tamanhoDaTabelaDeFiacao(p, view, lang);
  const conteudo = conteudoTabela(p, view, lang);
  if (!conteudo) return null;
  return {
    w: conteudo.larguraMm,
    h: TITLE_H_MM + HEAD_H_MM + Math.max(1, conteudo.linhas.length) * ROW_H_MM + NOTE_H_MM + PAD_MM * 2 + 4,
  };
}

const texto = (at: SheetPoint, texto: string, sizeMm: number, color = INK, center = false, rotation = 0): SheetText => ({ at, text: texto, sizeMm, rotation, center, color });

function linha(out: ViewportParts, x0: number, x1: number, y: number, color = GREY, widthMm = LINE_MM): void {
  out.paths.push({ pts: [{ x: x0, y }, { x: x1, y }], closed: false, widthMm, color });
}

/**
 * Texto de uma célula sempre dentro da coluna: alinha à esquerda ou à direita pela largura estimada e, se não couber,
 * reduz o corpo antes de cortar com reticências. Devolve o texto já desenhado.
 */
function textoDaCelula(
  out: ViewportParts,
  xEsq: number,
  xDir: number,
  y: number,
  valor: string,
  tamanho: number,
  cor: string,
  direita: boolean,
): void {
  if (valor === '') return;
  const disp = Math.max(0.2, xDir - xEsq - 2);
  let textoFinal = valor;
  let tam = tamanho;
  const w0 = larguraTexto(textoFinal, tam);
  if (w0 > disp) {
    tam = Math.max(1.05, (tam * disp) / w0);
    if (larguraTexto(textoFinal, tam) > disp) {
      while (textoFinal.length > 1 && larguraTexto(`${textoFinal}…`, tam) > disp) textoFinal = textoFinal.slice(0, -1);
      if (textoFinal.length < valor.length) textoFinal = `${textoFinal}…`;
    }
  }
  const largura = larguraTexto(textoFinal, tam);
  const x = direita ? xDir - 2 - largura : xEsq + 1;
  out.texts.push({ at: { x, y }, text: textoFinal, sizeMm: tam, rotation: 0, center: false, color: cor });
}

/** Desenha a tabela na caixa da vista; as colunas usam as larguras pedidas (mm) e a última absorve a sobra. */
function desenharTabela(out: ViewportParts, vp: SheetViewport, conteudo: ConteudoTabela, lang: Lang): void {
  const x0 = vp.at.x + PAD_MM;
  const x1 = vp.at.x + vp.size.w - PAD_MM;
  const yTop = vp.at.y + vp.size.h - PAD_MM;
  const yBottom = vp.at.y + PAD_MM;
  out.texts.push(texto({ x: x0 + 1, y: yTop - 3.2 }, conteudo.titulo, TITLE_MM));
  const headY = yTop - TITLE_H_MM - 2;
  const bodyTop = headY - HEAD_H_MM;
  const bodyBottom = yBottom + NOTE_H_MM;
  const disponivel = Math.max(0, bodyTop - bodyBottom);
  const n = Math.max(1, conteudo.linhas.length);
  const maxLinhasEm = (h: number): number => Math.max(1, Math.floor(disponivel / Math.max(0.1, h)));
  const rowHMin = 3.6;
  let rowH = ROW_H_MM;
  let colunas = 1;
  if (n > maxLinhasEm(ROW_H_MM)) {
    const ajuste = disponivel / n;
    if (ajuste >= rowHMin) {
      rowH = ajuste;
    } else {
      const capacidade = maxLinhasEm(rowHMin);
      colunas = Math.max(2, Math.ceil(n / capacidade));
      rowH = Math.max(1.4, Math.min(ROW_H_MM, disponivel / capacidade));
    }
  }
  const gapCol = 3;
  const larguraCol = (x1 - x0 - gapCol * (colunas - 1)) / colunas;
  const porColuna = Math.ceil(conteudo.linhas.length / colunas);
  for (let ci = 0; ci < colunas; ci++) {
    const bx0 = x0 + ci * (larguraCol + gapCol);
    const bx1 = ci === colunas - 1 ? x1 : bx0 + larguraCol;
    const linhas = conteudo.linhas.slice(ci * porColuna, (ci + 1) * porColuna);
    const total = conteudo.larguras.reduce((s, w) => s + w, 0);
    const escala = (bx1 - bx0) / Math.max(1, total);
    let cx = bx0;
    const xs: number[] = [];
    for (const w of conteudo.larguras) {
      xs.push(cx);
      cx += w * escala;
    }
    conteudo.colunas.forEach((col, i) => textoDaCelula(out, xs[i]!, xs[i + 1] ?? bx1, headY, col, HEAD_MM, GREY, false));
    linha(out, bx0, bx1, headY - 2, INK);
    let y = headY - HEAD_H_MM;
    for (const l of linhas) {
      l.celulas.forEach((c, i) => {
        const x = xs[i] ?? bx0;
        textoDaCelula(out, x, xs[i + 1] ?? bx1, y - 1.6, c.texto, BODY_MM, INK, c.direita === true);
      });
      // Linha acima da linha de total: nunca cruza o texto da própria linha.
      if (l.forte) linha(out, bx0, bx1, y + 1.3, INK);
      y -= rowH;
    }
    out.paths.push({ pts: [{ x: bx0, y: yBottom }, { x: bx1, y: yBottom }, { x: bx1, y: yTop + 2 }, { x: bx0, y: yTop + 2 }], closed: true, widthMm: BORDER_MM, color: INK });
  }
  out.texts.push(texto({ x: x0 + FOLGA_MOLDURA_MM, y: yBottom + 2 }, t(lang, 'rn_sheet_mep_check'), NOTE_MM, GREY));
}

/** Rótulo da linha da legenda no idioma pedido, com o nome traduzido do desenho e a altura das variantes usadas. */
const GRUPO_HIDRO_DIC = {
  tubo: 'rn_hidro_grupo_tubo', barra: 'rn_hidro_grupo_barra', total: 'rn_hidro_grupo_total',
  curva90: 'rn_hidro_grupo_curva90', curva45: 'rn_hidro_grupo_curva45', te: 'rn_hidro_grupo_te',
  juncao45: 'rn_hidro_grupo_juncao45', luva: 'rn_hidro_grupo_luva', reducao: 'rn_hidro_grupo_reducao',
  tampao: 'rn_hidro_grupo_tampao',
} as const;

function rotuloDaLegenda(p: Project, item: { familiaId: string; rotulo: string; chave?: string; variante?: string; alturaMm?: number; alturasMm?: number[]; dnMm?: number; sufixoDnMm?: number }, lang: Lang): string {
  if (item.dnMm !== undefined) return t(lang, 'rn_sheet_conduit_dn', { dn: String(item.dnMm) });
  if (item.chave === 'condutor_fase') return t(lang, 'rn_sheet_cond_phase');
  if (item.chave === 'condutor_neutro') return t(lang, 'rn_sheet_cond_neutral');
  if (item.chave === 'condutor_terra') return t(lang, 'rn_sheet_cond_ground');
  if (item.chave === 'condutor_retorno') return t(lang, 'rn_sheet_cond_return');
  if (item.chave?.startsWith('hidro:')) {
    const grupo = item.chave.slice('hidro:'.length) as keyof typeof GRUPO_HIDRO_DIC;
    const chave = GRUPO_HIDRO_DIC[grupo];
    const base = chave === undefined ? item.rotulo : t(lang, chave);
    return item.sufixoDnMm === undefined ? base : `${base} DN ${item.sufixoDnMm}`;
  }
  const nome = nomeSimboloEletrico(lang, item.chave ?? item.familiaId, item.rotulo);
  const alturas = item.alturasMm ?? (item.alturaMm === undefined ? [] : [item.alturaMm]);
  if (item.variante !== undefined && alturas.length > 0) {
    const texto = alturas.map((mm) => `${numero(p, mm / 1000, 2)} m`).join(' / ');
    return `${nome} (${texto})`;
  }
  return nome;
}

const RECUO_DA_LEGENDA_MM = 2;

/** Legenda elétrica automática: uma linha por família/variante usada, com o símbolo em caixa e o rótulo. */
function desenharLegenda(out: ViewportParts, p: Project, vp: SheetViewport, view: Extract<SheetViewSource, { kind: 'mepLegend' }>, lang: Lang): void {
  // O conteúdo fica afastado da moldura: a caixa do símbolo e o título não encostam nela.
  const borda = vp.at.x + PAD_MM;
  const x0 = borda + RECUO_DA_LEGENDA_MM;
  const x1 = vp.at.x + vp.size.w - PAD_MM;
  const yTop = vp.at.y + vp.size.h - PAD_MM;
  const yBottom = vp.at.y + PAD_MM;
  const maxCols = Math.max(1, Math.floor((vp.size.w + 1e-6) / LEGEND_COL_W_MM));
  const { conteudo, colunas } = layoutLegenda(p, view, lang, vp.size.h, maxCols);
  const { linhas } = conteudo;
  const conjunto = conjuntoSimbolosAtivo(p, { planId: view.planId });
  out.texts.push(texto({ x: x0, y: yTop - 3.2 }, t(lang, conteudo.tituloChave), TITLE_MM));
  linha(out, borda, x1, yTop - TITLE_H_MM, INK);
  const yInicio = yTop - TITLE_H_MM - LEGEND_FIRST_ROW_GAP_MM;
  if (linhas.length === 0) out.texts.push(texto({ x: x0, y: yInicio }, t(lang, 'rn_sheet_empty'), BODY_MM, GREY));
  for (let ci = 0; ci < colunas.length; ci++) {
    const colX0 = x0 + ci * LEGEND_COL_W_MM;
    let y = yInicio;
    for (const linhaLegenda of colunas[ci]!) {
      if (y - LEGEND_BOTTOM_GAP_MM < yBottom) break;
      const passo = passoLinhaLegenda(linhaLegenda);
      if (linhaLegenda.tipo === 'titulo-incendio') {
        out.texts.push(texto({ x: colX0, y: y - 2.2 }, t(lang, 'rn_sheet_legend_fire'), HEAD_MM, GREY));
        y -= passo;
        continue;
      }
      if (linhaLegenda.tipo === 'titulo-placas') {
        out.texts.push(texto({ x: colX0, y: y - 2.2 }, t(lang, 'rn_sheet_legend_plates'), HEAD_MM, GREY));
        y -= passo;
        continue;
      }
      if (linhaLegenda.tipo === 'nota') {
        out.texts.push(texto({ x: colX0, y: y - 2.2 }, linhaLegenda.texto, BODY_MM, INK));
        y -= passo;
        continue;
      }
      if (linhaLegenda.tipo === 'numero') {
        const cx = colX0 + 9;
        const cy = y - 1.5;
        out.paths.push({ pts: Array.from({ length: 20 }, (_, i) => ({ x: cx + 2.4 * Math.cos((2 * Math.PI * i) / 20), y: cy + 2.4 * Math.sin((2 * Math.PI * i) / 20) })), closed: true, widthMm: LINE_MM, color: INK });
        out.texts.push(texto({ x: cx, y: cy - 0.8 }, 'n', 2.2, INK, true));
        out.texts.push(texto({ x: colX0 + 20, y: y - 2.3 }, t(lang, 'rn_sheet_wiring_number'), BODY_MM, INK));
        y -= passo;
        continue;
      }
      if (linhaLegenda.tipo === 'eletrico') {
        const item = linhaLegenda.item;
        const boxW = 18;
        out.paths.push({ pts: [{ x: colX0, y: y - 4.2 }, { x: colX0 + boxW, y: y - 4.2 }, { x: colX0 + boxW, y: y + 1.2 }, { x: colX0, y: y + 1.2 }], closed: true, widthMm: LINE_MM, color: GREY });
        if (item.linha !== undefined || item.cor !== undefined) {
          const yc = y - 1.5;
          const xL = colX0 + 2;
          const xR = colX0 + boxW - 2;
          // Eletroduto na mesma cor da planta.
          const cor = item.cor ?? (item.chave?.startsWith('eletroduto') || item.dnMm !== undefined ? COR_ELETRODUTO : INK);
          const xc = (xL + xR) / 2;
          const condutor = item.chave === 'condutor_fase' || item.chave === 'condutor_neutro' || item.chave === 'condutor_terra' || item.chave === 'condutor_retorno';
          if (condutor) {
            // O mesmo traço da chamada de fiação na planta, sobre a linha horizontal.
            out.paths.push({ pts: [{ x: xL, y: yc }, { x: xR, y: yc }], closed: false, widthMm: 0.13, color: INK });
            const papel = item.chave!.slice('condutor_'.length) as PapelCondutor;
            const corDoFio = papel === 'neutro' || papel === 'terra' ? configDaFiacao(p).cores[papel] : (p.dimensionamentoEletrico?.fiacao?.cores?.[papel] ?? INK);
            for (const tr of tracosDoFio(papel, xc, corDoFio)) out.paths.push({ pts: tr.pts.map(([a, b]) => ({ x: a, y: yc + b })), closed: false, widthMm: 0.22, color: tr.cor });
          } else if (item.dnMm !== undefined) {
            // Eletroduto com diâmetro: linha contínua com as marcas de medida nas pontas (a planta indica o DN no trecho).
            out.paths.push({ pts: [{ x: xL + 2, y: yc }, { x: xR - 2, y: yc }], closed: false, widthMm: LINE_MM, color: cor });
            out.paths.push({ pts: [{ x: xL + 2, y: yc - 0.9 }, { x: xL + 2, y: yc + 0.9 }], closed: false, widthMm: LINE_MM, color: cor });
            out.paths.push({ pts: [{ x: xR - 2, y: yc - 0.9 }, { x: xR - 2, y: yc + 0.9 }], closed: false, widthMm: LINE_MM, color: cor });
          } else {
            const dashMm = item.dashMm ?? (item.linha === 'tracejada' ? ([2, 1] as [number, number]) : undefined);
            out.paths.push({
              pts: [{ x: xL, y: yc }, { x: xR, y: yc }],
              closed: false,
              widthMm: LINE_MM,
              color: cor,
              ...(dashMm ? { dashMm } : {}),
            });
          }
        } else {
          const simbolo = simboloAtivoParaLegenda(p, item.familiaId, conjunto, item.variante);
          if (simbolo) desenharSimboloNaCaixa(out, simbolo, { x: colX0, y: y - 4.2, w: boxW, h: 5.4 }, INK);
          else out.texts.push(texto({ x: colX0 + boxW / 2, y: y - 2.7 }, item.simbolo, BODY_MM, INK, true));
        }
        // Linha de base abaixo do meio da caixa: o texto fica na altura do símbolo.
        out.texts.push(texto({ x: colX0 + boxW + 2, y: y - 2.4 }, rotuloDaLegenda(p, item, lang), BODY_MM, INK));
        y -= passo;
        continue;
      }
      if (linhaLegenda.tipo === 'incendio') {
        const item = linhaLegenda.item;
        const boxW = 18;
        out.paths.push({ pts: [{ x: colX0, y: y - 4.2 }, { x: colX0 + boxW, y: y - 4.2 }, { x: colX0 + boxW, y: y + 1.2 }, { x: colX0, y: y + 1.2 }], closed: true, widthMm: LINE_MM, color: GREY });
        if (item.familiaId === FAMILIA_PISO_ANTIDERRAPANTE) {
          const pisoCentro = { x: colX0 + boxW / 2, y: y - 1.5 };
          const pts = Array.from({ length: 20 }, (_, i) => {
            const a = (i / 20) * Math.PI * 2;
            return { x: pisoCentro.x + Math.cos(a) * 2.2, y: pisoCentro.y + Math.sin(a) * 2.2 };
          });
          out.paths.push({ pts, closed: true, widthMm: LINE_MM, color: '#1f7a3a' });
          out.texts.push(texto({ x: pisoCentro.x, y: pisoCentro.y - 0.7 }, 'PAI', NOTE_MM, '#1f7a3a', true));
        } else {
          out.texts.push(texto({ x: colX0 + boxW / 2, y: y - 2.7 }, item.simbolo ?? '', BODY_MM, INK, true));
        }
        const cx = colX0 + boxW + 5;
        const cy = y - 1.6;
        const raio = RAIO_CHAMADA_MM;
        const pts = Array.from({ length: 20 }, (_, i) => ({ x: cx + raio * Math.cos((2 * Math.PI * i) / 20), y: cy + raio * Math.sin((2 * Math.PI * i) / 20) }));
        out.paths.push({ pts, closed: true, widthMm: LINE_MM, color: INK });
        out.texts.push(texto({ x: cx, y: cy - FONTE_CHAMADA_MM * 0.4 }, String(item.numero), FONTE_CHAMADA_MM, INK, true));
        out.texts.push(texto({ x: colX0 + boxW + 10, y: y - 1.3 }, item.rotulo, BODY_MM, INK));
        y -= passo;
        continue;
      }
      const item = linhaLegenda.item;
      const cx = colX0 + 3;
      const cy = y - 1.6;
      const raio = RAIO_CHAMADA_MM;
      const pts = Array.from({ length: 20 }, (_, i) => ({ x: cx + raio * Math.cos((2 * Math.PI * i) / 20), y: cy + raio * Math.sin((2 * Math.PI * i) / 20) }));
      out.paths.push({ pts, closed: true, widthMm: LINE_MM, color: INK });
      out.texts.push(texto({ x: cx, y: cy - FONTE_CHAMADA_MM * 0.4 }, String(item.numero), FONTE_CHAMADA_MM, INK, true));
      out.texts.push(texto({ x: colX0 + 8, y: y - 1.3 }, item.placa ? rotuloLegendaPlaca(item.placa, lang) : item.rotulo, 2.2, INK));
      y -= passo;
    }
  }
  for (let ci = 1; ci < colunas.length; ci++) {
    const xSep = vp.at.x + ci * LEGEND_COL_W_MM;
    out.paths.push({ pts: [{ x: xSep, y: yBottom }, { x: xSep, y: yTop + 1 }], closed: false, widthMm: LINE_MM, color: GREY });
  }
  out.paths.push({ pts: [{ x: x0, y: yBottom }, { x: x1, y: yBottom }, { x: x1, y: yTop + 2 }, { x: x0, y: yTop + 2 }], closed: true, widthMm: BORDER_MM, color: INK });
}

/** A legenda ou tabela tem linhas/desenho? Legenda vazia ou tabela sem linhas não entra em folha nenhuma. */
export function mepSheetTemLinhas(p: Project, view: SheetViewSource, lang: Lang = 'pt'): boolean {
  if (view.kind === 'mepLegend') return layoutLegenda(p, view, lang, LEGEND_MAX_COL_H_MM).conteudo.linhas.length > 0;
  if (view.kind === 'loadSchedule') {
    const quadroId = view.quadroId ?? null;
    return Object.values(p.circuitosEletricos ?? {}).some((c) => (quadroId === null ? true : c.quadroId === quadroId));
  }
  if (view.kind === 'preventivoNotes') return notasGeraisPreventivo(p, lang).length > 0;
  if (view.kind === 'mepTable' && view.table === 'fiacao') return tamanhoDaTabelaDeFiacao(p, view, lang) !== null;
  const conteudo = conteudoTabela(p, view, lang);
  return conteudo !== null && conteudo.linhas.length > 0;
}

/** Partes da legenda/tabela MEP na caixa da vista (mm de papel). Origem inválida: sem partes. */
export function mepSheetPartsOf(p: Project, vp: SheetViewport, view: SheetViewSource, lang: Lang = 'pt'): ViewportParts {
  const out = emptyParts();
  if (view.kind === 'mepLegend') {
    desenharLegenda(out, p, vp, view, lang);
    return out;
  }
  if (view.kind === 'mepTable' && view.table === 'fiacao') {
    desenharTabelaDeFiacao(out, p, vp, view, lang);
    return out;
  }
  const conteudo = conteudoTabela(p, view, lang);
  if (!conteudo) return out;
  desenharTabela(out, vp, conteudo, lang);
  return out;
}
