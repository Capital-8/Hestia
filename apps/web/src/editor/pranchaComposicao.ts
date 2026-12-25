/**
 * Detalhamento na prancha com a MESMA composição da aba: cada desenho vira uma vista de tamanho fixo (sem moldura),
 * a folha é escolhida pelo tipo e pelo pavimento ("Pilares – Térreo") e o distribuidor único de vistas acha o lugar.
 */
import {
  isBeam,
  isColumn,
  isSlab,
  isStair,
  newViewportId,
  projectSheets,
  sheetInnerBox,
  sheetOf,
  stampBoxOf,
  viewportAnchor,
  type ElementoEstrutural,
  type Id,
  type Project,
  type ProjectStore,
  type Sheet,
  type SheetOrientation,
  type SheetSize,
  type SheetViewSource,
  type SheetViewport,
  type Stair,
  ehEscadaDeRampa,
  isRamp,
} from '@hestia/model';
import {
  blocosDaPrancha,
  configuracaoEscalasDaPeca,
  detalharElemento,
  escalaPropriaDoDesenho,
  marcasIguaisDoElemento,
  opcoesComEscalasDoDesenho,
  tamanhoDaVista,
  type DetalheElemento,
  type FolhaDistribuida,
  type Lang,
  type ResultadoDistribuicao,
  type TipoVistaDistribuida,
  type VistaDistribuivel,
  viewportModelPoint,
} from '@hestia/render';
import { t } from './i18n.ts';
import { newSheet } from './sheetActions.ts';
import {
  distribuirVistasDaPrancha,
  folhaDaPrancha,
  novaPranchaDoMolde,
  obstaculosDosViewports,
  viewportDaVistaDistribuida,
} from './distribuicaoVistasPrancha.ts';
import { basesDaEscadaAlinhadas } from './pranchaEscada.ts';
import { colunaNaOrdem, equilibrarFolhas } from './pranchaEquilibrio.ts';

export type CategoriaDePrancha = 'fundacao' | 'pilar' | 'viga' | 'laje' | 'escada' | 'rampa';

export const categoriaDePrancha = (e: ElementoEstrutural | Stair): CategoriaDePrancha =>
  isColumn(e) ? 'pilar' : isBeam(e) ? 'viga' : isSlab(e) ? 'laje' : isStair(e) ? (ehEscadaDeRampa(e) ? 'rampa' : 'escada') : isRamp(e) ? 'rampa' : 'fundacao';

/** Nome da folha da categoria: a fundação é uma só; as demais são uma por pavimento. */
export function nomeDaPrancha(project: Project, categoria: CategoriaDePrancha, levelId: Id, lang: Lang): string {
  if (categoria === 'fundacao') return t(lang, 'det031_prancha_fundacao');
  const nivel = project.levels.find((n) => n.id === levelId)?.name ?? levelId;
  const chave = categoria === 'pilar' ? 'det031_prancha_pilares' : categoria === 'viga' ? 'det031_prancha_vigas' : categoria === 'escada' ? 'det031_prancha_escadas' : categoria === 'rampa' ? 'det031_prancha_rampas' : 'det031_prancha_lajes';
  return t(lang, chave, { nivel });
}

export interface VistaDeComposicao {
  vista: VistaDistribuivel;
  view: SheetViewSource;
  /** Desenho igual em várias peças (ganchos, simbologia): o texto dele, para a folha levar um só. */
  comum?: string;
  /** Forma desdobrada de barra reta (só a linha do comprimento): repetida pela tabela, não entra na folha automática. */
  formaReta?: boolean;
}

/**
 * Larguras possíveis do bloco de uma peça na folha (mm): o distribuidor escolhe a largura do bloco compacto de cada
 * peça; fica o valor nominal para o contrato dele.
 */
const LARGURAS_DA_PECA_MM = [400] as const;

const encaixe = (larguraUnidadeMm: number): { larguraUnidadeMm: number; porCantos: true; blocosCompactos: true } => ({ larguraUnidadeMm, porCantos: true, blocosCompactos: true });

