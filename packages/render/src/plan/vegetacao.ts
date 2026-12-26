import { plantasDoProjeto, type PlantaDoProjeto } from '@hestia/engine';
import { isEspalhamento, isTrepadeira, isWall, type Id, type Project } from '@hestia/model';
import type { StrokeOp } from './types.ts';
import type { FloorOps } from './floors.ts';
import type { PlanTheme } from './types.ts';
import { espessuraDeCorte, espessuraDeProjecao, type PlanPaint } from './style.ts';
import { obterEspecieVegetacao } from '../vegetacao/catalogo.ts';
import { simboloPlanta, type SimboloPlantaGeom } from './vegetacaoSimbolo.ts';
import { desenhosEmPlanta, envoltoria } from './vegetacaoDesenhos.ts';
import { colocarEmPlanta } from '../vegetacao/desenho2d/colocar.ts';
import { temDesenho } from '../vegetacao/desenho2d/dados.ts';
import { chaveDasPenas, riscos, type LinhaDaVegetacao } from '../vegetacao/desenho2d/estilo.ts';
import type { ItemDaCena, PlantaVisivel } from '../vegetacao/desenho2d/ocultar.ts';
import type { Oclusor } from '../vegetacao/desenho2d/recorte.ts';
import type { Vec2 } from '@hestia/geom';

/** Acima disto, o espalhamento desenha só o contorno da área (milhares de símbolos não ajudam a leitura nem o quadro). */
const LIMITE_SIMBOLOS = 2500;

/**
 * Geometria do símbolo em planta memoizada por planta: a mesma planta (objeto imutável do cache do engine) serve à
 * geometria do nível, à seleção e ao hover sem refazer os anéis e a normalização. Mover/editar a planta cria outro
 * objeto e refaz só aquele símbolo.
 */
const SIMBOLOS_DA_PLANTA = new WeakMap<PlantaDoProjeto, SimboloPlantaGeom>();

function simboloDaPlanta(q: PlantaDoProjeto): SimboloPlantaGeom {
  let g = SIMBOLOS_DA_PLANTA.get(q);
  if (!g) {
    g = simboloPlanta(obterEspecieVegetacao(q.especieId).simbolo2d, q.at, q.copa, q.giro, q.semente);
    SIMBOLOS_DA_PLANTA.set(q, g);
  }
  return g;
}

interface OpsDaPlanta {
  chave: string;
  strokes: StrokeOp[];
  fills: FloorOps['fills'];
}

/** Operações prontas do símbolo de uma planta para o estilo corrente: editar outra planta não refaz estes traços. */
const OPS_DA_PLANTA = new WeakMap<PlantaDoProjeto, OpsDaPlanta>();

function opsDaPlanta(
  q: PlantaDoProjeto,
  chave: string,
  montar: () => { strokes: StrokeOp[]; fills: FloorOps['fills'] },
): OpsDaPlanta {
  const guardada = OPS_DA_PLANTA.get(q);
  if (guardada && guardada.chave === chave) return guardada;
  const ops = { chave, ...montar() };
  OPS_DA_PLANTA.set(q, ops);
  return ops;
}

/** Contorno de seleção/hover do símbolo (o primeiro anel), memoizado por planta e estilo do realce. */
const SELECAO_DA_PLANTA = new WeakMap<PlantaDoProjeto, { chave: string; stroke: StrokeOp }>();

function contornoSelecao(q: PlantaDoProjeto, widthPx: number, color: string): StrokeOp | null {
  const chave = `${widthPx}|${color}`;
  const guardado = SELECAO_DA_PLANTA.get(q);
  if (guardado && guardado.chave === chave) return guardado.stroke;
  const a = temDesenho(q.especieId) ? envoltoria(colocarEmPlanta(q, false).fundo) : simboloDaPlanta(q).aneis[0];
  if (!a) return null;
  const stroke: StrokeOp = { pts: a, closed: true, widthPx, color, alpha: 0.95 };
  SELECAO_DA_PLANTA.set(q, { chave, stroke });
  return stroke;
}

