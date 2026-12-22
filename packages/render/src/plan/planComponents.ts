import { pointInRing, type MultiPolygon, type Ring, type Vec2 } from '@hestia/geom';
import { caixaDoComponente, componenteAtravessaCota, geometriaConexaoPlanta, montarArvoreSistemas, nosSemPeca, pecaNaPlanta, pegadaDoComponente, resolverComponente, secoesDoComponenteNoZ, type DetalhePlanta, type NoArvore, type PecaResolvida } from '@hestia/engine';
import { algumaEtiquetaLigada, ehEletrodutoEletrico, familiaDoComponente, isComponent, levelElevation, type Component, type Lang, type Project } from '@hestia/model';
import { mix } from './color.ts';
import { aneisDosCorpos, anelDaPecaEmPlanta, anelRetangulo, corDoPapel, corDosCorpos, pontoNoMundo } from './planComponentsGeo.ts';
import { aneisDasPecas, desenharPecasEmPlanta } from './planComponentsPecas.ts';
import { simboloLuminariaEmPlanta } from './planLuminaria.ts';
import { destaquesDeCircuitos, etiquetasDeCircuitos } from './planCircuitos.ts';
import { etiquetasDeComando, linhasDeComandoNaPlanta } from './planComandos.ts';
import { marcasDeCondutoresNaPlanta } from './planFiacao.ts';
import { etiquetaConexaoFaltante, etiquetasDeAltura, FONTE_ETIQUETA_MM, mesclarEtiquetasMep, posicionarEtiquetasMep, PRIORIDADE_ETIQUETA, type EtiquetaMep } from './planEtiquetasMep.ts';
import { ajustarEtiquetasAoAmbiente, caixaDasOpsDoComponente } from './planEtiquetasAmbiente.ts';
import type { CaixaRotulo } from './roofsRotulos.ts';
import { simbolosDePlanta } from './planComponentsSimbolos.ts';
import { tuboNaPlanta, type OpcoesTubo } from './planTubo.ts';
import type { FillOp, LabelOp, PlanTheme, StrokeOp } from './types.ts';
import { dadosPlacaDoComponente, ehFamiliaPlacaDePlanta, vaoDaPortaDaPlaca } from '@hestia/model';
import { dadosAnotacaoEmergencia, desenharChamadaPreventivo, ehFamiliaPreventivoComChamada, numerosChamadaPreventivo, textoAnotacaoEmergencia } from '@hestia/model';
import { desenhoPlacaEmPlanta, limiarZoomPlacaSimplificada } from './planPlacas.ts';
import { chamadaPreventivoEmPlanta, colecaoDeBaloes, posicionarBaloesDasChamadas, registrarBalaoDePlaca, registrarBalaoPreventivo } from './planChamadasPreventivo.ts';

/** Cota mínima (m) relativa ao pavimento a partir da qual o móvel é considerado aéreo (projeção tracejada). */
const COTA_AEREO_M = 1.1;

/** Cota mínima e máxima aproximada dos recortes de tampo quando há peça tampo explícita. */
const RECORTE_REGEX = /cuba|cooktop|recorte/i;

function desenharRecorte(
  c: Component,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: string,
  strokes: StrokeOp[],
): void {
  if (x1 - x0 <= 1e-4 || y1 - y0 <= 1e-4) return;
  strokes.push({ pts: anelRetangulo(c, x0, y0, x1, y1), closed: true, widthPx: 1, color, alpha: 0.85 });
  const margem = Math.min(0.02, Math.min(x1 - x0, y1 - y0) * 0.15);
  if (x1 - x0 > 2 * margem + 0.04 && y1 - y0 > 2 * margem + 0.04) {
    strokes.push({
      pts: anelRetangulo(c, x0 + margem, y0 + margem, x1 - margem, y1 - margem),
      closed: true,
      widthPx: 0.8,
      color,
      alpha: 0.55,
    });
  }
}

