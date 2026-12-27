import { areaEdificavel, emSegmentosDoCorte, planoDaSecao, recortarLinhaTerrenoAoLance, servicoTerreno, type SectionResult, type ServicoTerreno } from '@hestia/engine';
import { caixasDosRotulosDeNivel, faixasDoSoloNoCorte } from '@hestia/render';
import {
  dxfHatchPatterns,
  type DxfHatchEntity,
  DXF_LAYER_LOTE,
  DXF_LAYER_LOTE_EDIFICAVEL,
  DXF_LAYER_TERRENO_BORDA,
  DXF_LAYER_TERRENO_CURVAS,
  DXF_LAYER_TERRENO_CURVAS_MESTRAS,
  DXF_LAYER_TERRENO_REGIAO,
  type DxfPoint,
  type DxfSectionPath,
  type DxfTerrenoPath,
} from '@hestia/io';
import { cotaExibida, isLot, isTerrainRegion, type Id, type Project, type SectionView } from '@hestia/model';

/**
 * Terreno e lote no DXF (ficha X1, A.7). As curvas de nível, a borda e o perfil do corte vêm do kernel (`servicoTerreno().curvas`, `.planta`, `.corte`,
 * superfície PROPOSTA); nenhum caminho TS os gera. Sem kernel pronto o kernel não responde e só saem o que é do modelo (regiões, lote e área
 * edificável). Decisão da elevação: o código 38 de cada curva é a COTA EXIBIDA (`cotaExibida`: z do projeto mais `localizacao.cotaZero`), a altitude que
 * o levantamento e o CAD esperam; o corte, como o resto dele, fica em z do projeto.
 */
type Fonte = Pick<ServicoTerreno, 'curvas' | 'planta' | 'corte'>;

/** Anel sem o vértice de fechamento repetido. */
function anelAberto(anel: ReadonlyArray<{ x: number; y: number }>): DxfPoint[] {
  const pts = anel.map((q) => ({ x: q.x, y: q.y }));
  const a = pts[0];
  const b = pts[pts.length - 1];
  if (pts.length > 1 && a && b && Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9) pts.pop();
  return pts;
}

/**
 * Polilinhas do terreno e do lote do nível para a planta: curvas (mestra em camada própria, com a elevação), borda, contorno das regiões, contorno do
 * lote e área edificável (tracejada). `site` e `lot` dizem se a categoria está visível na vista; `hidden` são os ocultos da vista. Vazio quando nada sai.
 */
export function terrenoPlantaDxfOf(p: Project, levelId: Id, categorias: { site: boolean; lot: boolean }, hidden: ReadonlySet<Id> = new Set(), servico: Fonte = servicoTerreno()): DxfTerrenoPath[] {
  const out: DxfTerrenoPath[] = [];
  if (categorias.site) {
    for (const c of servico.curvas(p, 1, levelId) ?? []) {
      if (hidden.has(c.terrenoId) || c.pontos.length < 2) continue;
      out.push({ layer: c.mestra ? DXF_LAYER_TERRENO_CURVAS_MESTRAS : DXF_LAYER_TERRENO_CURVAS, pts: c.fechada ? anelAberto(c.pontos) : c.pontos.map((q) => ({ x: q.x, y: q.y })), closed: c.fechada, elevation: cotaExibida(p, c.z) });
    }
    for (const b of servico.planta(p, 1, levelId) ?? []) {
      if (hidden.has(b.terrenoId) || b.pontos.length < 3) continue;
      out.push({ layer: DXF_LAYER_TERRENO_BORDA, pts: anelAberto(b.pontos), closed: true });
    }
    for (const r of Object.values(p.elements).filter(isTerrainRegion)) {
      if (r.levelId !== levelId || hidden.has(r.id) || hidden.has(r.terrenoId) || r.contorno.length < 3) continue;
      out.push({ layer: DXF_LAYER_TERRENO_REGIAO, pts: anelAberto(r.contorno), closed: true });
    }
  }
  if (categorias.lot) {
    for (const l of Object.values(p.elements).filter(isLot)) {
      if (l.levelId !== levelId || hidden.has(l.id) || l.contorno.length < 3) continue;
      out.push({ layer: DXF_LAYER_LOTE, pts: anelAberto(l.contorno), closed: true });
      if (!l.mostrarEdificavel) continue;
      for (const poly of areaEdificavel(l.contorno, l.lados)) {
        for (const anel of poly) {
          const pts = anelAberto(anel);
          if (pts.length >= 3) out.push({ layer: DXF_LAYER_LOTE_EDIFICAVEL, pts, closed: true, dashed: true });
        }
      }
    }
  }
  return out;
}