/** Folga de papel em volta do desenho dentro da vista (mm). */
const MARGEM_VISTA_MM = 2;

function tipoDaVista(desenho: string): TipoVistaDistribuida {
  const id = desenho.split('+')[0]!;
  if (id === 'elevacao' || id === 'lances') return 'elevacao';
  if (id.startsWith('nivel-tabela') || id.startsWith('nivel-peso') || id.startsWith('nivel-resumo')) return 'tabela';
  if (id.startsWith('nivel-corte') || id.startsWith('nivel-secao')) return 'corte';
  if (id.startsWith('nivel-forma')) return 'forma';
  if (id.startsWith('planta') || id.startsWith('vista') || id.startsWith('nivel-')) return 'planta';
  if (id.startsWith('corte') || id.startsWith('secao')) return 'corte';
  if (id.startsWith('forma')) return 'forma';
  if (id === 'ganchos') return 'gancho';
  // Tabelas de ferros, resumos e pesos do elemento vão junto das demais tabelas, na coluna à direita da folha.
  if (id.startsWith('tabela') || id === 'resumo' || id.startsWith('resumo')) return 'tabela';
  return 'outra';
}

/** Vista distribuível de um bloco da composição (tamanho de papel fixo, na escala própria do desenho). */
export function vistaDoBloco(elementoId: Id, desenho: string, w: number, h: number, escala: number): VistaDeComposicao {
  return {
    vista: {
      id: `${elementoId}:${desenho}`,
      tipo: tipoDaVista(desenho),
      elemento: elementoId,
      w: w + 2 * MARGEM_VISTA_MM,
      h: h + 2 * MARGEM_VISTA_MM,
      escala,
      escalavel: false,
    },
    view: { kind: 'armaduraDetail', elementId: elementoId, desenho },
  };
}

/** Todas as vistas da composição do elemento, na ordem de leitura; vazio quando não há desenho. */
const CACHE_VISTAS = new WeakMap<DetalheElemento, Map<string, VistaDeComposicao[]>>();

export function vistasDaComposicao(project: Project, elementoId: Id, lang: Lang): VistaDeComposicao[] {
  const base = { lang, perfil: 'cor' as const, marcasIguais: marcasIguaisDoElemento(project, elementoId) };
  const det = detalharElemento(project, elementoId, base);
  if (!det) return [];
  const cfg = configuracaoEscalasDaPeca(project, elementoId);
  const chave = `${elementoId}|${lang}|${JSON.stringify(cfg)}`;
  let porChave = CACHE_VISTAS.get(det);
  const emCache = porChave?.get(chave);
  if (emCache) return emCache;
  const temPorDesenho = Object.keys(cfg.desenhos ?? {}).length > 0;
  const out = blocosDaPrancha(det).map((original) => {
    let b = original;
    if (temPorDesenho && escalaPropriaDoDesenho(project, elementoId, b.desenho) !== undefined) {
      const regerado = detalharElemento(project, elementoId, opcoesComEscalasDoDesenho(project, elementoId, b.desenho, base));
      const bloco = regerado ? blocosDaPrancha(regerado).find((x) => x.desenho === b.desenho) : undefined;
      if (bloco) b = bloco;
    }
    const item = vistaDoBloco(elementoId, b.desenho, b.w, b.h, b.escala);
    const reta = b.desenhos.length === 1 && b.desenhos[0]!.formaReta === true;
    const comReta = reta ? { ...item, formaReta: true } : item;
    if (b.desenho !== 'ganchos' && b.desenho !== 'simbologia') return comReta;
    return { ...comReta, comum: `${b.desenho}:${b.desenhos.flatMap((d) => d.lista.labels.map((l) => l.text)).join('|')}` };
  });
  if (!porChave) {
    porChave = new Map();
    CACHE_VISTAS.set(det, porChave);
  }
  porChave.set(chave, out);
  return out;
}

/** Id estável do desenho gravado na vista: o bloco de lances antigo (lista de seções) vale como `lances`. */
function desenhoBaseDaVista(desenho: string): string {
  const ids = desenho.split('+');
  return ids.includes('lances') ? 'lances' : desenho;
}

