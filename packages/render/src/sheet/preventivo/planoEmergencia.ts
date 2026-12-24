import { portasDoNivel, rotasDoNivel, pontosDaRotaEmMetros } from '@hestia/engine';
import { disciplineOfElement, type Component, type Id, type Project, type SheetViewport, type SheetViewSource } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import type { Lang } from '../../i18n.ts';
import { levelBox } from '../../plan/molduraDoNivel.ts';
import { toPaper, viewMappingOf } from '../convert.ts';
import { viewportModelPoint } from '../anchor.ts';
import { emptyParts, type SheetPoint, type ViewportParts } from '../types.ts';
import { planPartsOf } from '../viewports.ts';
import { CINZA, larguraTexto, PAPEL, TEXTO_PEQUENO, TINTA, TRACO, TRACO_FINO, VERDE, VERMELHO } from './desenho.ts';
import { amostraDoCaminho, desenharPictograma, pincelDePapel, type TipoPictograma } from './pictogramas.ts';
import { tp, type ChaveTextoPreventivo } from './textos.ts';

/*
 * Plano de emergência de um nível como vista de prancha: a planta do nível (ou da planta de disciplina escolhida) com os
 * equipamentos trocados por pictogramas de tamanho fixo, as rotas de saída tracejadas vindas das rotas de fuga do projeto,
 * "você está aqui", ponto de encontro, saídas e uma legenda própria na lateral. Tudo em mm de papel, então tela, PDF e DXF são
 * o mesmo desenho. O cache da prancha guarda o resultado; mover a vista não recalcula nada.
 */

/** Largura da legenda (mm de papel). */
export const LEGENDA_LARGURA = 58;
const FOLGA_PLANTA_MM = 30;
const FRACAO_MAXIMA_LEGENDA = 0.38;

/**
 * Tamanho da caixa (mm de papel) do plano de emergência na escala dada: planta do nível com a folga de 30 mm mais a
 * legenda à direita, com a mesma largura que `planoEmergenciaPartsOf` reserva (58 mm ou até 38% da caixa em folhas
 * estreitas). É o mesmo cálculo da inserção e do desenho; sem geometria no nível, null.
 */
export function planoEmergenciaContentMm(p: Project, view: Extract<SheetViewSource, { kind: 'planoEmergencia' }>, scale: number): { w: number; h: number } | null {
  const box = levelBox(p, view.levelId);
  if (!box) return null;
  const mmPerM = 1000 / scale;
  const larguraPlanta = Math.max(0, box.maxX - box.minX - 1) * mmPerM;
  const alturaPlanta = Math.max(0, box.maxY - box.minY - 1) * mmPerM;
  const baseW = larguraPlanta + FOLGA_PLANTA_MM;
  const larguraComLegenda = baseW + LEGENDA_LARGURA;
  const w = 0.38 * larguraComLegenda >= LEGENDA_LARGURA ? larguraComLegenda : baseW / (1 - FRACAO_MAXIMA_LEGENDA);
  return { w, h: alturaPlanta + FOLGA_PLANTA_MM };
}
/** Lado do pictograma na planta e na legenda (mm de papel). */
const LADO = 4.4;
const ALTURA_LINHA = 7.2;

const FAMILIA_EXTINTOR = 'fam_inc_extintor_';
const FAMILIA_HIDRANTE = new Set(['fam_inc_hidrante_abrigo', 'fam_inc_hidrante_mangotinho']);
const FAMILIA_RECALQUE = 'fam_inc_hidrante_recalque';
const FAMILIA_ACIONADOR = 'fam_inc_acionador_manual';
const FAMILIA_VOCE_AQUI = 'fam_inc_voce_aqui';
const FAMILIA_ENCONTRO = 'fam_inc_ponto_encontro';

function tipoDaFamilia(familyId: string): TipoPictograma | null {
  if (familyId.startsWith(FAMILIA_EXTINTOR)) return 'extintor';
  if (FAMILIA_HIDRANTE.has(familyId)) return 'hidrante';
  if (familyId === FAMILIA_RECALQUE) return 'recalque';
  if (familyId === FAMILIA_ACIONADOR) return 'acionador';
  if (familyId === FAMILIA_VOCE_AQUI) return 'voceAqui';
  if (familyId === FAMILIA_ENCONTRO) return 'encontro';
  return null;
}

interface Marcador {
  tipo: TipoPictograma;
  pos: Vec2;
}