function desenharTamposERecortes(
  c: Component,
  pecas: readonly PecaResolvida[],
  theme: PlanTheme,
  fills: FillOp[],
  strokes: StrokeOp[],
  sombreado: boolean,
  soRecortes = false,
): void {
  const tampos = pecas.filter((q) => !q.vazio && q.papel === 'tampo');
  const tampoPolys: MultiPolygon = [];
  for (const t of tampos) {
    if (!soRecortes) {
      const ring = anelDaPecaEmPlanta(c, t);
      tampoPolys.push([ring]);
      strokes.push({ pts: ring, closed: true, widthPx: 1, color: theme.inkSoft, alpha: 0.9 });
    }
    if (t.eixo === 'z') {
      const [ox, oy] = t.origem;
      for (const u of t.usinagens) {
        if (u.tipo !== 'recorte') continue;
        desenharRecorte(c, ox + u.u, oy + u.v, ox + u.u + u.comprimento, oy + u.v + u.largura, theme.inkSoft, strokes);
      }
    }
  }
  if (tampoPolys.length > 0) {
    // Sombreado: cor do acabamento do tampo (da primeira peça tampo); senão o tom fixo de antes.
    const corTampo = sombreado ? corDoPapel(c, 'tampo', tampos[0]!.material ?? undefined) : undefined;
    fills.push({ polygons: tampoPolys, color: corTampo ?? mix(theme.bg, '#8c6a4a', 0.14), alpha: corTampo ? 1 : 0.85 });
  }

  // Peças explícitas de recorte/cuba/cooktop ou genéricas sobre o tampo (inclusive peças vazias `vazio: true`).
  const tampoZMin = tampos.length > 0 ? Math.min(...tampos.map((t) => t.origem[2])) - 0.05 : -Infinity;
  for (const q of pecas) {
    const nomeado = RECORTE_REGEX.test(q.id) || RECORTE_REGEX.test(q.nome);
    // Na projeção real a peça genérica é sólida e já foi desenhada; só vazios e peças de recorte seguem como recorte.
    const ehRecorte = q.vazio || nomeado || (q.papel === 'generica' && !soRecortes);
    if (!ehRecorte) continue;
    if (tampos.length > 0 && q.origem[2] + q.extensao[2] < tampoZMin) continue;
    const [ox, oy] = q.origem;
    const [ex, ey] = q.extensao;
    desenharRecorte(c, ox, oy, ox + ex, oy + ey, theme.inkSoft, strokes);
  }
}

function desenharFrentes(c: Component, pecas: readonly PecaResolvida[], color: string, fills: FillOp[], strokes: StrokeOp[], sombreado: boolean, soPuxador = false): void {
  const vistas = new Set<string>();
  for (const q of pecas) {
    if (q.vazio || (q.papel !== 'porta' && q.papel !== 'frente_gaveta')) continue;
    const [ox, oy] = q.origem;
    const [ex, ey] = q.extensao;
    if (ex <= 1e-4 || ey <= 1e-4) continue;
    const chave = `${Math.round(ox * 1e4)}:${Math.round(oy * 1e4)}:${Math.round(ex * 1e4)}:${Math.round(ey * 1e4)}`;
    if (vistas.has(chave)) continue;
    vistas.add(chave);

    if (!soPuxador) {
      const anel = anelRetangulo(c, ox, oy, ox + ex, oy + ey);
      const corFrente = sombreado ? corDoPapel(c, q.papel, q.material ?? undefined) : undefined;
      if (corFrente) fills.push({ polygons: [[anel]], color: corFrente, alpha: 1 });
      strokes.push({ pts: anel, closed: true, widthPx: 0.9, color, alpha: 0.75 });
    }
    const largPux = Math.min(0.12, ex * 0.35);
    if (largPux >= 0.03) {
      const cx = ox + ex / 2;
      const yf = oy - 0.014;
      strokes.push({
        pts: [pontoNoMundo(c, cx - largPux / 2, yf), pontoNoMundo(c, cx + largPux / 2, yf)],
        closed: false,
        widthPx: 0.9,
        color,
        alpha: 0.75,
      });
    }
  }
}

/** Caixa (m) de uma lista de pontos XY. */
function caixaDosPontos(pts: readonly Vec2[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const q of pts) {
    if (q.x < minX) minX = q.x;
    if (q.x > maxX) maxX = q.x;
    if (q.y < minY) minY = q.y;
    if (q.y > maxY) maxY = q.y;
  }
  return { minX, minY, maxX, maxY };
}

const caixasCruzam = (a: { minX: number; minY: number; maxX: number; maxY: number }, b: { minX: number; minY: number; maxX: number; maxY: number }): boolean =>
  a.minX <= b.maxX + 1e-6 && a.maxX >= b.minX - 1e-6 && a.minY <= b.maxY + 1e-6 && a.maxY >= b.minY - 1e-6;

const dentroDosAneis = (p: Vec2, aneis: readonly Ring[]): boolean => aneis.some((r) => pointInRing(p, r));
const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** Meio do segmento que cai dentro ou sobre a borda do anel conta como dentro (a linha do tubo some na bolsa). */
function noAnelOuNaBorda(p: Vec2, aneis: readonly Ring[]): boolean {
  const tol = 1e-6;
  for (const ring of aneis) {
    if (pointInRing(p, ring)) return true;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
      const dx = b.x - a.x, dy = b.y - a.y;
      const l2 = dx * dx + dy * dy;
      const t = l2 > 0 ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
      if (Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t)) <= tol) return true;
    }
  }
  return false;
}

/** Plano da boca: o tubo fica do lado de fora (dot(q - ponto, direcao) >= 0). */
interface PlanoBoca {
  ponto: Vec2;
  direcao: Vec2;
}

const noPlanoExterno = (q: Vec2, planos: readonly PlanoBoca[]): boolean =>
  planos.every((hp) => (q.x - hp.ponto.x) * hp.direcao.x + (q.y - hp.ponto.y) * hp.direcao.y >= -1e-9);