/** Vistas de armadura já colocadas: "elemento:desenho" → prancha e vista. */
export function vistasColocadas(project: Project): Map<string, { sheetId: Id; viewportId: Id }> {
  const out = new Map<string, { sheetId: Id; viewportId: Id }>();
  for (const s of projectSheets(project)) {
    for (const v of s.viewports) {
      if (v.view.kind === 'armaduraDetail' && v.view.desenho && v.view.elementId !== undefined) {
        out.set(`${v.view.elementId}:${desenhoBaseDaVista(v.view.desenho)}`, { sheetId: s.id, viewportId: v.id });
      }
    }
  }
  return out;
}

/** Peças que já têm alguma vista de armadura colocada em prancha (para reconhecer o grupo pela peça já posta). */
export function elementosComVistasColocadas(colocadas: ReadonlyMap<string, unknown>): Set<Id> {
  const out = new Set<Id>();
  for (const chave of colocadas.keys()) {
    const corte = chave.indexOf(':');
    if (corte > 0) out.add(chave.slice(0, corte));
  }
  return out;
}

const FOLHAS: readonly SheetSize[] = ['A1', 'A0'];

/** Formatos menores, da menor à maior área: a folha que sobra quase vazia passa para o menor em que tudo cabe. */
const FOLHAS_REDUZIDAS: readonly { size: SheetSize; orientation: SheetOrientation }[] = [
  { size: 'A3', orientation: 'landscape' },
  { size: 'A2', orientation: 'landscape' },
  { size: 'A2', orientation: 'portrait' },
];

/** A menor folha em que as vistas de uma folha grande cabem sozinhas; `null` quando precisam dela inteira. */
function reduzirFolha(
  project: Project,
  molde: Sheet,
  vistas: readonly VistaDistribuivel[],
  fontes: ReadonlyMap<string, SheetViewSource>,
  alinhar = false,
  emColuna = false,
): FolhaPlanejada | null {
  for (const formato of FOLHAS_REDUZIDAS) {
    for (const largura of LARGURAS_DA_PECA_MM) {
      const d = tentarDistribuir(project, { ...molde, ...formato }, vistas, largura, alinhar, emColuna);
      if (d?.folhas.length === 1) return { ...formato, viewports: viewportsDe(project, d.folhas[0]!, fontes) };
    }
    // Folha de uma peça só (com ou sem a planta do pavimento): os desenhos dela podem ocupar qualquer canto livre, sem o bloco em linhas.
    if (new Set(vistas.flatMap((v) => (v.elemento && !v.elemento.startsWith('nivel:') ? [v.elemento] : []))).size === 1) {
      const d = tentarDistribuir(project, { ...molde, ...formato }, vistas.map(({ elemento: _peca, ...v }) => v), LARGURAS_DA_PECA_MM[0], alinhar);
      if (d?.folhas.length === 1) return { ...formato, viewports: viewportsDe(project, d.folhas[0]!, fontes) };
    }
  }
  return null;
}

/** A distribuição das vistas na folha com uma largura de bloco; `null` quando alguma vista não cabe. */
function tentarDistribuir(project: Project, sheet: Sheet, vistas: readonly VistaDistribuivel[], largura: number, alinhar = false, emColuna = false): ResultadoDistribuicao | null {
  try {
    return distribuirVistasDaPrancha(vistas, folhaDaPrancha(project, sheet, obstaculosDosViewports(sheet.viewports)), { ...encaixe(largura), ...(alinhar ? { linhasAlinhadas: true } : {}), ...(emColuna ? { emColuna } : {}) });
  } catch {
    return null;
  }
}

/**
 * Folhas novas no formato do molde, uma de cada vez: entra a largura de bloco que põe mais vistas na folha (no empate,
 * a primeira da lista). `null` quando alguma vista não cabe no formato.
 */
