/**
 * Arrastar um item de "Detalhamentos" (peça, grupo de peças iguais, planta de armação ou resumo) para a prancha: monta o
 * bloco com todas as vistas do item (arranjadas como na geração de pranchas), que entra centrado no ponto solto. O que
 * já está numa prancha não é repetido; soltar grava um único passo de desfazer.
 */
import { isSlab, newViewportId, projectSheets, sheetInnerBox, type Id, type Project, type ProjectStore, type Sheet, type SheetSize, type SheetViewport, type SheetViewSource } from '@hestia/model';
import { detalharArmacaoDoNivel, detalharResumo, gruposDePecasIguais, scheduleTableSizeMm, tamanhoDaVista, type Lang, type VistaDistribuivel, viewportModelPointOfView } from '@hestia/render';
import { t } from './i18n.ts';
import { lerVirtual } from './detalhamentoVirtual.ts';
import { distribuirVistasDaPrancha, vistaDeTabelaDistribuivel } from './distribuicaoVistasPrancha.ts';
import { vistaDoBloco, vistasColocadas, vistasDaComposicao, type VistaDeComposicao } from './pranchaComposicao.ts';

/** Uma vista do bloco, com a posição relativa ao canto inferior esquerdo dele (mm de papel). */
export interface VistaDoArraste {
  view: SheetViewSource;
  x: number;
  y: number;
  w: number;
  h: number;
  escala: number;
}

export type PreparoDeArraste =
  /** `formato`: a folha (ainda vazia) precisa passar para este formato para receber o bloco. */
  | { tipo: 'bloco'; w: number; h: number; vistas: VistaDoArraste[]; formato?: SheetSize }
  | { tipo: 'colocado'; sheetId: Id }
  | { tipo: 'vazio' }
  | { tipo: 'naoCabe' };

type Itens = VistaDeComposicao[] | { colocadoEm: Id };

/** Larguras de quebra experimentadas (mm); fica a que deixa o bloco mais proporcional à folha. */
const LARGURAS_MM = [200, 270, 400, 540, 640, 820, 1180] as const;

function semColocadas(project: Project, itens: VistaDeComposicao[]): Itens {
  const colocadas = vistasColocadas(project);
  const faltam = itens.filter((i) => !colocadas.has(i.vista.id));
  return faltam.length === 0 && itens.length > 0 ? { colocadoEm: colocadas.get(itens[0]!.vista.id)!.sheetId } : faltam;
}

function plantaDoNivel(project: Project, levelId: Id, lang: Lang): Itens {
  const lajes = Object.values(project.elements).filter((e) => !!e && isSlab(e) && e.levelId === levelId);
  const ancora = lajes[0];
  if (!ancora) return [];
  const desenhos = detalharArmacaoDoNivel(project, levelId, { lang, perfil: 'cor' }).desenhos;
  // A planta é do pavimento, presa a uma laje qualquer dele: a repetição é conferida pelo pavimento.
  const postas = new Map<string, Id>();
  for (const s of projectSheets(project)) {
    for (const v of s.viewports) {
      if (v.view.kind !== 'armaduraDetail' || !v.view.desenho || v.view.elementId === undefined) continue;
      const e = project.elements[v.view.elementId];
      if (e && isSlab(e) && e.levelId === levelId) postas.set(v.view.desenho, s.id);
    }
  }
  const faltam = desenhos.filter((d) => !postas.has(d.id));
  if (faltam.length === 0 && desenhos.length > 0) return { colocadoEm: postas.get(desenhos[0]!.id)! };
  return faltam.flatMap((d) => {
    const size = tamanhoDaVista(project, { elementId: ancora.id, desenho: d.id }, lang);
    return size ? [vistaDoBloco(ancora.id, d.id, size.w, size.h, d.escala)] : [];
  });
}

function tabelaDoProjeto(project: Project, table: 'ferros' | 'tabelaPesos', lang: Lang): Itens {
  const posta = projectSheets(project).find((s) => s.viewports.some((v) => v.view.kind === 'scheduleTable' && v.view.table === table && v.view.elementId === undefined && v.view.marca === undefined && v.view.elementoIds === undefined));
  if (posta) return { colocadoEm: posta.id };
  const view: SheetViewSource = { kind: 'scheduleTable', table };
  return [{ view, vista: vistaDeTabelaDistribuivel(scheduleTableSizeMm(project, view, lang), `tabela:${table}`) }];
}

function quadroDePilares(project: Project, lang: Lang): Itens {
  const itens = detalharResumo(project, 'pilares', { lang, perfil: 'cor' }).desenhos.flatMap((d) => {
    const coluna = d.id.slice('quadro-'.length);
    const size = tamanhoDaVista(project, { elementId: coluna, desenho: d.id }, lang);
    if (!size) return [];
    const item = vistaDoBloco(coluna, d.id, size.w, size.h, d.escala);
    return [{ ...item, vista: { ...item.vista, elemento: 'resumo:pilares' } }];
  });
  return semColocadas(project, itens);
}

function itensDoArraste(project: Project, id: Id, lang: Lang): Itens {
  const virtual = lerVirtual(id);
  if (virtual?.tipo === 'nivel') return plantaDoNivel(project, virtual.levelId, lang);
  if (virtual?.tipo === 'resumo') {
    if (virtual.resumo === 'pilares') return quadroDePilares(project, lang);
    return tabelaDoProjeto(project, virtual.resumo === 'ferros' ? 'ferros' : 'tabelaPesos', lang);
  }
  const rep = gruposDePecasIguais(project).porId.get(id)?.ids[0] ?? id;
  if (!project.elements[rep]) return [];
  return semColocadas(project, vistasDaComposicao(project, rep, lang));
}