/** Intervalos [t0, t1] do segmento a→b que ficam FORA das conexões (do lado externo das bocas e fora dos contornos). */
function intervalosFora(a: Vec2, b: Vec2, aneis: readonly Ring[], planos: readonly PlanoBoca[]): Array<[number, number]> {
  const ts: number[] = [0, 1];
  const rx = b.x - a.x, ry = b.y - a.y;
  for (const ring of aneis) {
    for (let i = 0; i < ring.length; i++) {
      const c = ring[i]!;
      const d = ring[(i + 1) % ring.length]!;
      const sx = d.x - c.x, sy = d.y - c.y;
      const den = rx * sy - ry * sx;
      if (Math.abs(den) < 1e-14) continue;
      const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / den;
      const u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / den;
      if (t > 1e-9 && t < 1 - 1e-9 && u >= -1e-9 && u <= 1 + 1e-9) ts.push(Math.min(1, Math.max(0, t)));
    }
  }
  for (const hp of planos) {
    const den = rx * hp.direcao.x + ry * hp.direcao.y;
    if (Math.abs(den) < 1e-14) continue;
    const t = ((hp.ponto.x - a.x) * hp.direcao.x + (hp.ponto.y - a.y) * hp.direcao.y) / den;
    if (t > 1e-9 && t < 1 - 1e-9) ts.push(t);
  }
  ts.sort((x, y) => x - y);
  const unicos: number[] = [];
  for (const t of ts) if (unicos.length === 0 || t - unicos[unicos.length - 1]! > 1e-9) unicos.push(t);
  const out: Array<[number, number]> = [];
  for (let i = 0; i + 1 < unicos.length; i++) {
    const t0 = unicos[i]!, t1 = unicos[i + 1]!;
    if (t1 - t0 <= 1e-9) continue;
    const meio = lerp(a, b, (t0 + t1) / 2);
    if (noPlanoExterno(meio, planos) && !noAnelOuNaBorda(meio, aneis)) out.push([t0, t1]);
  }
  return out;
}

/** Recorta um traço removendo o que cai dentro das conexões; as pontas encostam nas bocas dos tubos. */
function recortarTraco(stroke: StrokeOp, aneis: readonly Ring[], planos: readonly PlanoBoca[]): StrokeOp[] {
  if (stroke.pts.length < 2) return [stroke];
  const bb = caixaDosPontos(stroke.pts);
  if (!aneis.some((r) => caixasCruzam(bb, caixaDosPontos(r)))) return [stroke];
  const pts = stroke.pts;
  const n = pts.length;
  const total = stroke.closed ? n : n - 1;
  let cortou = pts.some((q) => dentroDosAneis(q, aneis) || !noPlanoExterno(q, planos));
  if (!cortou) {
    for (let i = 0; i < total && !cortou; i++) {
      const a = pts[i]!, b = pts[(i + 1) % n]!;
      const ivs = intervalosFora(a, b, aneis, planos);
      if (ivs.length !== 1 || ivs[0]![0] > 1e-9 || ivs[0]![1] < 1 - 1e-9) cortou = true;
    }
  }
  if (!cortou) return [stroke];

  const saida: StrokeOp[] = [];
  let atual: Vec2[] = [];
  const fechar = (): void => {
    if (atual.length >= 2) saida.push({ ...stroke, pts: atual, closed: false });
    atual = [];
  };
  for (let i = 0; i < total; i++) {
    const a = pts[i]!, b = pts[(i + 1) % n]!;
    const ivs = intervalosFora(a, b, aneis, planos);
    if (ivs.length === 0) {
      fechar();
      continue;
    }
    const comp = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const fora = 1e-7 / comp;
    for (let k = 0; k < ivs.length; k++) {
      const [t0, t1] = ivs[k]!;
      // Afasta a ponta livre 0,1 µm do contorno: encosta na boca sem o teste de ponto-em-polígono confundir a borda.
      const ta = t0 > 1e-9 ? Math.min(t1, t0 + fora) : t0;
      const tb = t1 < 1 - 1e-9 ? Math.max(ta, t1 - fora) : t1;
      const A = lerp(a, b, ta), B = lerp(a, b, tb);
      const ult = atual[atual.length - 1];
      if (k === 0 && t0 <= 1e-9 && ult && Math.hypot(ult.x - A.x, ult.y - A.y) <= 1e-7) {
        atual.push(B);
      } else {
        fechar();
        atual = [A, B];
      }
    }
    if (ivs[ivs.length - 1]![1] < 1 - 1e-9) fechar();
  }
  fechar();
  // Ponta que encosta num vértice/borda ainda classificada como dentro pelo teste de polígono: recua 0,1 µm para fora.
  for (const s of saida) {
    const q = s.pts;
    if (q.length < 2) continue;
    const inicio = q[0]!, seg1 = q[1]!;
    if (dentroDosAneis(inicio, aneis) || !noPlanoExterno(inicio, planos)) {
      const l = Math.hypot(seg1.x - inicio.x, seg1.y - inicio.y) || 1;
      q[0] = { x: inicio.x + ((seg1.x - inicio.x) / l) * 1e-7, y: inicio.y + ((seg1.y - inicio.y) / l) * 1e-7 };
    }
    const fim = q[q.length - 1]!, ant = q[q.length - 2]!;
    if (dentroDosAneis(fim, aneis) || !noPlanoExterno(fim, planos)) {
      const l = Math.hypot(ant.x - fim.x, ant.y - fim.y) || 1;
      q[q.length - 1] = { x: fim.x + ((ant.x - fim.x) / l) * 1e-7, y: fim.y + ((ant.y - fim.y) / l) * 1e-7 };
    }
  }
  return saida;
}