function folhasNovas(
  project: Project,
  molde: Sheet,
  vistas: readonly VistaDistribuivel[],
  fontes: ReadonlyMap<string, SheetViewSource>,
  reduzir: boolean,
  alinhar = false,
): FolhaPlanejada[] | null {
  const folhas: FolhaPlanejada[] = [];
  const grupos: VistaDistribuivel[][] = [];
  let faltam = vistas;
  while (faltam.length > 0) {
    let cheia: FolhaDistribuida | null = null;
    for (const largura of LARGURAS_DA_PECA_MM) {
      const primeira = tentarDistribuir(project, molde, faltam, largura, alinhar)?.folhas[0];
      if (primeira && (!cheia || primeira.vistas.length > cheia.vistas.length)) cheia = primeira;
      if (cheia?.vistas.length === faltam.length) break;
    }
    if (!cheia) return null;
    const ids = new Set(cheia.vistas.map((v) => v.id));
    const reduzida = reduzir ? reduzirFolha(project, molde, faltam.filter((v) => ids.has(v.id)), fontes, alinhar) : null;
    folhas.push(reduzida ?? { size: molde.size, orientation: molde.orientation, viewports: viewportsDe(project, cheia, fontes) });
    grupos.push(faltam.filter((v) => ids.has(v.id)));
    faltam = faltam.filter((v) => !ids.has(v.id));
  }
  return equilibrarFolhas(folhas, grupos, (doGrupo) => {
    const d = tentarDistribuir(project, molde, doGrupo, LARGURAS_DA_PECA_MM[0], alinhar);
    if (d?.folhas.length !== 1) return null;
    const menor = reduzir ? reduzirFolha(project, molde, doGrupo, fontes, alinhar) : null;
    return emOrdemDeLeitura(project, molde, menor ?? { size: molde.size, orientation: molde.orientation, viewports: viewportsDe(project, d.folhas[0]!, fontes) }, doGrupo);
  }, (folha) => ocupacaoDaFolha(molde, folha));
}

/** A folha rearranjada com as peças da coluna da esquerda na ordem das vistas; `null` quando a troca não cabe. */
function emOrdemDeLeitura(project: Project, molde: Sheet, folha: FolhaPlanejada, vistas: readonly VistaDistribuivel[]): FolhaPlanejada | null {
  const elementos = new Map(vistas.map((v) => [v.id, v.elemento]));
  const ordem = [...new Set(vistas.flatMap((v) => v.elemento ?? []))];
  const formato: Sheet = { ...molde, size: folha.size, orientation: folha.orientation };
  const util = sheetInnerBox(formato);
  const caixas = folha.viewports.map((vp) => {
    const desenho = vp.view.kind === 'armaduraDetail' && !vp.view.desenho?.startsWith('tabela') ? elementos.get(`${vp.view.elementId}:${vp.view.desenho}`) : undefined;
    return { peca: desenho ?? null, x: vp.at.x, y: vp.at.y, w: vp.size.w, h: vp.size.h };
  });
  const desloc = colunaNaOrdem([...caixas, { peca: null, fixa: true, ...stampBoxOf(project, formato) }], ordem, { x: util.x0, y: util.y0 });
  if (!desloc) return null;
  const viewports = folha.viewports.map((vp, i) => {
    if (desloc[i] === 0) return vp;
    const movida = { ...vp, at: { x: vp.at.x, y: vp.at.y + desloc[i]! } };
    return { ...movida, anchorModel: viewportModelPoint(project, movida) };
  });
  return { ...folha, viewports };
}

/** Parte da área útil coberta pelas vistas da folha, no formato dela. */
function ocupacaoDaFolha(molde: Sheet, folha: FolhaPlanejada): number {
  const util = sheetInnerBox({ ...molde, size: folha.size, orientation: folha.orientation });
  return folha.viewports.reduce((a, v) => a + v.size.w * v.size.h, 0) / ((util.x1 - util.x0) * (util.y1 - util.y0));
}

