/**
 * Pranchas de detalhamento automáticas: uma folha por tipo e pavimento ("Fundação", "Pilares – Térreo"...), com as
 * mesmas composições da aba de detalhamento (peças iguais num desenho só, tabela de ferros de cada peça) e o resumo de
 * aço no canto superior direito. Nas lajes, a planta de armação do pavimento. O que já está numa prancha não é
 * repetido; tudo num único passo de desfazer.
 */
import {
  isElementoEstrutural,
  isColumn,
  isSlab,
  isStair,
  newViewportId,
  projectSheets,
  temArmaduraDefinida,
  type ElementoEstrutural,
  type Id,
  type Project,
  type ProjectStore,
  type SheetViewSource,
  type Stair,
  projetoComRampas,
} from '@hestia/model';
import {
  compararMarcas,
  DESENHO_GANCHOS_GERAIS,
  desenhosDaVista,
  detalharArmacaoDoNivel,
  gruposDePecasIguais,
  marcaDeTitulo,
  nivelEfetivoDaLaje,
  pilhaDoPilar,
  scheduleTableSizeMm,
  tamanhoDaVista,
  viewportModelPoint,
  type Lang,
} from '@hestia/render';
import { t, useI18n } from './i18n.ts';
import { vistaDeTabelaDistribuivel } from './distribuicaoVistasPrancha.ts';
import {
  aplicarColocacao,
  categoriaDePrancha,
  nomeDaPrancha,
  planejarColocacao,
  elementosComVistasColocadas,
  vistaDoBloco,
  vistasColocadas,
  vistasDaComposicao,
  type CategoriaDePrancha,
  type PlanoDeColocacao,
  type VistaDeComposicao,
} from './pranchaComposicao.ts';

export interface OpcoesPranchaDetalhamento {
  /** Ids dos elementos escolhidos; ausente = todos os elementos com armadura. */
  ids?: readonly Id[];
  /** Data do carimbo (testes); ausente = hoje. */
  today?: Date;
}

export interface ResultadoPranchaDetalhamento {
  sheetId: Id;
  /** Vistas acrescentadas (0 = tudo o que foi pedido já estava nas pranchas). */
  viewports: number;
  elementos: number;
  /** Desenhos distintos (peças iguais contam uma vez). */
  grupos: number;
  /** Todas as folhas que receberam vistas (a primeira é `sheetId`). */
  sheetIds: Id[];
}

interface Folha {
  categoria: CategoriaDePrancha;
  levelId: Id;
  /** Peças escolhidas (todas, para o resumo de aço). */
  ids: Id[];
  /** Representantes dos grupos de peças iguais, em ordem natural. */
  representantes: Id[];
}

const ORDEM: readonly CategoriaDePrancha[] = ['fundacao', 'pilar', 'viga', 'laje', 'escada', 'rampa'];

const temFerro = (p: Project, e: ElementoEstrutural | Stair): boolean => isSlab(e) || isStair(e) || temArmaduraDefinida(p, e as ElementoEstrutural);

/** Peças escolhidas separadas por folha, na ordem do projeto executivo: fundação e depois cada pavimento. */
function folhasDoPedido(p: Project, ids: readonly Id[], colocados: ReadonlySet<Id>): Folha[] {
  p = projetoComRampas(p);
  const iguais = gruposDePecasIguais(p);
  const folhas = new Map<string, Folha>();
  for (const id of new Set(ids)) {
    const e = p.elements[id];
    if (!e || (!isElementoEstrutural(e) && !isStair(e)) || !temFerro(p, e)) continue;
    const idsDoGrupo = iguais.porId.get(id)?.ids ?? [id];
    const rep = idsDoGrupo.find((x) => colocados.has(x)) ?? idsDoGrupo[0]!;
    const peca = p.elements[rep] as ElementoEstrutural | Stair;
    const categoria = categoriaDePrancha(peca);
    const levelId = isSlab(peca) ? nivelEfetivoDaLaje(p, peca) : (peca as { levelId: Id }).levelId;
    const chave = categoria === 'fundacao' ? categoria : `${categoria}|${levelId}`;
    let folha = folhas.get(chave);
    if (!folha) {
      folha = { categoria, levelId, ids: [], representantes: [] };
      folhas.set(chave, folha);
    }
    folha.ids.push(id);
    if (!folha.representantes.includes(rep)) folha.representantes.push(rep);
  }
  const cota = new Map(p.levels.map((n) => [n.id, n.elevation]));
  const lance = (id: Id): number => {
    const e = p.elements[id]!;
    return isColumn(e) ? pilhaDoPilar(p, e).findIndex((l) => l.coluna.id === id) : 0;
  };
  for (const f of folhas.values()) {
    f.representantes.sort((a, b) =>
      compararMarcas(marcaDeTitulo(p, p.elements[a] as ElementoEstrutural | Stair), marcaDeTitulo(p, p.elements[b] as ElementoEstrutural | Stair)) || lance(a) - lance(b));
  }
  return [...folhas.values()].sort((a, b) =>
    ORDEM.indexOf(a.categoria) - ORDEM.indexOf(b.categoria) || (cota.get(a.levelId) ?? 0) - (cota.get(b.levelId) ?? 0));
}

