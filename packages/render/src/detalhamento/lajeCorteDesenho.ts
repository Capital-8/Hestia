import type { Vec2 } from '@hestia/geom';
import { faixaEstrutural, isSlab, levelElevation, slabRiseAt } from '@hestia/model';
import { ESTILO_DESENHO_DETALHAMENTO, larguraTextoMm, textoCota, textoCotaMm } from './estilo.ts';
import { Pincel, caixasSeCruzam, type CaixaTextoMm } from './pincel.ts';
import { textoEscalaImpresso, tx } from './textos.ts';
import type { DesenhoDetalhe } from './tipos.ts';
import type { ContextoLaje } from './laje.ts';
import { abreviacaoDirecaoDaLaje, cortesDaLaaje, type EixoCorte, type PlanoCorte } from './lajeCorte.ts';
import {
  type ApoioCorte,
  type Intervalo,
  type ItemNoCorte,
  type LayoutCorte,
  apoiosNoCorte,
  chamadaNoCorte,
  cruzaSegmentos,
  extrairBarrasNoCorte,
  planejarLayoutCorte,
  pontoDoCorte,
  pontoNoPerfil,
  recortarPolilinha,
  segmentoCruzaCaixa,
} from './lajeCorteGeometria.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

/** Corte local: só o trecho em volta de um apoio; `cortado` diz que lado da janela interrompe a laje. */
export interface CorteLocal {
  plano: PlanoCorte;
  cortado: readonly [boolean, boolean];
}

/** Corte local: escala, quanto do pilar aparece antes da interrupção e a sobra além da borda da laje. */
const ESCALA_CORTE_LOCAL = 25, PILAR_APARENTE_M = 0.3, SOBRA_LOCAL_M = 0.3;