export interface DestinoDaPrancha {
  nome: string;
  /** Prancha escolhida pelo usuário; vence o nome. */
  sheetId?: Id;
  /** Ignora as pranchas existentes. */
  nova?: boolean;
  today?: Date;
  /**
   * Folha nova que sobra quase vazia passa para o menor formato em que tudo cabe (geração em lote). Colocando peça por
   * peça fica desligado, para as próximas caberem na mesma folha.
   */
  reduzir?: boolean;
  /** Grupos em linhas topo-alinhadas a partir da margem esquerda (pilares). */
  alinharLinhas?: boolean;
}

export interface Colocacao {
  sheetIds: Id[];
  viewportIds: Id[];
  criouPrancha: boolean;
}

export interface FolhaPlanejada {
  size: SheetSize;
  orientation: SheetOrientation;
  viewports: SheetViewport[];
}

/** Lugar já decidido para as vistas; aplicar não pode mais falhar por falta de espaço. */
export type PlanoDeColocacao =
  | { tipo: 'existente'; sheetId: Id; viewports: SheetViewport[] }
  | { tipo: 'novas'; molde: Sheet; folhas: FolhaPlanejada[]; today?: Date };

const viewportsDe = (project: Project, folha: FolhaDistribuida, fontes: ReadonlyMap<string, SheetViewSource>): SheetViewport[] =>
  folha.vistas.map((vd) => {
    const view = fontes.get(vd.id)!;
    const vp = viewportDaVistaDistribuida(vd, view, newViewportId());
    const comAncora: SheetViewport = { ...vp, anchorModel: viewportModelPoint(project, vp) };
    const semMoldura = view.kind === 'armaduraDetail' || (view.kind === 'scheduleTable' && (view.table === 'resumoAco' || view.table === 'tabelaPesos' || view.table === 'ferros'));
    return semMoldura ? { ...comAncora, frame: false } : comAncora;
  });

/**
 * Decide onde as vistas entram: na folha existente de mesmo nome quando há espaço, senão em folha(s) nova(s) A1 (A0
 * quando um desenho não cabe em A1). Não altera o projeto; `null` quando nem em A0 cabe.
 */
export function planejarColocacao(project: Project, itens: readonly VistaDeComposicao[], destino: DestinoDaPrancha): PlanoDeColocacao | null {
  const vistas = itens.map((i) => i.vista);
  const fontes = new Map(itens.map((i) => [i.vista.id, i.view]));

  const alinhar = destino.alinharLinhas === true;
  const existente = destino.nova
    ? undefined
    : destino.sheetId
      ? sheetOf(project, destino.sheetId)
      : projectSheets(project).filter((s) => s.name === destino.nome).at(-1);
  if (existente) {
    // Sem lugar livre na folha existente: segue para uma folha nova.
    for (const largura of LARGURAS_DA_PECA_MM) {
      const d = tentarDistribuir(project, existente, vistas, largura, alinhar);
      if (d?.folhas.length === 1) return { tipo: 'existente', sheetId: existente.id, viewports: viewportsDe(project, d.folhas[0]!, fontes) };
    }
  }

  for (const size of FOLHAS) {
    const base = newSheet(project, destino.today, 'E');
    const molde: Sheet = {
      ...base,
      name: destino.nome,
      size,
      orientation: 'landscape',
      margin: 10,
      titleBlock: { ...base.titleBlock, project: project.name },
      viewports: [],
    };
    const folhas = folhasNovas(project, molde, vistas, fontes, destino.reduzir === true, alinhar);
    if (folhas) return { tipo: 'novas', molde, folhas, ...(destino.today ? { today: destino.today } : {}) };
  }
  return null;
}