/**
 * Linhas do terreno no corte ou na elevação (`terreno_corte` do kernel, todo terreno do projeto, sem filtro de nível), em `(s, z)`: o solo cortado
 * fechado, o perfil existente tracejado e a silhueta aberta. `undefined` sem terreno, sem kernel pronto ou com a categoria oculta.
 */
export function terrenoCorteDxfOf(p: Project, s: SectionResult, visivel: boolean, hidden: ReadonlySet<Id> = new Set(), servico: Fonte = servicoTerreno()): DxfSectionPath[] | undefined {
  if (!visivel) return undefined;
  const plano = planoDaSecao(s);
  if (!plano) return undefined;
  const linhas = emSegmentosDoCorte(
    plano,
    (seg) => servico.corte(p, { x: seg.a.x, y: seg.a.y }, { x: seg.b.x - seg.a.x, y: seg.b.y - seg.a.y }, seg.depth, null),
    (l, offset) => ({ ...l, pontos: l.pontos.map((q) => ({ s: q.s + offset, z: q.z })) }),
    recortarLinhaTerrenoAoLance,
  );
  if (!linhas) return undefined;
  const out = linhas
    .filter((l) => l.pontos.length >= 2 && !hidden.has(l.terrenoId))
    .map((l): DxfSectionPath => {
      const pts = l.pontos.map((q) => ({ x: q.s, y: q.z }));
      // O solo cortado não fecha na base (a espessuraBase não deixa linha solta no fundo): só a linha do terreno em cima.
      const visiveis = l.papel === 'cortado' ? pts.slice(0, Math.max(0, pts.length - 2)) : pts;
      return {
        pts: visiveis,
        closed: false,
        ...(l.papel === 'perfilExistente' || l.papel === 'silhuetaExistente' ? { dashed: true } : {}),
      };
    })
    .filter((p) => p.pts.length >= 2);
  return out.length > 0 ? out : undefined;
}

/**
 * Hachuras do solo no corte para o DXF: a mesma geometria da tela (do perfil até a linha reta do fundo, sem as peças cortadas e sem os
 * vazios cercados, aberta atrás dos rótulos de nível da vista), com o padrão do solo e passo em mm de papel da escala da vista.
 */
export function terrenoCorteDxfHatchesOf(
  p: Project,
  s: SectionResult,
  scale: number,
  visivel: boolean,
  hidden: ReadonlySet<Id> = new Set(),
  view?: SectionView,
): Array<Omit<DxfHatchEntity, 'layer'>> | undefined {
  if (!visivel || !(scale > 0)) return undefined;
  const rotulos = view ? caixasDosRotulosDeNivel(p, s, scale, { view, levelExtents: view.levelExtents, levelHeads: view.levelHeads }) : [];
  const faixas = faixasDoSoloNoCorte(p, s, scale, rotulos);
  const passoM = (1.5 * scale) / 1000;
  const out: Array<Omit<DxfHatchEntity, 'layer'>> = [];
  for (const f of faixas) {
    if (hidden.has(f.terrenoId) || f.faixa.length === 0) continue;
    for (const poly of f.faixa) {
      const loops = poly.map((ring) => ring.map((q) => ({ x: q.x, y: q.y })));
      if (loops.length === 0 || loops[0]!.length < 3) continue;
      if (f.hatch === 'solid') {
        out.push({ kind: 'hatch', loops, pattern: 'SOLID', solid: true, rgb: f.color });
        continue;
      }
      if (f.hatch === 'none') continue;
      for (const h of dxfHatchPatterns(f.hatch, passoM)) {
        out.push({ kind: 'hatch', loops, pattern: h.pattern, scale: h.scale, lines: h.lines, rgb: f.color });
      }
    }
  }
  return out.length > 0 ? out : undefined;
}