/** Corte da laje pela linha definida em planta: concreto nos trechos da linha, apoios, barras que cruzam/coincidem e chamadas. */
export function desenharCorte(c: ContextoLaje, eixo: EixoCorte = 'u', local?: CorteLocal): DesenhoDetalhe {
  const { lang, perfil } = c.base;
  const escala = local ? Math.max(c.escalaCorte, ESCALA_CORTE_LOCAL) : c.escalaCorte;
  const p = new Pincel(escala, perfil);
  const letra = eixo === 'u' ? 'A' : 'B';
  const plano = local?.plano ?? cortesDaLaaje(c)[letra];
  const T = c.espessura;
  const W = plano.max - plano.min;
  const { itens, emendas } = extrairBarrasNoCorte(c, plano);
  const apoios = apoiosNoCorte(c, plano);

  // Eventos que o corte quebrado não pode omitir: pontas, apoios e emendas.
  const eventos: Intervalo[] = [];
  for (const [lo, hi] of plano.intervalos) {
    const a = lo - plano.min;
    const b = hi - plano.min;
    const borda = Math.min(0.12, (b - a) / 4);
    if (borda > 1e-6) {
      eventos.push({ a: a - borda, b: a + borda }, { a: b - borda, b: b + borda });
    }
  }
  for (const s of apoios) {
    const pad = Math.min(0.05, Math.max(0, (s.s1 - s.s0) * 0.25));
    eventos.push({ a: s.s0 - pad, b: s.s1 + pad });
  }
  for (const e of emendas) eventos.push({ a: e.a - 0.04, b: e.b + 0.04 });

  let layout = local ? layoutDaJanela(W, local.cortado) : planejarLayoutCorte(W, escala, eventos);
  for (let iter = 0; !local && iter < Math.min(12, itens.length + 1); iter++) {
    let faltou: number | null = null;
    for (const item of itens) {
      const visivel = item.barras.some((b) => {
        if (b.perfil) {
          for (let i = 0; i + 1 < b.perfil.length && faltou === null; i++) {
            const a = b.perfil[i]!;
            const c2 = b.perfil[i + 1]!;
            const xmin = Math.min(a.x, c2.x);
            const xmax = Math.max(a.x, c2.x);
            if (layout.trechos.some((t) => t.b >= xmin - 1e-9 && t.a <= xmax + 1e-9)) return true;
          }
          return layout.contem(b.perfil[0]!.x);
        }
        return b.pontos.some((q) => layout.contem(q.x));
      });
      if (!visivel) {
        const q = item.barras[0]!;
        faltou = q.perfil ? q.perfil[0]!.x : q.pontos[0]!.x;
        break;
      }
    }
    if (faltou === null) break;
    eventos.push({ a: faltou - 0.05, b: faltou + 0.05 });
    layout = planejarLayoutCorte(W, escala, eventos);
  }

  // Apoios primeiro (o concreto da laje cobre o topo da viga).
  const obstaculos: { a: Vec2; b: Vec2; item?: string }[] = [];
  const rectApoio = (s: ApoioCorte, y0: number, y1: number): Vec2[] => {
    const x0 = layout.paraX(s.s0);
    const x1 = layout.paraX(s.s1);
    return [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
  };
  for (const s of apoios) {
    // No corte local o pilar aparece só num toco, com interrupção.
    const interrompido = local !== undefined && s.z0 < -PILAR_APARENTE_M;
    const rect = rectApoio(s, interrompido ? -PILAR_APARENTE_M : Math.min(s.z0, 0), Math.max(s.z1, T));
    p.preencher(rect, p.paleta.concreto);
    if (interrompido) {
      p.linha('contorno-concreto', [rect[0]!, rect[3]!, rect[2]!, rect[1]!]);
      p.ruptura(rect[0]!.x, rect[1]!.x, -PILAR_APARENTE_M);
    } else p.linha('contorno-concreto', rect, { closed: true });
    for (let i = 0; i < rect.length; i++) obstaculos.push({ a: rect[i]!, b: rect[(i + 1) % rect.length]!, item: 'apoio' });
  }

  // Concreto da laje e linhas de ruptura nos trechos omitidos.
  if (!layout.quebrado) {
    for (const [a, b] of plano.intervalos) {
      const x0 = a - plano.min;
      const x1 = b - plano.min;
      const corpo: Vec2[] = [{ x: x0, y: 0 }, { x: x1, y: 0 }, { x: x1, y: T }, { x: x0, y: T }];
      p.preencher(corpo, p.paleta.concreto);
      p.linha('contorno-concreto', corpo, { closed: true });
      for (let i = 0; i < corpo.length; i++) obstaculos.push({ a: corpo[i]!, b: corpo[(i + 1) % corpo.length]!, item: 'concreto' });
    }
  } else {
    for (const [a, b] of plano.intervalos) {
      const ca = a - plano.min;
      const cb = b - plano.min;
      for (const t of layout.trechos) {
        const lo = Math.max(ca, t.a);
        const hi = Math.min(cb, t.b);
        if (hi - lo <= 1e-6) continue;
        const x0 = layout.paraX(lo);
        const x1 = layout.paraX(hi);
        const corpo: Vec2[] = [{ x: x0, y: 0 }, { x: x1, y: 0 }, { x: x1, y: T }, { x: x0, y: T }];
        p.preencher(corpo, p.paleta.concreto);
        p.seg('contorno-concreto', { x: x0, y: 0 }, { x: x1, y: 0 });
        p.seg('contorno-concreto', { x: x0, y: T }, { x: x1, y: T });
        obstaculos.push({ a: { x: x0, y: 0 }, b: { x: x1, y: 0 }, item: 'concreto' }, { a: { x: x0, y: T }, b: { x: x1, y: T }, item: 'concreto' });
        const bordaRealEsq = Math.abs(lo - ca) <= 1e-6 && !(local?.cortado[0] && ca <= 1e-6);
        const bordaRealDir = Math.abs(hi - cb) <= 1e-6 && !(local?.cortado[1] && cb >= W - 1e-6);
        if (bordaRealEsq) {
          p.seg('contorno-concreto', { x: x0, y: 0 }, { x: x0, y: T });
          obstaculos.push({ a: { x: x0, y: 0 }, b: { x: x0, y: T }, item: 'concreto' });
        } else {
          const r = p.rupturaV(x0, 0, T);
          for (let i = 0; i + 1 < r.length; i++) obstaculos.push({ a: r[i]!, b: r[i + 1]!, item: 'ruptura' });
        }
        if (bordaRealDir) {
          p.seg('contorno-concreto', { x: x1, y: 0 }, { x: x1, y: T });
          obstaculos.push({ a: { x: x1, y: 0 }, b: { x: x1, y: T }, item: 'concreto' });
        } else {
          const r = p.rupturaV(x1, 0, T);
          for (let i = 0; i + 1 < r.length; i++) obstaculos.push({ a: r[i]!, b: r[i + 1]!, item: 'ruptura' });
        }
      }
    }
  }

  // Laje vizinha que a barra atravessa: o trecho dela aparece no seu nível até um pouco além da barra, com ruptura.
  let barMin = Infinity;
  let barMax = -Infinity;
  for (const item of itens) {
    for (const b of item.barras) {
      for (const q of b.perfil ?? b.pontos) {
        if (q.x < barMin) barMin = q.x;
        if (q.x > barMax) barMax = q.x;
      }
    }
  }
  if (local) [barMin, barMax] = [Math.max(barMin, -0.2), Math.min(barMax, W + 0.2)];
  const Wplano = plano.max - plano.min;
  const lateral = (poly: readonly Vec2[], eixo: 'u' | 'v', pos: number): [number, number] | null => {
    const vals: number[] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!;
      const b = poly[(i + 1) % poly.length]!;
      const ca = eixo === 'u' ? a.y : a.x;
      const cb = eixo === 'u' ? b.y : b.x;
      if ((ca > pos) !== (cb > pos)) {
        const t = (pos - ca) / (cb - ca);
        vals.push((eixo === 'u' ? a.x : a.y) + ((eixo === 'u' ? b.x : b.y) - (eixo === 'u' ? a.x : a.y)) * t);
      }
    }
    if (vals.length < 2) return null;
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    return hi - lo > 1e-4 ? [lo, hi] : null;
  };
  const project = c.project;
  for (const s of Object.values(project.elements)) {
    if (!s || !isSlab(s) || s.id === c.slab.id || s.levelId !== c.slab.levelId) continue;
    const poly = s.boundary.map((q) => c.local(q));
    const iv = lateral(poly, plano.eixo, plano.posicao);
    if (!iv) continue;
    const lo = iv[0] - plano.min;
    const hi = iv[1] - plano.min;
    if (hi < -0.3 || lo > Wplano + 0.3) continue;
    let a = lo;
    let b = hi;
    let desenhar = false;
    if (lo >= Wplano - 0.25 && barMax > Wplano + 1e-4) {
      a = Math.max(lo, Wplano - 0.02);
      b = Math.min(hi, Math.max(Wplano + 0.15, barMax + 0.15));
      desenhar = b > a + 1e-5;
    } else if (hi <= 0.25 && barMin < -1e-4) {
      b = Math.min(hi, 0.02);
      a = Math.max(lo, Math.min(-0.15, barMin - 0.15));
      desenhar = b > a + 1e-5;
    } else if (lo >= Wplano - 0.25 && lo < Wplano + 0.05) {
      // mesmo sem barra além da face, a laje vizinha aparece até a ruptura curta
      b = Math.min(hi, lo + 0.35);
      desenhar = b > a + 1e-5;
    } else if (hi <= 0.25 && hi > -0.05) {
      a = Math.max(lo, hi - 0.35);
      desenhar = b > a + 1e-5;
    }
    if (desenhar) {
      // topo no nível da laje vizinha (inclui inclinação quando houver)
      const mid = { x: (a + b) / 2, y: 0 };
      const midLocal = plano.eixo === 'u' ? { x: plano.min + mid.x, y: plano.posicao } : { x: plano.posicao, y: plano.min + mid.x };
      const w = c.mundo(midLocal);
      const desn = s.slope ? slabRiseAt(s.slope, w) : 0;
      const tipo = project.slabTypes[s.typeId];
      // Vizinha pelo topo estrutural, a mesma referência da própria laje: acabamento não vira degrau.
      const faixa = tipo ? faixaEstrutural(tipo) : { recuo: 0, espessura: c.espessura };
      const topo = levelElevation(project, s.levelId) + s.heightOffset + desn - faixa.recuo - c.zBase;
      const z0 = topo - faixa.espessura;
      const z1 = topo;
      const p0d = layout.paraX(a);
      const p1d = layout.paraX(b);
      const corp: Vec2[] = [{ x: p0d, y: z0 }, { x: p1d, y: z0 }, { x: p1d, y: z1 }, { x: p0d, y: z1 }];
      p.preencher(corp, p.paleta.concreto);
      p.seg('contorno-concreto', { x: p0d, y: z1 }, { x: p1d, y: z1 });
      p.seg('contorno-concreto', { x: p0d, y: z0 }, { x: p1d, y: z0 });
      p.seg('contorno-concreto', { x: p0d, y: z0 }, { x: p0d, y: z1 });
      p.rupturaV(p1d, z0, z1);
      obstaculos.push(
        { a: { x: p0d, y: z1 }, b: { x: p1d, y: z1 }, item: 'concreto' },
        { a: { x: p0d, y: z0 }, b: { x: p1d, y: z0 }, item: 'concreto' },
        { a: { x: p0d, y: z0 }, b: { x: p0d, y: z1 }, item: 'concreto' },
      );
    }
  }

  // Barras do corte, recortadas nos trechos mantidos.
  interface DesenhadoItem {
    item: ItemNoCorte;
    perfis: Vec2[][];
    pontos: Vec2[];
  }
  const desenhados: DesenhadoItem[] = [];
  for (const item of itens) {
    const perfis: Vec2[][] = [];
    const pontos: Vec2[] = [];
    for (const b of item.barras) {
      if (b.perfil) {
        for (const linha of recortarPolilinha(b.perfil, layout)) {
          if (linha.length < 2) continue;
          p.linha(item.papel, linha);
          perfis.push(linha);
          for (let i = 0; i + 1 < linha.length; i++) obstaculos.push({ a: linha[i]!, b: linha[i + 1]!, item: `${item.grupo.posicao.numero}:${item.dir}:${item.face}` });
        }
      } else {
        for (const q of b.pontos) {
          if (!layout.contem(q.x)) continue;
          const ponto = { x: layout.paraX(q.x), y: q.y };
          if (pontos.some((o) => Math.hypot(o.x - ponto.x, o.y - ponto.y) < 1e-6)) continue;
          pontos.push(ponto);
          pontoDoCorte(p, ponto, item.raio, item.papel === 'barra-negativa' ? p.paleta.negativa : p.paleta.barra);
        }
      }
    }
    if (perfis.length > 0 || pontos.length > 0) desenhados.push({ item, perfis, pontos });
  }

  // Nomes dos apoios cortados, abaixo de cada um (evitando texto já posto e as peças).
  for (const s of apoios) {
    const x0 = layout.paraX(s.s0);
    const x1 = layout.paraX(s.s1);
    const z0 = Math.max(Math.min(s.z0, 0), local ? -PILAR_APARENTE_M : -Infinity);
    const yBase = z0 - p.m(1.2);
    const w = p.m(larguraTextoMm(s.marca, E.texto.notaMm));
    const h = p.m(E.texto.notaMm * 0.8);
    const cands: Vec2[] = [];
    for (const k of [0, 1, 2, 3]) {
      const y = yBase - h - k * (h + p.m(1));
      cands.push({ x: x0 - w / 2 + (x1 - x0) / 2, y }, { x: x0 - w, y }, { x: x1, y }, { x: (x0 + x1) / 2 - w / 2, y });
    }
    const caixaFree = (at: Vec2): CaixaTextoMm => ({ x0: at.x, y0: at.y, x1: at.x + w, y1: at.y + h });
    const ocupado = (box: CaixaTextoMm): boolean =>
      p.caixasDeTexto().some((o) => caixasSeCruzam(box, o, p.m(0.6))) ||
      obstaculos.some((o) => segmentoCruzaCaixa(o.a, o.b, box, p.m(0.4)));
    const at = cands.find((q) => !ocupado(caixaFree(q))) ?? cands[0]!;
    p.texto(at, s.marca, { fontMm: E.texto.notaMm });
  }

  // Chamadas perto da própria barra: cada uma sai de um ponto da sua barra (ou perto do ponto cortado), com líder curto.
  interface Alvo { texto: string; lado: 'cima' | 'baixo'; ancoras: Vec2[]; itemId: string }
  const alvos: Alvo[] = [];
  for (const d of desenhados) {
    const { item } = d;
    const texto = `${chamadaNoCorte(item.grupo.posicao, lang)} (${tx(lang, item.face === 'sup' ? 'abrevSup' : 'abrevInf')} ${abreviacaoDirecaoDaLaje(c.giro, item.dir, lang)})`;
    const fracs = [0.5, 0.25, 0.75, 0.1, 0.9, 0.4, 0.6, 0.05, 0.95, 0.33, 0.67, 0.15, 0.85, 0.2, 0.8];
    const ancoras: Vec2[] = [];
    const addAncora = (q: Vec2): void => {
      if (!ancoras.some((o) => Math.hypot(o.x - q.x, o.y - q.y) < 1e-6)) ancoras.push(q);
    };
    for (const linha of d.perfis) {
      for (const f of fracs) addAncora(pontoNoPerfil(linha, f));
    }
    if (d.pontos.length > 0) {
      const ord = [...d.pontos].sort((a, b) => a.x - b.x);
      const limite = Math.min(ord.length, 80);
      const passo = Math.max(1, Math.floor(ord.length / limite));
      for (let i = 0; i < ord.length && ancoras.length < 100; i += passo) addAncora(ord[i]!);
      if (ancoras.length === 0) addAncora(ord[Math.floor(ord.length / 2)]!);
    }
    if (ancoras.length === 0) continue;
    alvos.push({ texto, lado: item.face === 'sup' ? 'cima' : 'baixo', ancoras, itemId: `${item.grupo.posicao.numero}:${item.dir}:${item.face}` });
  }

  const hTxt = p.m(E.texto.corpoMm * 0.8);
  const gapLado = p.m(1.4);
  const gapLinha = p.m(1.4);
  const passoLinha = hTxt + gapLinha;
  const caixasTexto: CaixaTextoMm[] = [];
  const lideres: { a: Vec2; b: Vec2 }[] = [];
  const larguraDesenho = layout.larguraM;
  const encaixaNaLargura = (box: CaixaTextoMm): number => Math.max(0, -box.x0) - Math.max(0, box.x1 - larguraDesenho);
  const caixaColide = (box: CaixaTextoMm, itemId: string, lider: { a: Vec2; b: Vec2 }): number => {
    let col = 0;
    const folgaTxt = p.m(0.7);
    for (const o of p.caixasDeTexto()) if (caixasSeCruzam(box, o, folgaTxt)) col += 1;
    for (const o of caixasTexto) if (caixasSeCruzam(box, o, folgaTxt)) col += 1;
    const folgaSeg = p.m(0.35);
    for (const seg of obstaculos) if (segmentoCruzaCaixa(seg.a, seg.b, box, folgaSeg)) col += 1;
    // Da própria posição só vale o trecho de onde o líder sai: o gancho dela também não pode ser cruzado.
    const origem = { x0: lider.a.x - 0.01, y0: lider.a.y - 0.01, x1: lider.a.x + 0.01, y1: lider.a.y + 0.01 };
    for (const seg of obstaculos) {
      if (seg.item === 'concreto' || seg.item === 'ruptura' || (seg.item === itemId && segmentoCruzaCaixa(seg.a, seg.b, origem, 0))) continue;
      if (cruzaSegmentos(lider.a, lider.b, seg.a, seg.b)) col += 1;
    }
    for (const l of lideres) if (cruzaSegmentos(lider.a, lider.b, l.a, l.b)) col += 1;
    return col;
  };
  // Deslocamentos reais (m) da caixa ao lado da âncora para o líder contornar outra barra sem cruzá-la.
  const desvios = [0, 0.03, -0.03, 0.06, -0.06, 0.1, -0.1, 0.15, -0.15, 0.22, -0.22, 0.3, -0.3, 0.45, -0.45];
  for (const alvo of alvos) {
    const wTxt = p.m(larguraTextoMm(alvo.texto, E.texto.corpoMm));
    let melhor: { at: Vec2; box: CaixaTextoMm; lider: { a: Vec2; b: Vec2 }; custo: number; col: number } | null = null;
    const maxLinhas = 18;
    const candidatoX = (ancora: Vec2, desvio: number): number => {
      if (desvio === 0) return ancora.x - wTxt / 2;
      // Deslocado: a caixa fica inteira ao lado da âncora, com o líder saindo na diagonal quando precisa desviar de
      // outra barra (o trecho vertical livre entre os desenhos continua sendo preferido).
      return desvio > 0 ? ancora.x + desvio : ancora.x - wTxt - Math.abs(desvio);
    };
    const candidato = (ancora: Vec2, desvio: number, cy: number, acima: boolean): { at: Vec2; box: CaixaTextoMm; lider: { a: Vec2; b: Vec2 } } => {
      let xTxt = candidatoX(ancora, desvio);
      const caixa = (): CaixaTextoMm => ({ x0: xTxt, y0: cy, x1: xTxt + wTxt, y1: cy + hTxt });
      if (encaixaNaLargura(caixa()) > 0) xTxt = Math.max(wTxt / 2, Math.min(larguraDesenho - wTxt / 2, xTxt + wTxt / 2)) - wTxt / 2;
      const box = caixa();
      const b = { x: Math.max(box.x0, Math.min(box.x1, ancora.x)), y: acima ? box.y0 : box.y1 };
      return { at: { x: xTxt, y: cy }, box, lider: { a: ancora, b } };
    };
    for (let linha = 0; linha < maxLinhas; linha++) {
      for (const ancora of alvo.ancoras) {
        for (const desvio of desvios) {
          const cy = alvo.lado === 'cima' ? T + gapLado + linha * passoLinha : -gapLado - hTxt - linha * passoLinha;
          const { at, box, lider } = candidato(ancora, desvio, cy, alvo.lado === 'cima');
          const custo = Math.hypot(lider.b.x - lider.a.x, lider.b.y - lider.a.y) + linha * 0.001;
          if (melhor && melhor.col === 0 && custo >= melhor.custo) continue;
          const col = caixaColide(box, alvo.itemId, lider);
          if (!melhor || col < melhor.col || (col === melhor.col && custo < melhor.custo)) {
            melhor = { at, box, lider, custo, col };
            if (col === 0 && linha === 0 && desvio === 0) break;
          }
        }
        if (melhor && melhor.col === 0 && linha === 0) break;
      }
      if (melhor && melhor.col === 0) break;
    }
    // Barra encoberta por outra que corre o corte inteiro: o texto vai para dentro da espessura, entre as camadas.
    for (let k = 1; k <= 4 && melhor && melhor.col > 0; k++) {
      for (const ancora of alvo.ancoras) {
        for (const desvio of desvios) {
          const c2 = candidato(ancora, desvio, alvo.lado === 'cima' ? ancora.y - k * gapLado - hTxt : ancora.y + k * gapLado, alvo.lado !== 'cima');
          if (melhor.col > 0 && caixaColide(c2.box, alvo.itemId, c2.lider) === 0) melhor = { ...c2, custo: 0, col: 0 };
        }
      }
    }
    if (!melhor) continue;
    p.linha('lider', [melhor.lider.a, melhor.lider.b]);
    p.texto({ x: melhor.at.x, y: melhor.at.y }, alvo.texto, { fontMm: E.texto.corpoMm });
    caixasTexto.push(melhor.box);
    lideres.push(melhor.lider);
  }

  // Cotas: espessura à esquerda (fora dos textos) e comprimento total verdadeiro abaixo de tudo.
  // No corte local o apoio passa da borda da laje: a cota da espessura fica fora dele.
  p.cotaV(0, T, (local ? Math.min(0, p.caixa().minX) : 0) - p.m(6), textoCotaMm(T * 1000, lang), { lado: 'esq' });
  const cbA = p.caixa();
  const yCota = Math.min(-p.m(6), cbA.minY - p.m(5));
  // A janela do corte local não é uma medida da laje.
  if (!local) p.cotaH(0, layout.larguraM, yCota, textoCota(W), { abaixo: true });

  const faces = new Set(desenhados.map((d) => d.item.face));
  const nome = `${c.base.marca} ${tx(lang, 'corte')} ${letra}${faces.size > 1 ? ` (${tx(lang, 'positivaENegativa')})` : ''}`;
  const cb = p.caixa();
  p.titulo({ x: 0, y: cb.maxY + p.m(E.texto.tituloMm + 6) }, nome, textoEscalaImpresso(lang, escala));
  return { id: `corte-${letra}`, tipo: 'corte', titulo: nome, escala, textoEscala: textoEscalaImpresso(lang, escala), lista: p.lista(), caixa: p.caixa() };
}

/** Janela de um corte local: nada é comprimido; o que passa do lado interrompido é recortado. */
function layoutDaJanela(W: number, cortado: readonly [boolean, boolean]): LayoutCorte {
  const a = cortado[0] ? 0 : -SOBRA_LOCAL_M;
  const b = cortado[1] ? W : W + SOBRA_LOCAL_M;
  return { quebrado: true, trechos: [{ a, b, x: a }], gapM: 0, larguraM: W, contem: (s) => s >= a - 1e-9 && s <= b + 1e-9, paraX: (s) => s };
}