const CACHE_RECORTE_TUBO = new WeakMap<Component, { res: unknown; vizinhos: Component[]; aneis: Ring[]; planos: PlanoBoca[]; fonte: StrokeOp[]; strokes: StrokeOp[] }>();

/** Contorno das conexões ligadas às pontas do tubo: as linhas do tubo param na boca da peça (não entram nela). */
function recortarTuboSobreConexoes(p: Project, c: Component, res: unknown, strokes: StrokeOp[]): StrokeOp[] {
  if (!c.ligacoes || strokes.length === 0) return strokes;
  const vizinhos: Component[] = [];
  const aneis: Ring[] = [];
  const planos: PlanoBoca[] = [];
  const vistos = new Set<string>();
  for (const con of Object.values(c.ligacoes)) {
    const id = con?.componenteId;
    if (!id || vistos.has(id)) continue;
    vistos.add(id);
    const nb = p.elements[id];
    if (!isComponent(nb) || nb.levelId !== c.levelId) continue;
    if (p.componentFamilies?.[nb.familyId]?.categoria !== 'conexao_tubo') continue;
    const geo = geometriaConexaoPlanta(p, nb);
    if (geo?.contorno) {
      vizinhos.push(nb);
      aneis.push(geo.contorno);
      const boca = con?.ligacaoId ? geo.bocas.find((b) => b.id === con.ligacaoId) : undefined;
      if (boca && Math.hypot(boca.direcao.x, boca.direcao.y) > 0.2) planos.push({ ponto: boca.ponto, direcao: boca.direcao });
    }
  }
  if (aneis.length === 0) return strokes;
  const guardado = CACHE_RECORTE_TUBO.get(c);
  const mesmo =
    guardado &&
    guardado.res === res &&
    guardado.fonte === strokes &&
    guardado.vizinhos.length === vizinhos.length &&
    guardado.aneis.length === aneis.length &&
    guardado.planos.length === planos.length &&
    guardado.vizinhos.every((v, i) => v === vizinhos[i]) &&
    guardado.aneis.every((r, i) => r === aneis[i]) &&
    guardado.planos.every((q, i) => q.ponto.x === planos[i]!.ponto.x && q.ponto.y === planos[i]!.ponto.y && q.direcao.x === planos[i]!.direcao.x && q.direcao.y === planos[i]!.direcao.y);
  if (mesmo && guardado) return guardado.strokes;
  const recortado = strokes.flatMap((s) => recortarTraco(s, aneis, planos));
  CACHE_RECORTE_TUBO.set(c, { res, vizinhos, aneis, planos, fonte: strokes, strokes: recortado });
  return recortado;
}

/** Silhueta dos corpos (ficha B3): fill no estilo das peças + contorno; as peças da família, se houver, são desenhadas por cima. */
function desenharSilhuetaDosCorpos(p: Project, res: ReturnType<typeof resolverComponente>, c: Component, aneis: Ring[], theme: PlanTheme, fills: FillOp[], strokes: StrokeOp[], sombreado: boolean): void {
  if (aneis.length === 0) return;
  const cor = sombreado ? (corDosCorpos(p, res) ?? corDoPapel(c, 'lateral')) : undefined;
  fills.push({ polygons: aneis.map((r) => [r]), color: cor ?? mix(theme.bg, theme.inkSoft, 0.07), alpha: cor ? 1 : 0.85 });
  for (const ring of aneis) strokes.push({ pts: ring, closed: true, widthPx: 1, color: theme.inkSoft, alpha: 1 });
}

/**
 * Geometria automática do componente na planta (projeção das peças e silhueta dos corpos), sem os símbolos.
 * - Aéreo elevado (`zMin >= 1,1 m`): contornos tracejados (`dash: [4, 3]`), sem fill opaco sobre os balcões abaixo.
 * - Piso/torre: contorno sólido + fill sutil, destaque de tampo (`papel === 'tampo'`), recortes/cubas/cooktops e
 *   marcação frontal de portas/gavetas (`papel === 'porta' | 'frente_gaveta'`).
 * Famílias com bloco `luz` recebem, por cima, o símbolo 2D de luminária (círculo com raios) — só no editor/planta.
 */
