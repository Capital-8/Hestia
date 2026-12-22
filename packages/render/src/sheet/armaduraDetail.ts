import {
  kindDoSeletorDetalheArmadura,
  partesDoDetalheArmadura,
  resolverElementoDetalheArmadura,
  viewportAnchor,
  type ArmaduraDetailPart,
  type Project,
  type SheetViewport,
  type SheetViewSource,
} from '@hestia/model';
import { t, type Lang } from '../i18n.ts';
import { emptyParts, type SheetPath, type SheetText, type ViewportParts } from './types.ts';
import { INK, type DesenhoDetalhe, type PontoDetalhe } from './armaduraDetailComum.ts';
import { ESTILO_DESENHO_DETALHAMENTO } from '../detalhamento/estilo.ts';
import { desenhoDoElemento } from './armaduraDetailElementos.ts';
import { partesDaVista, tamanhoDaVista } from '../detalhamento/composicaoPrancha.ts';

/*
 * Detalhe de armadura na prancha (apresentação, sem cálculo nem verificação): desenha o concreto do elemento e as
 * barras que o usuário montou, nas escalas de convenção (viga 1:50 + corte 1:25, pilar seção 1:20 + elevação 1:35,
 * sapata/bloco/estaca 1:25), com as chamadas das posições N. A geometria é em metros no referencial da vista e vira
 * mm de papel pela escala do viewport; o desenho usa as mesmas listas da prancha (tela, PDF e DXF iguais).
 */

export type ArmaduraDetailSource = Extract<SheetViewSource, { kind: 'armaduraDetail' }>;

const PAD_MM = 5;
const FORMA_GAP_MM = 2;
const CALLOUT_MM = 3.1;
const CHAMADA_FONT_MM = ESTILO_DESENHO_DETALHAMENTO.texto.notaMm;
const TRACO_CONTORNO_MM = 0.18;
const TRACO_ESTRIBO_MM = 0.32;
const TRACO_BARRA_MM = 0.45;
const DIAMETRO_MIN_DOT_MM = 0.9;

const fonte = (lang: Lang, part: ArmaduraDetailPart): string =>
  t(lang, part === 'elevation' ? 'rn_arm_detail_elevation' : part === 'section' ? 'rn_arm_detail_section' : 'rn_arm_detail_plan');

const cacheDesenho = new WeakMap<Project, Map<string, DesenhoDetalhe | null>>();

function desenhoDe(p: Project, view: ArmaduraDetailSource, scale: number): DesenhoDetalhe | null {
  const el = resolverElementoDetalheArmadura(p, view);
  if (!el) return null;
  const kind = kindDoSeletorDetalheArmadura(p, view);
  if (!kind) return null;
  const part = view.part ?? partesDoDetalheArmadura(kind)[0]?.part ?? 'section';
  const chave = `${el.id}|${kind}|${part}|${scale}`;
  let mapa = cacheDesenho.get(p);
  if (!mapa) {
    mapa = new Map();
    cacheDesenho.set(p, mapa);
  }
  if (mapa.has(chave)) return mapa.get(chave) ?? null;
  const des = desenhoDoElemento(p, el, part, scale);
  mapa.set(chave, des);
  return des;
}

function larguraChamadaMm(texto: string): number {
  return texto.length * CHAMADA_FONT_MM * 0.62;
}

function medidasMm(p: Project, view: ArmaduraDetailSource, scale: number): {
  desenho: DesenhoDetalhe;
  w: number;
  h: number;
  desenhoW: number;
  desenhoH: number;
  chamadasH: number;
  chamadasW: number;
  k: number;
} | null {
  const desenho = desenhoDe(p, view, scale);
  if (!desenho) return null;
  const k = 1000 / (Number.isFinite(scale) && scale > 0 ? scale : 25);
  const desenhoW = Math.max(6, (desenho.caixa.maxX - desenho.caixa.minX) * k);
  const desenhoH = Math.max(6, (desenho.caixa.maxY - desenho.caixa.minY) * k);
  const chamadasW = Math.max(0, ...desenho.chamadas.map(larguraChamadaMm)) + 2;
  const chamadasH = desenho.chamadas.length > 0 ? 2 + desenho.chamadas.length * CALLOUT_MM : 0;
  const w = Math.max(desenhoW, chamadasW) + 2 * PAD_MM;
  const h = desenhoH + (chamadasH > 0 ? FORMA_GAP_MM + chamadasH : 0) + 2 * PAD_MM;
  return { desenho, w, h, desenhoW, desenhoH, chamadasH, chamadasW, k };
}

/** Tamanho (mm de papel) do detalhe na escala dada. */
export function armaduraDetailContentMm(p: Project, view: ArmaduraDetailSource, scale: number): { w: number; h: number } {
  if (view.desenho !== undefined) return tamanhoDaVista(p, view, p.lang ?? 'pt') ?? { w: 60, h: 40 };
  const m = medidasMm(p, view, scale);
  if (!m) return { w: 60, h: 40 };
  return { w: m.w, h: m.h };
}