/** Grava o plano no projeto (quem chama abre a transação); a numeração das folhas novas é a do momento da gravação. */
export function aplicarColocacao(store: ProjectStore, plano: PlanoDeColocacao, rotulo: string): Colocacao {
  if (plano.tipo === 'existente') {
    for (const viewport of basesDaEscadaAlinhadas(store.project, plano.viewports)) store.exec({ type: 'addViewport', sheetId: plano.sheetId, viewport }, rotulo);
    return { sheetIds: [plano.sheetId], viewportIds: plano.viewports.map((v) => v.id), criouPrancha: false };
  }
  const sheetIds: Id[] = [];
  const viewportIds: Id[] = [];
  for (const [i, { size, orientation, viewports }] of plano.folhas.entries()) {
    const nova = newSheet(store.project, plano.today, 'E');
    const base: Sheet = i === 0 ? { ...plano.molde, number: nova.number } : novaPranchaDoMolde(plano.molde, nova);
    const sheet: Sheet = { ...base, size, orientation, viewports: basesDaEscadaAlinhadas(store.project, viewports) };
    store.exec({ type: 'addSheet', sheet }, rotulo);
    sheetIds.push(sheet.id);
    viewportIds.push(...viewports.map((v) => v.id));
  }
  return { sheetIds, viewportIds, criouPrancha: true };
}


/** Caixa de papel de uma vista (mm, y para cima). */
const caixaDaVista = (vp: Pick<SheetViewport, 'at' | 'size'>): { x: number; y: number; w: number; h: number } => ({ x: vp.at.x, y: vp.at.y, w: vp.size.w, h: vp.size.h });

const colide = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }, eps = 1e-6): boolean =>
  a.x < b.x + b.w - eps && b.x < a.x + a.w - eps && a.y < b.y + b.h - eps && b.y < a.y + a.h - eps;

/**
 * Ajusta as vistas de detalhamento já salvas cuja janela ficou pequena para o conteúdo atual (o desenho é cortado):
 * cresce a caixa só o necessário em volta do ponto de ancoragem, mantendo a escala, sem tocar nas vistas que o usuário
 * dimensionou/moveu de propósito (têm âncora) nem nas travadas e sem mover as demais. Só quando duas vistas ajustadas
 * passam a colidir entre si a folha é reorganizada, mantendo as não ajustadas como obstáculos fixos. Função pura.
 */
export function atualizarVistasDetalhadasSalvas(project: Project, lang: Lang): { project: Project; atualizadas: number; folhasReorganizadas: Id[] } {
  let atualizadas = 0;
  const folhasReorganizadas: Id[] = [];
  const sheets = (project.sheets ?? []).map((sheet) => {
    const box = sheetInnerBox(sheet);
    const ajustadas = new Set<Id>();
    const viewports = sheet.viewports.map((vp) => {
      if (vp.view.kind !== 'armaduraDetail' || vp.view.desenho === undefined || vp.view.elementId === undefined) return vp;
      if (vp.anchor !== undefined || vp.locked === true) return vp;
      const base = tamanhoDaVista(project, { elementId: vp.view.elementId, desenho: vp.view.desenho }, lang);
      if (!base) return vp;
      const ancora = viewportAnchor(vp);
      const contida =
        ancora.x - base.w / 2 >= vp.at.x - 1e-6 &&
        ancora.x + base.w / 2 <= vp.at.x + vp.size.w + 1e-6 &&
        ancora.y - base.h / 2 >= vp.at.y - 1e-6 &&
        ancora.y + base.h / 2 <= vp.at.y + vp.size.h + 1e-6;
      if (contida) return vp;
      const w = Math.min(box.x1 - box.x0, Math.max(vp.size.w, base.w + 2 * MARGEM_VISTA_MM));
      const h = Math.min(box.y1 - box.y0, Math.max(vp.size.h, base.h + 2 * MARGEM_VISTA_MM));
      const desloc = vp.offset ?? { x: 0, y: 0 };
      // Cresce em volta do ponto de ancoragem (centro do desenho), sem deslocar o conteúdo nem a escala.
      const at = { x: ancora.x - desloc.x - w / 2, y: ancora.y - desloc.y - h / 2 };
      ajustadas.add(vp.id);
      atualizadas += 1;
      return { ...vp, at, size: { w, h } };
    });
    if (ajustadas.size === 0) return sheet;
    const rects = viewports.map((v) => ({ id: v.id, r: caixaDaVista(v) }));
    const colideEntreAjustadas = (): boolean => {
      for (let i = 0; i < rects.length; i++) {
        const a = rects[i]!;
        if (!ajustadas.has(a.id)) continue;
        for (let j = i + 1; j < rects.length; j++) {
          const b = rects[j]!;
          if (!ajustadas.has(b.id)) continue;
          if (colide(a.r, b.r)) return true;
        }
      }
      return false;
    };
    const ajustadaForaDaFolha = (): boolean =>
      rects.some(({ id, r }) => ajustadas.has(id) && (r.x < box.x0 - 1e-6 || r.y < box.y0 - 1e-6 || r.x + r.w > box.x1 + 1e-6 || r.y + r.h > box.y1 + 1e-6));
    if (!colideEntreAjustadas() || !ajustadaForaDaFolha()) return { ...sheet, viewports };
    // Duas vistas ajustadas colidem e a caixa sai da folha: tenta reposicionar só as ajustadas, com as demais fixas como obstáculos.
    const fixas = viewports.filter((v) => !ajustadas.has(v.id)).map(caixaDaVista);
    const flex = viewports.filter((v) => ajustadas.has(v.id));
    const vistas: VistaDistribuivel[] = flex.map((v) => ({
      id: v.id,
      tipo: 'outra',
      w: v.size.w,
      h: v.size.h,
      escala: v.scale,
      escalavel: false,
    }));
    try {
      const dist = distribuirVistasDaPrancha(vistas, folhaDaPrancha(project, sheet, fixas));
      if (dist.folhas.length === 1 && dist.folhas[0]!.vistas.length === flex.length) {
        const porId = new Map(dist.folhas[0]!.vistas.map((v) => [v.id, v]));
        const reorganizadas = viewports.map((v) => {
          const p = porId.get(v.id);
          return p ? { ...v, at: { x: p.x, y: p.y }, size: { w: p.w, h: p.h } } : v;
        });
        folhasReorganizadas.push(sheet.id);
        return { ...sheet, viewports: reorganizadas };
      }
    } catch {
      // Sem lugar na folha atual para reorganizar: fica o ajuste de caixa já calculado.
    }
    return { ...sheet, viewports };
  });
  return { project: { ...project, sheets }, atualizadas, folhasReorganizadas };
}