function desenharGeometriaDoComponente(
  p: Project,
  c: Component,
  theme: PlanTheme,
  fills: FillOp[],
  strokes: StrokeOp[],
  sombreado: boolean,
  fillsAereos: FillOp[],
  detalhe: DetalhePlanta,
  aramado: boolean,
  labels: LabelOp[],
  tubo: OpcoesTubo,
): void {
  const res = resolverComponente(p, c);
  desenharCorpoDoComponente(p, c, res, theme, fills, strokes, sombreado, fillsAereos, detalhe, aramado, labels, tubo);
  const luz = p.componentFamilies?.[c.familyId]?.luz;
  if (luz !== undefined) strokes.push(...simboloLuminariaEmPlanta(c, luz, res.pecas, theme));
}

function desenharCorpoDoComponente(
  p: Project,
  c: Component,
  res: ReturnType<typeof resolverComponente>,
  theme: PlanTheme,
  fills: FillOp[],
  strokes: StrokeOp[],
  sombreado: boolean,
  fillsAereos: FillOp[],
  detalhe: DetalhePlanta,
  aramado: boolean,
  labels: LabelOp[],
  tubo: OpcoesTubo,
): void {
  // Tubo e conexão MEP (ficha D1): contorno técnico pelos corpos; `null` = não é tubo, segue o desenho de antes.
  const familia = p.componentFamilies?.[c.familyId];
  const eletrodutoEletrico = tubo.eletrodutoEletrico ?? (familia ? ehEletrodutoEletrico(familia) : res.categoria === 'eletroduto');
  const tec = tuboNaPlanta(c, res, theme, detalhe, sombreado, aramado, { ...tubo, eletrodutoEletrico, projeto: p });
  if (tec) {
    fills.push(...tec.fills);
    strokes.push(...recortarTuboSobreConexoes(p, c, res, tec.strokes));
    labels.push(...tec.labels);
    // Conexão com etiqueta ligada (ficha F8): nome da família e DN, no ponto do componente.
    if (tubo.etiquetas?.conexao && tubo.escala !== undefined && res.corpos?.some((q) => q.papel === 'conexao')) {
      const et = etiquetaDaConexao(p, c, tubo.escala);
      if (et && tubo.sink) tubo.sink.push({ label: et, prioridade: PRIORIDADE_ETIQUETA.conexao });
      else if (et) labels.push(et);
    }
    return;
  }
  const silhuetas = aneisDosCorpos(c, res, detalhe);
  desenharSilhuetaDosCorpos(p, res, c, silhuetas, theme, fills, strokes, sombreado);
  if (res.pecas.length === 0) return;
  const caixa = caixaDoComponente(p, c, res);
  if (!caixa) return;
  const pegada = pegadaDoComponente(p, c, res);
  if (pegada.length === 0) return;

  const visiveis = res.pecas.filter((q) => pecaNaPlanta(q, detalhe));
  const zMinNoNivel = caixa.min[2] - levelElevation(p, c.levelId);
  if (zMinNoNivel >= COTA_AEREO_M) {
    // Aéreo sombreado: véu leve na cor do corpo (alpha 0,25), emitido ANTES dos móveis de piso para nunca cobri-los.
    const corAereo = sombreado ? (corDosCorpos(p, res) ?? corDoPapel(c, 'lateral')) : undefined;
    if (corAereo) fillsAereos.push({ polygons: pegada, color: corAereo, alpha: 0.25 });
    // Silhueta real tracejada (as peças); no grosseiro ou sem peças visíveis, a pegada.
    const aneis = visiveis.length > 0 ? aneisDasPecas(c, visiveis) : pegada.flat();
    for (const ring of aneis) strokes.push({ pts: ring, closed: true, widthPx: 1, color: theme.inkSoft, alpha: 0.9, dash: [4, 3] });
    return;
  }

  if (visiveis.length > 0) {
    // Projeção real: a pegada só forra o fundo quando há caixa fechada (base, topo ou fundo); mesa, banco e estrutura aberta não.
    if (!aramado && res.pecas.some((q) => !q.vazio && (q.papel === 'base' || q.papel === 'topo' || q.papel === 'fundo'))) {
      const corCorpo = sombreado ? (corDosCorpos(p, res) ?? corDoPapel(c, 'lateral')) : undefined;
      fills.push({ polygons: pegada, color: corCorpo ?? mix(theme.bg, theme.inkSoft, 0.07), alpha: corCorpo ? 1 : 0.85 });
    }
    desenharPecasEmPlanta(c, visiveis, theme, fills, strokes, sombreado, aramado, detalhe === 'fine');
    desenharFrentes(c, res.pecas, theme.inkSoft, fills, strokes, sombreado, true);
    desenharTamposERecortes(c, res.pecas, theme, fills, strokes, sombreado, true);
    return;
  }

  const corCorpo = sombreado ? (corDosCorpos(p, res) ?? corDoPapel(c, 'lateral')) : undefined;
  fills.push({ polygons: pegada, color: corCorpo ?? mix(theme.bg, theme.inkSoft, 0.07), alpha: corCorpo ? 1 : 0.85 });
  for (const poly of pegada) {
    for (const ring of poly) {
      strokes.push({ pts: ring, closed: true, widthPx: 1, color: theme.inkSoft, alpha: 1 });
    }
  }
  desenharFrentes(c, res.pecas, theme.inkSoft, fills, strokes, sombreado);
  desenharTamposERecortes(c, res.pecas, theme, fills, strokes, sombreado);
}