/** Nome da parte/vista para a legenda (Elevação, Corte, Planta) no idioma pedido. */
export function nomeDaParteDetalheArmadura(lang: Lang, part: ArmaduraDetailPart): string {
  return fonte(lang, part);
}

/** Nome curto do elemento/marca do detalhe, para a legenda: marca, senão `mark`, senão o id. */
export function nomeDoElementoDetalheArmadura(p: Project, view: ArmaduraDetailSource): string {
  const el = resolverElementoDetalheArmadura(p, view);
  if (!el) return '';
  const marca = typeof el.marca === 'string' ? el.marca.trim() : '';
  if (marca) return marca;
  const mark = typeof (el as { mark?: unknown }).mark === 'string' ? (el as { mark: string }).mark.trim() : '';
  return mark || el.id;
}

/** Desenho do detalhe na caixa da vista, em mm de papel (mesmas listas da prancha para tela, PDF e DXF). */
export function armaduraDetailPartsOf(p: Project, vp: SheetViewport, lang: Lang = 'pt'): ViewportParts {
  if (vp.view.kind !== 'armaduraDetail') return emptyParts();
  const view = vp.view;
  if (view.desenho !== undefined) {
    const partes = partesDaVista(p, view, lang, viewportAnchor(vp));
    if (partes) return partes;
  }
  const m = view.desenho !== undefined ? null : medidasMm(p, view, vp.scale);
  const out = emptyParts();
  if (!m) {
    const a = viewportAnchor(vp);
    out.texts.push({ at: { x: a.x, y: a.y }, text: t(lang, 'rn_arm_detail_missing'), sizeMm: 2.5, rotation: 0, center: true, color: INK });
    return out;
  }
  const anchor = viewportAnchor(vp);
  const { desenho, w: totalW, h: totalH, desenhoH, chamadasH, k } = m;
  const left = anchor.x - totalW / 2;
  const bottom = anchor.y - totalH / 2;
  // Desenho acima (centrado) e chamadas embaixo, dentro da caixa.
  const drawCx = anchor.x;
  const drawBottom = bottom + 2 * PAD_MM + (chamadasH > 0 ? chamadasH + FORMA_GAP_MM : 0);
  const drawCy = drawBottom + desenhoH / 2;
  const cxModel = (desenho.caixa.minX + desenho.caixa.maxX) / 2;
  const cyModel = (desenho.caixa.minY + desenho.caixa.maxY) / 2;
  const toPaper = (q: PontoDetalhe): { x: number; y: number } => ({
    x: drawCx + (q.x - cxModel) * k,
    y: drawCy + (q.y - cyModel) * k,
  });

  const paths: SheetPath[] = [];
  for (const contorno of desenho.contornos) {
    if (contorno.length < 2) continue;
    paths.push({ pts: contorno.map(toPaper), closed: contorno.length >= 3, widthMm: TRACO_CONTORNO_MM, color: INK });
  }
  for (const prim of desenho.primitivas) {
    if (prim.tipo === 'dot') {
      const c = toPaper({ x: prim.x, y: prim.y });
      const r = Math.max(DIAMETRO_MIN_DOT_MM / 2, prim.bitolaMm / (2 * (Number.isFinite(vp.scale) && vp.scale > 0 ? vp.scale : 25)));
      const ring = Array.from({ length: 12 }, (_, i) => {
        const ang = (2 * Math.PI * i) / 12;
        return { x: c.x + r * Math.cos(ang), y: c.y + r * Math.sin(ang) };
      });
      out.fills.push({ polygons: [[ring]], color: prim.cor });
      // Contorno fechado do ponto: garante o círculo no DXF (que não leva preenchimentos).
      out.paths.push({ pts: ring, closed: true, widthMm: 0.12, color: prim.cor });
      continue;
    }
    if (prim.pontos.length < 2) continue;
    const ehEstribo = prim.papel === 'estribo' || prim.papel === 'estriboVertical';
    paths.push({
      pts: prim.pontos.map(toPaper),
      closed: prim.fechada,
      widthMm: prim.neutro ? TRACO_CONTORNO_MM : ehEstribo ? TRACO_ESTRIBO_MM : TRACO_BARRA_MM,
      color: prim.cor,
    });
  }

  const texts: SheetText[] = [];
  if (desenho.chamadas.length > 0) {
    let y = bottom + 2 * PAD_MM + desenho.chamadas.length * CALLOUT_MM - 1;
    for (const chamada of desenho.chamadas) {
      texts.push({ at: { x: left + 2, y }, text: chamada, sizeMm: CHAMADA_FONT_MM, rotation: 0, center: false, color: INK });
      y -= CALLOUT_MM;
    }
  }
  return { fills: out.fills, paths, texts };
}