/** O que o nível tem de preventivo: marcadores por tipo e os equipamentos a esconder na planta (trocados por pictogramas). */
interface Coleta {
  marcadores: Marcador[];
  ocultar: Set<Id>;
}

function coletar(p: Project, levelId: Id, aquiId: Id | undefined): Coleta {
  const marcadores: Marcador[] = [];
  const ocultar = new Set<Id>();
  for (const e of Object.values(p.elements)) {
    if (e.kind !== 'component' || e.levelId !== levelId) continue;
    // O plano de emergência é a planta de fuga: nenhuma rede elétrica, nem a de alarme ou de emergência.
    if (disciplineOfElement(e, p) === 'eletrico') ocultar.add(e.id);
    if (!e.familyId.startsWith('fam_inc_')) continue;
    const c = e as Component;
    ocultar.add(c.id);
    const tipo = tipoDaFamilia(c.familyId);
    if (tipo === null) continue;
    if (tipo === 'voceAqui' && aquiId !== undefined && c.id !== aquiId) continue;
    marcadores.push({ tipo, pos: { x: c.x, y: c.y } });
  }
  return { marcadores, ocultar };
}

function anexar(dest: ViewportParts, o: ViewportParts): void {
  dest.fills.push(...o.fills);
  dest.paths.push(...o.paths);
  dest.texts.push(...o.texts);
}

/** Pictograma no ponto de papel `at`: devolve as partes já na posição. */
function pictogramaEm(tipo: TipoPictograma, at: SheetPoint, s = LADO): ViewportParts {
  const d = pincelDePapel(at.x, at.y);
  desenharPictograma(d, tipo, s);
  return d.out;
}

/** Quebra `texto` em linhas de no máximo `largura` mm de papel (por palavras). */
function quebrar(texto: string, tamanho: number, largura: number): string[] {
  const linhas: string[] = [];
  let atual = '';
  for (const palavra of texto.split(' ')) {
    const tenta = atual === '' ? palavra : `${atual} ${palavra}`;
    if (atual !== '' && larguraTexto(tenta, tamanho) > largura) {
      linhas.push(atual);
      atual = palavra;
    } else atual = tenta;
  }
  if (atual !== '') linhas.push(atual);
  return linhas;
}

/** Meio-lado do pictograma de cada marcador (mm de papel), com a folga que o texto deve guardar. */
function meiaDoMarcador(tipo: TipoPictograma): number {
  const lado = tipo === 'voceAqui' ? LADO * 1.2 : tipo === 'encontro' ? LADO * 1.6 : LADO;
  return lado / 2 + 0.8;
}

/**
 * Texto da planta (nome do ambiente) que cai sobre um marcador é empurrado para a esquerda dele, sem mexer no marcador.
 * A caixa do texto é a mesma estimativa do desenho (larguraTexto); só textos na horizontal são tratados.
 */
function afastarTextosDosMarcadores(textos: Array<{ at: SheetPoint; text: string; sizeMm: number; rotation: number; center: boolean }>, marcas: Array<{ at: SheetPoint; meia: number }>): void {
  for (const t of textos) {
    if (t.rotation !== 0) continue;
    const w = larguraTexto(t.text, t.sizeMm);
    const x0 = t.center ? t.at.x - w / 2 : t.at.x;
    const x1 = x0 + w;
    const y0 = t.at.y;
    const y1 = t.at.y + t.sizeMm;
    for (const m of marcas) {
      if (x1 < m.at.x - m.meia || x0 > m.at.x + m.meia || y1 < m.at.y - m.meia || y0 > m.at.y + m.meia) continue;
      // à esquerda do marcador, na mesma altura: a rota de saída sai do marcador para a direita e para baixo
      const fimX = m.at.x - m.meia - 0.6;
      t.at = { x: t.center ? fimX - w / 2 : fimX - w, y: t.at.y };
      break;
    }
  }
}

/** Rótulo com fundo branco junto de um ponto de papel (para "você está aqui" e "ponto de encontro"). */
function etiqueta(out: ViewportParts, at: SheetPoint, texto: string, cor: string, abaixo: boolean): void {
  const tam = 2.3;
  const w = larguraTexto(texto, tam) + 2;
  const x = at.x - w / 2;
  const y = abaixo ? at.y - LADO * 0.95 - tam - 1.6 : at.y + LADO * 0.8;
  const cantos = [{ x, y }, { x: x + w, y }, { x: x + w, y: y + tam + 1.4 }, { x, y: y + tam + 1.4 }];
  out.fills.push({ polygons: [[cantos]], color: PAPEL });
  out.paths.push({ pts: cantos, closed: true, widthMm: TRACO_FINO, color: cor });
  out.texts.push({ at: { x: x + 1, y: y + 0.8 }, text: texto, sizeMm: tam, rotation: 0, center: false, color: cor });
}