const OPS_DO_DESENHO = new WeakMap<PlantaVisivel, OpsDaPlanta>();

/** Operações e cena da vegetação de um nível: a cena serve para esconder a construção que fica por baixo das copas. */
export interface OpsVegetacao extends FloorOps {
  cena: ItemDaCena[];
}

/**
 * Vegetação em planta: um símbolo por planta (copa com o diâmetro real, tronco, folhas de palmeira, vaso), por espécie.
 * A espessura segue a tabela de penas da categoria `vegetacao`; a cor é a da espécie, salvo cor da categoria.
 */
export function vegetacaoOps(p: Project, levelId: Id, hidden: ReadonlySet<Id> | undefined, theme: PlanTheme, dark: boolean, paint: PlanPaint, scale = 100, frente?: (at: Vec2) => Oclusor[]): OpsVegetacao {
  const out: OpsVegetacao = { fills: [], strokes: [], labels: [], cena: [] };
  if (!paint.visible) return out;
  const corte = espessuraDeCorte(paint);
  const projecao = espessuraDeProjecao(paint);
  void dark;
  const todas = plantasDoProjeto(p, levelId, hidden);
  const desenhar = todas.length <= LIMITE_SIMBOLOS;
  if (desenhar) {
    const chave = chaveDasPenas(paint, theme.bg);
    const arame = paint.visual === 'wireframe';
    const riscar = (linhas: Vec2[][], closed: boolean, key: LinhaDaVegetacao): StrokeOp[] => riscos(linhas, closed, key, paint, theme.bg, Math.max(0.1, paint.alpha));
    for (const q of todas) {
      if (temDesenho(q.especieId)) continue;
      const ops = opsDaPlanta(q, chave, () => {
        const g = simboloDaPlanta(q);
        return { strokes: [...riscar(g.aneis, true, 'vegetacao.view'), ...riscar(g.tracos, false, 'vegetacao.inner')], fills: [] };
      });
      for (const st of ops.strokes) out.strokes.push(st);
    }
    // Espécies com o desenho tirado do modelo 3D, da mais baixa à mais alta. Em arame nada esconde nada.
    for (const d of desenhosEmPlanta(todas, scale, frente)) {
      let ops = OPS_DO_DESENHO.get(d.visivel);
      if (ops?.chave !== chave) {
        const linhas = arame ? d.cena.geom : d.visivel;
        ops = {
          chave,
          strokes: [...riscar(linhas.linhas, false, 'vegetacao.view'), ...riscar(linhas.internas, false, 'vegetacao.inner')],
          // o fundo só repete o papel; com transparência na vista, a planta deixa ver o que está atrás
          fills: arame || paint.alpha < 1 ? [] : d.visivel.fundo.map((polygons) => ({ polygons, color: theme.bg, alpha: 1, doPapel: true })),
        };
        OPS_DO_DESENHO.set(d.visivel, ops);
      }
      for (const f of ops.fills) out.fills.push(f);
      for (const st of ops.strokes) out.strokes.push(st);
      out.cena.push(d.cena);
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
  const ehSelecionado = new Set(selection);
  for (const q of plantasDoProjeto(p, levelId, hidden)) {
    const dono = q.origem === 'espalhamento' ? q.id.split('#')[0]! : q.id;
    if (!ids.has(dono)) continue;
    const st = contornoSelecao(q, ehSelecionado.has(dono) ? 2.4 : 1.6, theme.select);
    if (st) out.push(st);
  }
  for (const t of Object.values(p.elements)) {
    if (!isTrepadeira(t) || t.levelId !== levelId || !ids.has(t.id)) continue;
    const w = p.elements[t.hostId];
    if (isWall(w)) out.push({ pts: [w.a, w.b], closed: false, widthPx: 2, color: theme.select, alpha: 0.9 });
  }
  return out;
}