/** Arranja as vistas num bloco que caiba na área útil (w x h). */
function arranjar(itens: readonly VistaDeComposicao[], w: number, h: number): PreparoDeArraste {
  // O bloco arrastado é compacto: a coluna de tabelas à direita é regra da folha gerada e, aqui, esticaria o bloco
  // até a largura toda da área útil.
  const vistas: VistaDistribuivel[] = itens.map((i) => (i.vista.tipo === 'tabela' ? { ...i.vista, tipo: 'outra' } : i.vista));
  const fontes = new Map(itens.map((i) => [i.vista.id, i.view]));
  let melhor: { nota: number; bloco: PreparoDeArraste } | null = null;
  for (const largura of LARGURAS_MM) {
    let d;
    try {
      d = distribuirVistasDaPrancha(vistas, { larguraMm: w, alturaMm: h, margem: 0, selo: { x: 0, y: 0, w: 0, h: 0 } }, { larguraUnidadeMm: largura, porCantos: true });
    } catch {
      continue;
    }
    const folha = d.folhas.length === 1 ? d.folhas[0]! : null;
    if (!folha || folha.vistas.length !== vistas.length) continue;
    const x0 = Math.min(...folha.vistas.map((v) => v.x));
    const y0 = Math.min(...folha.vistas.map((v) => v.y));
    const bw = Math.max(...folha.vistas.map((v) => v.x + v.w)) - x0;
    const bh = Math.max(...folha.vistas.map((v) => v.y + v.h)) - y0;
    const nota = Math.max(bw / w, bh / h);
    if (melhor && nota >= melhor.nota - 1e-9) continue;
    melhor = {
      nota,
      bloco: { tipo: 'bloco', w: bw, h: bh, vistas: folha.vistas.map((v) => ({ view: fontes.get(v.id)!, x: v.x - x0, y: v.y - y0, w: v.w, h: v.h, escala: v.escala })) },
    };
  }
  return melhor?.bloco ?? { tipo: 'naoCabe' };
}

/** Formatos em que uma folha vazia pode se transformar, do menor ao maior. */
const MAIORES: readonly SheetSize[] = ['A3', 'A2', 'A1', 'A0'];

function arranjarNaFolha(itens: readonly VistaDeComposicao[], sheet: Sheet): PreparoDeArraste {
  const caixa = sheetInnerBox(sheet);
  return arranjar(itens, caixa.x1 - caixa.x0, caixa.y1 - caixa.y0);
}

/** Na folha vazia o que não cabe leva a folha para o menor formato que o recebe; na ocupada o formato não muda. */
function arranjarCrescendo(itens: readonly VistaDeComposicao[], sheet: Sheet): PreparoDeArraste {
  const direto = arranjarNaFolha(itens, sheet);
  if (direto.tipo !== 'naoCabe' || sheet.viewports.length > 0 || sheet.paperMm) return direto;
  for (const size of MAIORES.slice(MAIORES.indexOf(sheet.size) + 1)) {
    const maior = arranjarNaFolha(itens, { ...sheet, size });
    if (maior.tipo === 'bloco') return { ...maior, formato: size };
  }
  return direto;
}

let ultimo: { project: Project; chave: string; preparo: PreparoDeArraste } | null = null;

/** Solta o último projeto memorizado pelo arraste de detalhe (troca/fechamento de projeto). */
export function limparPreparoArraste(): void {
  ultimo = null;
}

/** O que soltar o item `id` na folha produziria. Guardado enquanto o projeto não muda (o `dragover` pergunta sem parar). */
export function prepararArraste(project: Project, sheet: Sheet, id: Id, lang: Lang): PreparoDeArraste {
  const chave = `${id}|${lang}|${sheet.id}|${sheet.size}|${sheet.orientation}|${sheet.margin}|${JSON.stringify(sheet.margins ?? null)}|${sheet.viewports.length}`;
  if (ultimo?.project === project && ultimo.chave === chave) return ultimo.preparo;
  const itens = itensDoArraste(project, id, lang);
  const preparo: PreparoDeArraste = !Array.isArray(itens)
    ? { tipo: 'colocado', sheetId: itens.colocadoEm }
    : itens.length === 0
      ? { tipo: 'vazio' }
      : arranjarCrescendo(itens, sheet);
  ultimo = { project, chave, preparo };
  return preparo;
}

/** Insere o bloco com o canto inferior esquerdo em `at`: um único passo de desfazer. Devolve as vistas criadas. */
export function soltarDetalhe(store: ProjectStore, sheetId: Id, bloco: Extract<PreparoDeArraste, { tipo: 'bloco' }>, at: { x: number; y: number }, lang: Lang): Id[] {
  const rotulo = t(lang, 'det031_undo_colocar');
  const viewports = bloco.vistas.map((v): SheetViewport => ({
    id: newViewportId(),
    view: v.view,
    at: { x: at.x + v.x, y: at.y + v.y },
    size: { w: v.w, h: v.h },
    scale: v.escala,
    anchorModel: viewportModelPointOfView(store.project, v.view, v.escala),
    // O desenho do detalhamento e o quadro já têm o próprio título: sem moldura e sem legenda repetida.
    ...(v.view.kind === 'armaduraDetail' ? { frame: false } : { label: { show: false } }),
  }));
  store.transaction(rotulo, () => {
    if (bloco.formato) store.exec({ type: 'updateSheet', id: sheetId, patch: { size: bloco.formato } }, rotulo);
    for (const viewport of viewports) store.exec({ type: 'addViewport', sheetId, viewport }, rotulo);
  });
  return viewports.map((v) => v.id);
}