/** Aplica o ajuste de vistas salvas no projeto (um passo de desfazer quando há mudança). */
export function sincronizarVistasDetalhadas(store: ProjectStore, lang: Lang): { atualizadas: number; folhasReorganizadas: Id[] } {
  const antes = store.project;
  const r = atualizarVistasDetalhadasSalvas(antes, lang);
  if (r.atualizadas === 0) return { atualizadas: r.atualizadas, folhasReorganizadas: r.folhasReorganizadas };
  const commands: { type: 'updateViewport'; sheetId: Id; id: Id; patch: { at: { x: number; y: number }; size: { w: number; h: number } } }[] = [];
  for (const s of r.project.sheets ?? []) {
    const velha = antes.sheets?.find((x) => x.id === s.id);
    if (!velha) continue;
    const inner = sheetInnerBox(s);
    for (const v of s.viewports) {
      const o = velha.viewports.find((x) => x.id === v.id);
      if (!o) continue;
      if (Math.abs(o.at.x - v.at.x) < 1e-6 && Math.abs(o.at.y - v.at.y) < 1e-6 && Math.abs(o.size.w - v.size.w) < 1e-6 && Math.abs(o.size.h - v.size.h) < 1e-6) continue;
      // O comando recusa vista fora da área útil: encosta a caixa na margem mantendo o tamanho (escala).
      const at = {
        x: Math.min(Math.max(v.at.x, inner.x0), inner.x1 - v.size.w),
        y: Math.min(Math.max(v.at.y, inner.y0), inner.y1 - v.size.h),
      };
      commands.push({ type: 'updateViewport', sheetId: s.id, id: v.id, patch: { at, size: v.size } });
    }
  }
  if (commands.length > 0) store.exec({ type: 'batch', commands }, 'Ajustar vistas de detalhamento');
  return { atualizadas: r.atualizadas, folhasReorganizadas: r.folhasReorganizadas };
}