/**
 * Desenha um componente na planta: a geometria automática (ver `desenharGeometriaDoComponente`) e os símbolos 2D da família
 * (ficha D2). Um símbolo com `substituiGeometria` que vale na planta tira a geometria automática; os símbolos entram por
 * cima. Os textos dos símbolos vão para `labels`.
 */
export function desenharComponenteEmPlanta(
  p: Project,
  c: Component,
  theme: PlanTheme,
  fills: FillOp[],
  strokes: StrokeOp[],
  sombreado = false,
  fillsAereos: FillOp[] = fills,
  detalhe: DetalhePlanta = 'medium',
  aramado = false,
  labels: LabelOp[] = [],
  tubo: OpcoesTubo = {},
): void {
  const simb = simbolosDePlanta(p, c, theme.inkSoft, detalhe, theme.bg, tubo.escala, tubo.conjuntoSimbolos, theme.ink);
  labels.push(...simb.labels);
  if (!simb.substituiGeometria) desenharGeometriaDoComponente(p, c, theme, fills, strokes, sombreado, fillsAereos, detalhe, aramado, labels, tubo);
  fills.push(...simb.fills);
  strokes.push(...simb.strokes);
}

/**
 * Contorno real da família para a prévia de colocação: o símbolo 2D de planta e, quando ele não substitui a geometria, a
 * projeção das peças/corpos (tudo em traços). O fantasma da inserção ao vivo usa isto no lugar do retângulo da pegada,
 * para o usuário ver a frente, as costas e os detalhes do aparelho antes de confirmar.
 */
export function contornoDaPreviaEmPlanta(p: Project, c: Component, theme: PlanTheme): StrokeOp[] {
  const strokes: StrokeOp[] = [];
  const labels: LabelOp[] = [];
  const simb = simbolosDePlanta(p, c, theme.inkSoft, 'medium', theme.bg);
  if (!simb.substituiGeometria) {
    desenharGeometriaDoComponente(p, c, theme, [], strokes, false, [], 'medium', false, labels, {});
  }
  // Máscaras do símbolo entram como contorno fechado: algumas famílias (louças) desenham só o preenchimento, sem borda.
  for (const f of simb.fills) {
    for (const poly of f.polygons) {
      for (const ring of poly) {
        if (ring.length >= 3) strokes.push({ pts: ring, closed: true, widthPx: 1, color: theme.inkSoft, alpha: 1 });
      }
    }
  }
  strokes.push(...simb.strokes);
  return strokes;
}

/** Nome curto da conexão ou do aparelho: família e DN (ex.: 'Joelho 90° DN 100'); vazio = sem etiqueta. */
function etiquetaDaConexao(p: Project, c: Component, escala: number): LabelOp | null {
  const nome = familiaDoComponente(p, c)?.nome?.trim() ?? '';
  const dn = c.values?.DN;
  const texto = [nome, typeof dn === 'number' ? `DN ${Math.round(dn)}` : ''].filter((t) => t !== '').join(' ');
  if (texto === '') return null;
  return { at: { x: c.x, y: c.y }, text: texto, tone: 'soft', center: true, papel: { escala, fontMm: FONTE_ETIQUETA_MM, desvio: { mm: 3, ux: 0, uy: -1 } } };
}

/** Nome do sistema de cada elemento (árvore de sistemas, F7); o primeiro sistema que o contém vale. */
function sistemaPorElemento(p: Project): Map<string, string> {
  const out = new Map<string, string>();
  const percorre = (no: NoArvore): void => {
    if (no.tipo === 'sistema') for (const id of no.ids) if (!out.has(id)) out.set(id, no.rotulo);
    for (const f of no.filhos) percorre(f);
  };
  for (const raiz of montarArvoreSistemas(p).raizes) percorre(raiz);
  return out;
}

/** Projeção tracejada de um componente de outro pavimento que atravessa a cota deste (ex.: chaminé na planta de cima). */
function desenharProjecaoDoComponente(p: Project, c: Component, zNivel: number, theme: PlanTheme, strokes: StrokeOp[]): void {
  for (const ring of secoesDoComponenteNoZ(p, c, zNivel, 0)) {
    if (ring.length >= 3) strokes.push({ pts: ring, closed: true, widthPx: 1, color: theme.inkSoft, alpha: 0.75, dash: [4, 3] });
  }
}

interface ResultadoChamadaPlanta {
  fills: FillOp[];
  strokes: StrokeOp[];
  labels: LabelOp[];
}

/** Cache por instância e opções: mover/redesenhar outro item reaproveita a chamada já montada. */
const CACHE_CHAMADA_PLANTA = new WeakMap<Component, { familias: unknown; cota: number; porChave: Map<string, ResultadoChamadaPlanta> }>();
const TETO_CACHE_CHAMADA_PLANTA = 8;
const estatisticasChamada = { calculos: 0, acertos: 0 };