/**
 * Desenhos da folha sem repetição: um detalhe de ganchos (com todas as bitolas) e uma tabela de simbologia, junto ao
 * carimbo, no lugar dos de cada peça; a tabela de pesos de cada peça sai porque a folha leva o resumo de aço.
 */
function semRepetidos(p: Project, itens: readonly VistaDeComposicao[], ancora: Id, lang: Lang): VistaDeComposicao[] {
  const proprios = itens.filter((i) => i.comum === undefined && !i.vista.id.includes(':resumo'));
  const legendas: VistaDeComposicao[] = [];
  const legenda = (item: VistaDeComposicao): void => {
    const { elemento: _peca, ...vista } = item.vista;
    legendas.push({ ...item, vista: { ...vista, tipo: 'legenda' } });
  };
  if (itens.some((i) => i.comum?.startsWith('ganchos:'))) {
    const fonte = { elementId: ancora, desenho: DESENHO_GANCHOS_GERAIS };
    const size = tamanhoDaVista(p, fonte, lang);
    const escala = desenhosDaVista(p, fonte, lang)[0]?.escala ?? 5;
    if (size) legenda(vistaDoBloco(ancora, DESENHO_GANCHOS_GERAIS, size.w, size.h, escala));
  }
  const simbologia = itens.find((i) => i.comum?.startsWith('simbologia:'));
  if (simbologia) legenda(simbologia);
  return [...legendas, ...proprios];
}

/** Vistas de uma folha: nas lajes, a planta de armação do pavimento e depois as tabelas de cada laje. */
function vistasDaFolha(p: Project, f: Folha, lang: Lang): VistaDeComposicao[] {
  // A forma de barra reta (só uma linha com o comprimento) repete a tabela de ferros: fica fora da folha automática.
  const itens = semRepetidos(p, f.representantes.flatMap((id) => vistasDaComposicao(p, id, lang)), f.representantes[0]!, lang)
    .filter((i) => !i.formaReta);
  if (f.categoria !== 'laje' || itens.length === 0) return itens;
  const ancora = f.representantes[0]!;
  const ordem = (id: string): number => (id.startsWith('nivel-positiva') ? 0 : id.startsWith('nivel-negativa') || id.startsWith('nivel-forma') ? 1 : id.startsWith('nivel-corte') ? 2 : 3);
  const desenhosDoNivel = [...(detalharArmacaoDoNivel(p, f.levelId, { lang, perfil: 'cor', nivelEfetivo: true })?.desenhos ?? [])].sort((a, b) => ordem(a.id) - ordem(b.id));
  const planta = desenhosDoNivel.flatMap((d) => {
    const size = tamanhoDaVista(p, { elementId: ancora, desenho: d.id }, lang);
    if (!size) return [];
    const item = vistaDoBloco(ancora, d.id, size.w, size.h, d.escala);
    // As plantas do pavimento são um bloco próprio (não se juntam às tabelas da primeira laje).
    // Cada planta começa o seu bloco (as duas no alto da folha); as formas dobradas, todas de barras superiores, vão com a
    // negativa, e os cortes ficam à parte para não empurrar uma das plantas para baixo.
    const bloco = d.id.startsWith('nivel-negativa') || d.id.startsWith('nivel-forma') ? ':neg' : d.id.startsWith('nivel-corte') ? ':corte' : '';
    return [{ ...item, vista: { ...item.vista, elemento: `nivel:${f.levelId}${bloco}` } }];
  });
  // A folha automática da laje leva as plantas do pavimento, os cortes das situações especiais e a tabela do nível;
  // plantas, cortes comuns e tabelas de cada peça continuam na janela de detalhamento para o usuário colocar.
  const uteis = itens.filter((i) => {
    const desenho = i.vista.id.slice(i.vista.id.indexOf(':') + 1);
    // As formas dobradas vêm do pavimento (uma por forma), não de cada laje.
    if (desenho.startsWith('planta') || desenho.startsWith('corte') || desenho.startsWith('secao') || desenho.startsWith('forma')) return false;
    if (desenho.startsWith('tabela') || desenho.startsWith('resumo')) return false;
    if (desenho.includes('continuidade')) return false;
    return i.vista.tipo !== 'planta';
  });
  if (planta.length === 0) return uteis;
  return [...planta, ...uteis];
}