/** Caminho de saída: traço tracejado verde (com contorno branco por baixo) e ponta de seta no último trecho. */
function caminho(out: ViewportParts, pts: SheetPoint[]): void {
  if (pts.length < 2) return;
  out.paths.push({ pts, closed: false, widthMm: 1.1, color: PAPEL });
  out.paths.push({ pts, closed: false, widthMm: 0.55, color: VERDE, dashMm: [2.4, 1.2] });
  const b = pts[pts.length - 1]!;
  const a = pts[pts.length - 2]!;
  const c = Math.hypot(b.x - a.x, b.y - a.y);
  if (c < 1e-6) return;
  const ux = (b.x - a.x) / c;
  const uy = (b.y - a.y) / c;
  const comp = 2.6;
  const larg = 1.1;
  const ponta = [b, { x: b.x - ux * comp - uy * larg, y: b.y - uy * comp + ux * larg }, { x: b.x - ux * comp + uy * larg, y: b.y - uy * comp - ux * larg }];
  out.fills.push({ polygons: [[ponta]], color: VERDE });
}

interface ItemLegenda {
  tipo: TipoPictograma | 'caminho';
  chave: ChaveTextoPreventivo;
  quantidade: number | null;
}

/** Legenda própria na lateral direita da caixa: só o que aparece na planta. */
function legendaParts(out: ViewportParts, vp: SheetViewport, largura: number, itens: readonly ItemLegenda[], lang: Lang): void {
  const x0 = vp.at.x + vp.size.w - largura;
  const yTopo = vp.at.y + vp.size.h - 2;
  const yFimMax = vp.at.y + 2;
  const nota = quebrar(tp(lang, 'pe_nota'), TEXTO_PEQUENO, largura - 6);
  const larguraTextoLinha = largura - 14;
  // linhas que cabem (o resto é cortado, nunca sai da caixa)
  const linhasItens: Array<{ it: ItemLegenda; linhas: string[]; altura: number }> = [];
  let usado = 10.5;
  for (const it of itens) {
    const nome = tp(lang, it.chave) + (it.quantidade === null ? '' : ` (${it.quantidade})`);
    const linhas = quebrar(nome, 2.1, larguraTextoLinha);
    const altura = Math.max(ALTURA_LINHA, linhas.length * 2.9 + 2.6);
    if (yTopo - usado - altura - nota.length * 2.4 - 4 < yFimMax) break;
    linhasItens.push({ it, linhas, altura });
    usado += altura;
  }
  const yFim = yTopo - usado - nota.length * 2.4 - 3;
  out.paths.push({ pts: [{ x: x0, y: yFim }, { x: x0 + largura - 1, y: yFim }, { x: x0 + largura - 1, y: yTopo }, { x: x0, y: yTopo }], closed: true, widthMm: TRACO, color: TINTA });
  out.texts.push({ at: { x: x0 + 3, y: yTopo - 5 }, text: tp(lang, 'pe_legenda'), sizeMm: 3, rotation: 0, center: false, color: TINTA });
  out.paths.push({ pts: [{ x: x0, y: yTopo - 7.5 }, { x: x0 + largura - 1, y: yTopo - 7.5 }], closed: false, widthMm: TRACO_FINO, color: CINZA });
  let y = yTopo - 7.5;
  for (const { it, linhas, altura } of linhasItens) {
    const yc = y - altura / 2;
    if (it.tipo === 'caminho') {
      const d = pincelDePapel(x0 + 7, yc);
      amostraDoCaminho(d, 9);
      anexar(out, d.out);
    } else anexar(out, pictogramaEm(it.tipo, { x: x0 + 7, y: yc }));
    linhas.forEach((l, i) => out.texts.push({ at: { x: x0 + 13, y: yc + ((linhas.length - 1) / 2 - i) * 2.9 - 0.7 }, text: l, sizeMm: 2.1, rotation: 0, center: false, color: TINTA }));
    y -= altura;
  }
  nota.forEach((l, i) => out.texts.push({ at: { x: x0 + 3, y: yFim + 2 + (nota.length - 1 - i) * 2.4 }, text: l, sizeMm: TEXTO_PEQUENO, rotation: 0, center: false, color: CINZA }));
}