/** Contadores para os testes de fluidez: chamadas numeradas efetivamente montadas na planta. */
export function estatisticasChamadaPreventivaPlanta(): { calculos: number; acertos: number } {
  return { ...estatisticasChamada };
}

export function zerarEstatisticasChamadaPreventivaPlanta(): void {
  estatisticasChamada.calculos = 0;
  estatisticasChamada.acertos = 0;
}

function chamadaPreventivaEmCache(
  p: Project,
  e: Component,
  lang: Lang,
  escala: number,
  numero: number,
  theme: PlanTheme,
): ResultadoChamadaPlanta {
  const familias = p.componentFamilies;
  const cota = levelElevation(p, e.levelId);
  const chave = `${lang}|${escala}|${numero}|${theme.ink}`;
  const guardado = CACHE_CHAMADA_PLANTA.get(e);
  if (guardado && guardado.familias === familias && guardado.cota === cota) {
    const entrada = guardado.porChave.get(chave);
    if (entrada) {
      estatisticasChamada.acertos += 1;
      return entrada;
    }
  }
  estatisticasChamada.calculos += 1;
  const res = resolverComponente(p, e);
  const caixa = caixaDoComponente(p, e, res);
  const ancora: [number, number] = caixa
    ? [(caixa.min[0] + caixa.max[0]) / 2, (caixa.min[1] + caixa.max[1]) / 2]
    : [e.x, e.y];
  const familia = familias?.[e.familyId];
  const dadosEmerg = familia ? dadosAnotacaoEmergencia(familia, res.env, lang) : null;
  const anotacao = dadosEmerg && dadosEmerg.mostrar ? textoAnotacaoEmergencia(dadosEmerg, lang) : null;
  const chamada = desenharChamadaPreventivo(e, {
    ancora,
    escala,
    numero,
    lang,
    corTinta: theme.ink,
    anotacao,
  });
  const resultado = chamadaPreventivoEmPlanta(chamada, { escala, theme });
  const porChave = guardado && guardado.familias === familias && guardado.cota === cota ? guardado.porChave : new Map<string, ResultadoChamadaPlanta>();
  if (!guardado || guardado.familias !== familias || guardado.cota !== cota) {
    CACHE_CHAMADA_PLANTA.set(e, { familias, cota, porChave });
  }
  porChave.set(chave, resultado);
  if (porChave.size > TETO_CACHE_CHAMADA_PLANTA) {
    const maisAntiga = porChave.keys().next().value;
    if (maisAntiga !== undefined) porChave.delete(maisAntiga);
  }
  return resultado;
}

