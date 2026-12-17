import { plantasDoProjeto } from '@hestia/engine';
import { isEspalhamento, isTrepadeira, isWall, type Id, type Project } from '@hestia/model';
import type { StrokeOp } from './types.ts';
import type { FloorOps } from './floors.ts';
import type { PlanTheme } from './types.ts';
import { espessuraDeCorte, espessuraDeProjecao, type PlanPaint } from './style.ts';
import { obterEspecieVegetacao } from '../vegetacao/catalogo.ts';
import { simboloPlanta } from './vegetacaoSimbolo.ts';

/** Acima disto, o espalhamento desenha só o contorno da área (milhares de símbolos não ajudam a leitura nem o quadro). */
const LIMITE_SIMBOLOS = 2500;

/**
 * Vegetação em planta: um símbolo por planta (copa com o diâmetro real, tronco, folhas de palmeira, vaso), por espécie.
 * A espessura segue a tabela de penas da categoria `vegetacao`; a cor é a da espécie, salvo cor da categoria.
 */
export function vegetacaoOps(p: Project, levelId: Id, hidden: ReadonlySet<Id> | undefined, _theme: PlanTheme, dark: boolean, paint: PlanPaint, scale = 100): FloorOps {
  const out: FloorOps = { fills: [], strokes: [], labels: [] };
  if (!paint.visible) return out;
  const corte = espessuraDeCorte(paint);
  const projecao = espessuraDeProjecao(paint);
  void dark;
  const todas = plantasDoProjeto(p, levelId, hidden);
  const desenhar = todas.length <= LIMITE_SIMBOLOS;
  if (desenhar) {
    for (const q of todas) {
      const sp = obterEspecieVegetacao(q.especieId);
      const g = simboloPlanta(sp.simbolo2d, q.at, q.copa, q.giro, q.semente);
      const cor = paint.color ?? sp.corSimbolo2d;
      for (const a of g.aneis) {
        out.strokes.push({ pts: a, closed: true, ...corte, color: cor, alpha: 1 });
      }
      if (g.aneis[0]) out.fills.push({ polygons: [[g.aneis[0]]], color: cor, alpha: Math.max(0.12, paint.alpha * 0.22) });
      for (const t of g.tracos) out.strokes.push({ pts: t, closed: false, ...projecao, color: cor, alpha: 0.9 });
    }
  }
  // Contorno da área dos espalhamentos: região e cerca desenham a linha; a pincelada, o traço central.
  for (const e of Object.values(p.elements)) {
    if (!isEspalhamento(e) || e.levelId !== levelId || hidden?.has(e.id)) continue;
    const sp = obterEspecieVegetacao(e.mistura[0]?.especieId ?? '');
    const cor = paint.color ?? sp.corSimbolo2d;
    if (e.forma === 'regiao') out.strokes.push({ pts: e.tracado, closed: true, ...projecao, color: cor, alpha: 0.6, dash: [6, 4] });
    else if (e.tracado.length > 1 && (!desenhar || e.forma === 'cerca')) out.strokes.push({ pts: e.tracado, closed: false, ...projecao, color: cor, alpha: 0.6, dash: [6, 4] });
  }
  // Trepadeira: faixa da face coberta, junto à parede, em traço tracejado da espécie.
  for (const t of Object.values(p.elements)) {
    if (!isTrepadeira(t) || t.levelId !== levelId || hidden?.has(t.id)) continue;
    const w = p.elements[t.hostId];
    if (!isWall(w)) continue;
    const sp = obterEspecieVegetacao(t.especieId);
    const dx = w.b.x - w.a.x;
    const dy = w.b.y - w.a.y;
    const l = Math.hypot(dx, dy) || 1;
    const lado = t.face === 'a' ? 1 : -1;
    const tipo = p.wallTypes[w.typeId];
    const meia = tipo ? tipo.layers.reduce((s, c) => s + c.thickness, 0) / 2 : 0.1;
    const nx = (-dy / l) * lado * (meia + t.espessura / 2);
    const ny = (dx / l) * lado * (meia + t.espessura / 2);
    const a = { x: w.a.x + dx * t.de + nx, y: w.a.y + dy * t.de + ny };
    const b = { x: w.a.x + dx * t.ate + nx, y: w.a.y + dy * t.ate + ny };
    out.strokes.push({ pts: [a, b], closed: false, ...corte, color: paint.color ?? sp.corSimbolo2d, alpha: 0.95, dash: [3, 2] });
    out.labels.push({ at: { x: (a.x + b.x) / 2 + nx, y: (a.y + b.y) / 2 + ny }, text: t.mark || sp.id.replace(/_/g, ' '), color: paint.color ?? sp.corSimbolo2d, fontPx: 8 * (scale / 100), center: true });
  }
  return out;
}

/** Realce de seleção/hover da vegetação: contorno da copa reforçado. */
export function vegetacaoSelectionOps(p: Project, levelId: Id, selection: readonly Id[], hover: Id | null, theme: PlanTheme, hidden?: ReadonlySet<Id>): StrokeOp[] {
  const ids = new Set<Id>([...selection, ...(hover ? [hover] : [])]);
  if (ids.size === 0) return [];
  const out: StrokeOp[] = [];
  for (const q of plantasDoProjeto(p, levelId, hidden)) {
    const dono = q.origem === 'espalhamento' ? q.id.split('#')[0]! : q.id;
    if (!ids.has(dono)) continue;
    const g = simboloPlanta(obterEspecieVegetacao(q.especieId).simbolo2d, q.at, q.copa, q.giro, q.semente);
    for (const a of g.aneis.slice(0, 1)) out.push({ pts: a, closed: true, widthPx: selection.includes(dono) ? 2.4 : 1.6, color: theme.select, alpha: 0.95 });
  }
  for (const t of Object.values(p.elements)) {
    if (!isTrepadeira(t) || t.levelId !== levelId || !ids.has(t.id)) continue;
    const w = p.elements[t.hostId];
    if (isWall(w)) out.push({ pts: [w.a, w.b], closed: false, widthPx: 2, color: theme.select, alpha: 0.9 });
  }
  return out;
}