/** Plano de emergência na caixa da vista: planta, pictogramas, caminhos de saída e legenda. */
export function planoEmergenciaPartsOf(p: Project, vp: SheetViewport, lang: Lang = 'pt'): ViewportParts {
  if (vp.view.kind !== 'planoEmergencia') return emptyParts();
  const { levelId, planId } = vp.view;
  const aquiId = vp.view.aquiId !== undefined && p.elements[vp.view.aquiId] !== undefined ? vp.view.aquiId : undefined;
  if (!p.levels.some((l) => l.id === levelId)) return emptyParts();
  const legenda = Math.min(LEGENDA_LARGURA, vp.size.w * FRACAO_MAXIMA_LEGENDA);
  const vpPlano: SheetViewport = {
    ...vp,
    size: { w: vp.size.w - legenda, h: vp.size.h },
    ...(vp.anchor ? { anchor: { x: vp.anchor.x - legenda / 2, y: vp.anchor.y } } : {}),
  };
  const coleta = coletar(p, levelId, aquiId);
  const out = emptyParts();
  const planta = planPartsOf(p, levelId, vpPlano, lang, planId, coleta.ocultar, { semLoteEMarcas: true, exibirNomesAmbientes: true, semMarcasSecao: true });

  const paraPapel = toPaper(vpPlano, viewMappingOf(vpPlano, viewportModelPoint(p, vpPlano, () => {
    const caixa = levelBox(p, levelId);
    return caixa ? { x: (caixa.minX + caixa.maxX) / 2, y: (caixa.minY + caixa.maxY) / 2 } : { x: 0, y: 0 };
  })));
  // nomes de ambiente da planta saem por baixo dos marcadores que caem em cima deles
  afastarTextosDosMarcadores(planta.texts, coleta.marcadores.map((m) => ({ at: paraPapel(m.pos), meia: meiaDoMarcador(m.tipo) })));
  anexar(out, planta);

  // caminhos de saída (rotas de fuga do nível) e as saídas que elas marcam
  const rotas = rotasDoNivel(p, levelId);
  for (const r of rotas) caminho(out, pontosDaRotaEmMetros(r).map(paraPapel));
  const saidas = new Set(rotas.flatMap((r) => (r.saidaId === undefined ? [] : [r.saidaId])));
  let nSaidas = 0;
  if (saidas.size > 0) {
    for (const porta of portasDoNivel(p, levelId)) {
      if (!saidas.has(porta.id)) continue;
      nSaidas++;
      anexar(out, pictogramaEm('saida', paraPapel(porta.centro)));
    }
  }

  // pictogramas dos equipamentos e marcadores
  const contagem = new Map<TipoPictograma, number>();
  for (const m of coleta.marcadores) {
    const at = paraPapel(m.pos);
    contagem.set(m.tipo, (contagem.get(m.tipo) ?? 0) + 1);
    if (m.tipo === 'voceAqui') {
      anexar(out, pictogramaEm('voceAqui', at, LADO * 1.2));
      etiqueta(out, at, tp(lang, 'pe_voce'), VERMELHO, false);
    } else if (m.tipo === 'encontro') {
      anexar(out, pictogramaEm('encontro', at, LADO * 1.6));
      etiqueta(out, at, tp(lang, 'pe_encontro'), VERDE, true);
    } else anexar(out, pictogramaEm(m.tipo, at));
  }

  const itens: ItemLegenda[] = [];
  if (rotas.length > 0) itens.push({ tipo: 'caminho', chave: 'pe_caminho', quantidade: null });
  if (nSaidas > 0) itens.push({ tipo: 'saida', chave: 'pe_saida', quantidade: nSaidas });
  const linhasDaLegenda: Array<[TipoPictograma, ChaveTextoPreventivo]> = [
    ['voceAqui', 'pe_voce_legenda'],
    ['encontro', 'pe_encontro_legenda'],
    ['extintor', 'pe_extintor'],
    ['hidrante', 'pe_hidrante'],
    ['recalque', 'pe_recalque'],
    ['acionador', 'pe_acionador'],
  ];
  for (const [tipo, chave] of linhasDaLegenda) {
    const n = contagem.get(tipo);
    if (n) itens.push({ tipo, chave, quantidade: tipo === 'voceAqui' || tipo === 'encontro' ? null : n });
  }
  legendaParts(out, vp, legenda, itens, lang);
  return out;
}