/** Gera fills, strokes e textos (símbolos) de todos os componentes visíveis do nível para `build.ts`. */
export function componentsPlanOps(
  p: Project,
  levelId: string,
  theme: PlanTheme,
  hidden: ReadonlySet<string> | undefined,
  sombreado = false,
  detalhe: DetalhePlanta = 'medium',
  aramado = false,
  tubo: OpcoesTubo = {},
): { fills: FillOp[]; strokes: StrokeOp[]; labels: LabelOp[] } {
  const fills: FillOp[] = [];
  const aereos: FillOp[] = [];
  const strokes: StrokeOp[] = [];
  const labels: LabelOp[] = [];
  // Etiquetas MEP (ficha F8): ligadas, vão para `etq` e a colisão as resolve no fim. Desligadas, o caminho é o de sempre.
  const ligadas = tubo.etiquetas !== undefined && algumaEtiquetaLigada(tubo.etiquetas) && tubo.escala !== undefined;
  const etq: EtiquetaMep[] = [];
  const obstaculos: CaixaRotulo[] = [];
  const sistemas = ligadas && tubo.etiquetas?.tuboSistema ? sistemaPorElemento(p) : undefined;
  const zNivel = levelElevation(p, levelId);
  // Legenda numerada única: o mesmo número vale para a chamada na planta, a legenda e o quantitativo (placas inclusas).
  const lang = tubo.lang ?? p.lang ?? 'pt';
  const escala = tubo.escala !== undefined && tubo.escala > 0 ? tubo.escala : 100;
  const numeros = numerosChamadaPreventivo(p, { levelId, ...(tubo.planId === undefined ? {} : { planId: tubo.planId }), lang });
  // Base das chamadas numeradas e caixas dos símbolos: os balões são afastados dos símbolos depois de desenhar todos.
  const baloes = colecaoDeBaloes(p, levelId, hidden);
  for (const e of Object.values(p.elements)) {
    if (e.kind !== 'component' || hidden?.has(e.id)) continue;
    if (e.levelId === levelId) {
      const familia = p.componentFamilies?.[e.familyId];
      if (ehFamiliaPlacaDePlanta(familia)) {
        const dados = dadosPlacaDoComponente(p, e, lang);
        if (dados) {
          const limiarSimplificada = limiarZoomPlacaSimplificada(dados, escala);
          if (tubo.zoom !== undefined && tubo.placaCompleta !== true) tubo.limiar?.(limiarSimplificada);
          const simplificada = tubo.placaCompleta !== true && tubo.zoom !== undefined && tubo.zoom < limiarSimplificada;
          const vaoPorta = vaoDaPortaDaPlaca(p, e);
          const des = desenhoPlacaEmPlanta(e, dados, {
            escala,
            ...(tubo.modoPlaca === undefined ? {} : { modo: tubo.modoPlaca }),
            numero: numeros.get(e.id) ?? 1,
            ...(vaoPorta === undefined ? {} : { vaoPortaM: vaoPorta }),
            theme,
            lang,
            ...(simplificada ? { simplificada: true } : {}),
          });
          const iFills = fills.length, iStrokes = strokes.length, iLabels = labels.length;
          fills.push(...des.fills); strokes.push(...des.strokes); labels.push(...des.labels);
          registrarBalaoDePlaca(baloes, des.desenho, simplificada, iFills, iStrokes, iLabels, e.chamadaPlaca !== undefined);
          continue;
        }
      }
      const opc = ligadas ? { ...tubo, sink: etq, sistema: sistemas?.get(e.id) } : tubo;
      const inicioFills = fills.length;
      const inicioAereos = aereos.length;
      const inicioStrokes = strokes.length;
      desenharComponenteEmPlanta(p, e, theme, fills, strokes, sombreado, aereos, detalhe, aramado, labels, opc);
      if (baloes.tem) {
        const caixaSimbolo = caixaDasOpsDoComponente(fills, strokes, inicioFills, inicioAereos, aereos, inicioStrokes);
        if (caixaSimbolo) baloes.caixas.push(caixaSimbolo);
      }
      if (ehFamiliaPreventivoComChamada(e.familyId)) {
        const ops = chamadaPreventivaEmCache(p, e, lang, escala, numeros.get(e.id) ?? 1, theme);
        const inicioLabels = labels.length, iFills = fills.length, iStrokes = strokes.length;
        fills.push(...ops.fills); strokes.push(...ops.strokes); labels.push(...ops.labels);
        registrarBalaoPreventivo(baloes, ops, iFills, iStrokes, inicioLabels, e.chamadaPlaca !== undefined);
      }
      if (ligadas) {
        const caixa = caixaDasOpsDoComponente(fills, strokes, inicioFills, inicioAereos, aereos, inicioStrokes);
        if (caixa) obstaculos.push(caixa);
      }
    } else if (p.componentFamilies?.[e.familyId]?.aberturaVertical !== undefined && componenteAtravessaCota(p, e, zNivel)) {
      desenharProjecaoDoComponente(p, e, zNivel, theme, strokes);
    }
  }
  posicionarBaloesDasChamadas(fills, strokes, labels, baloes.pendentes, baloes.caixas, escala, tubo.quadro);
  if (ligadas) {
    etq.push(...etiquetasDeCircuitos(p, levelId, hidden, tubo.escala!, tubo.etiquetas!, lang));
    if (tubo.etiquetas?.altura === true) etq.push(...etiquetasDeAltura(p, levelId, hidden, tubo.escala!, lang));
    if (tubo.etiquetas?.letraComando === true) etq.push(...etiquetasDeComando(p, levelId, hidden, tubo.escala!));
    // Conexão faltante (ficha catálogo): o encontro de tubos que a série não resolve ganha o nome do que faltou, em vermelho.
    if (tubo.etiquetas?.conexaoFaltante === true) {
      for (const no of nosSemPeca(p)) {
        const visivel = no.elementos.some((id) => {
          const e = p.elements[id];
          return e?.kind === 'component' && e.levelId === levelId && !hidden?.has(id);
        });
        if (visivel) etq.push(etiquetaConexaoFaltante(no, tubo.escala!));
      }
    }
    const lista = ajustarEtiquetasAoAmbiente(p, levelId, mesclarEtiquetasMep(etq));
    const posicionadas = posicionarEtiquetasMep(lista, undefined, { obstaculos });
    labels.push(...posicionadas.labels);
    // Linha de chamada das etiquetas que precisaram sair do lugar para não cobrir outra.
    for (const linha of posicionadas.leaders) {
      strokes.push({ pts: [linha.from, linha.to], closed: false, widthPx: 1, color: theme.inkSoft, alpha: 0.75 });
    }
  }
  // Comandos de iluminação (ficha M56): a linha interruptor → luminária é camada fixa da planta, na cor do circuito da
  // luminária. `hidden` já traz a disciplina, o Hide in View e o filtro de sistemas, então a linha segue a mesma visibilidade.
  strokes.push(...linhasDeComandoNaPlanta(p, levelId, hidden, theme.inkSoft));
  // Fiação (0.2.9): traços convencionais de condutores nos eletrodutos, em mm de papel pela escala da vista.
  if (tubo.escala !== undefined) strokes.push(...marcasDeCondutoresNaPlanta(p, levelId, hidden, tubo.escala, theme));
  const circuitos = destaquesDeCircuitos(p, levelId, hidden);
  return { fills: [...aereos, ...fills, ...circuitos.fills], strokes: [...strokes, ...circuitos.strokes], labels };
}