function semLegendaNoResumo(store: ProjectStore, r: { sheetIds: readonly Id[]; viewportIds: readonly Id[] }, rotulo: string): void {
  for (const sheet of projectSheets(store.project).filter((s) => r.sheetIds.includes(s.id))) {
    for (const v of sheet.viewports) {
      if (!r.viewportIds.includes(v.id) || v.view.kind !== 'scheduleTable' || v.view.table !== 'resumoAco') continue;
      store.exec({ type: 'updateViewport', sheetId: sheet.id, id: v.id, patch: { label: { ...v.label, show: false } } }, rotulo);
    }
  }
}

/** Cria as pranchas de detalhamento (um passo de desfazer). Lança Error no idioma ativo se não houver elemento ou lugar. */
export function criarPranchaDetalhamento(store: ProjectStore, opts: OpcoesPranchaDetalhamento = {}): ResultadoPranchaDetalhamento {
  const lang = useI18n.getState().lang;
  const p = projetoComRampas(store.project);
  const ids = opts.ids ?? Object.values(p.elements).filter((e) => isElementoEstrutural(e) || isStair(e)).map((e) => e.id);
  const colocadas = vistasColocadas(p);
  const colocados = elementosComVistasColocadas(colocadas);
  interface Pendencia {
    plano: PlanoDeColocacao;
    /** Resumo de aço já existente numa folha de mesmo nome: passa a somar as peças novas. */
    resumo?: { sheetId: Id; viewportId: Id; elementoIds: Id[] };
  }
  const pendencias: Pendencia[] = [];
  const elementos = new Set<Id>();
  const desenhos = new Set<Id>();
  let jaColocada: Id | undefined;
  for (const f of folhasDoPedido(p, ids, colocados)) {
    const todas = vistasDaFolha(p, f, lang);
    if (todas.length === 0) continue;
    for (const id of f.ids) elementos.add(id);
    for (const id of f.representantes) desenhos.add(id);
    const faltam = todas.filter((i) => !colocadas.has(i.vista.id));
    if (faltam.length === 0) {
      jaColocada ??= colocadas.get(todas[0]!.vista.id)!.sheetId;
      continue;
    }
    const nome = nomeDaPrancha(p, f.categoria, f.levelId, lang);
    const existente = projectSheets(p)
      .filter((s) => s.name === nome)
      .flatMap((s) => s.viewports.map((v) => ({ sheetId: s.id, viewport: v })))
      .find((x) => x.viewport.view.kind === 'scheduleTable' && x.viewport.view.table === 'resumoAco');
    const itens = [...faltam];
    let resumo: Pendencia['resumo'];
    if (existente && existente.viewport.view.kind === 'scheduleTable') {
      resumo = { sheetId: existente.sheetId, viewportId: existente.viewport.id, elementoIds: [...new Set([...(existente.viewport.view.elementoIds ?? []), ...f.ids])] };
    } else {
      const view: SheetViewSource = { kind: 'scheduleTable', table: 'resumoAco', elementoIds: [...f.ids] };
      // O resumo entra primeiro: fica no canto superior direito.
      itens.unshift({ view, vista: vistaDeTabelaDistribuivel(scheduleTableSizeMm(p, view, lang), `resumo:${newViewportId()}`) });
    }
    const plano = planejarColocacao(p, itens, { nome, reduzir: true, alinharLinhas: f.categoria === 'pilar', ...(opts.today ? { today: opts.today } : {}) });
    if (!plano) throw new Error(t(lang, 'dph_err_no_space'));
    pendencias.push({ plano, ...(resumo ? { resumo } : {}) });
  }
  if (elementos.size === 0) throw new Error(t(lang, 'dph_err_none'));

  const sheetIds: Id[] = [];
  let viewports = 0;
  if (pendencias.length > 0) {
    const rotulo = t(lang, 'dph_undo_create');
    store.transaction(rotulo, () => {
      for (const { plano, resumo } of pendencias) {
        if (resumo) {
          const vp = projectSheets(store.project).find((s) => s.id === resumo.sheetId)?.viewports.find((v) => v.id === resumo.viewportId);
          if (vp && vp.view.kind === 'scheduleTable') {
            store.exec(
              {
                type: 'updateViewport',
                sheetId: resumo.sheetId,
                id: resumo.viewportId,
                patch: {
                  view: { ...vp.view, elementoIds: resumo.elementoIds },
                  ...(vp.anchorModel ? {} : { anchorModel: viewportModelPoint(store.project, vp) }),
                },
              },
              rotulo,
            );
          }
        }
        const r = aplicarColocacao(store, plano, rotulo);
        sheetIds.push(...r.sheetIds.filter((id) => !sheetIds.includes(id)));
        viewports += r.viewportIds.length;
        // O quadro de aço já tem o próprio título: a legenda da vista o repetiria embaixo.
        semLegendaNoResumo(store, r, rotulo);
      }
    });
  }
  return {
    sheetId: sheetIds[0] ?? jaColocada!,
    viewports,
    elementos: elementos.size,
    grupos: desenhos.size,
    sheetIds,
  };
}
