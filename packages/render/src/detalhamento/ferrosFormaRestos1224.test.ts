import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  columnElevationSpan,
  footingElevationSpan,
  formaDaPosicao,
  formaTrechosDaBarra,
  migrateProject,
  pileElevationSpan,
  posicoesComBarrasDoElemento,
  type ArmaduraBarra,
  type Project,
} from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import { quadroPlanta } from './baseElemento.ts';
import { alturaDaForma, desenharFormaNaCelula } from './formaCelula.ts';
import { desenharDetalheDobramento } from './formaDetalhe.ts';
import { cantoDoCaminhoEstribo, ladosNaFormaEstribo } from './formaEstribo.ts';
import type { FormaTrechos } from './formaTrechos.ts';
import { Pincel } from './pincel.ts';
import { quadroDaViga } from './vigaDados.ts';
import { detalharPilar, detalharViga, marcasIguaisDoElemento } from './index.ts';

const PT = { lang: 'pt' as const, perfil: 'cor' as const };
const vitrine = migrateProject(JSON.parse(readFileSync(new URL('../../../../modelos/casa-vitrine-estrutural.hestia.json', import.meta.url), 'utf8'))) as Project;

const ehEstriboRetangular = (f: FormaTrechos | null): f is FormaTrechos =>
  !!f && f.trechos.length === 6 && f.dobras.length === 5 && f.dobras[0]!.anguloGraus > 0 && f.dobras[4]!.anguloGraus > 0 && f.dobras.slice(1, 4).every((d) => Math.abs(d.anguloGraus - 90) < 3);

/** Projeta o caminho 3D da barra na mesma vista da seção/planta do elemento. */
function projetarNaVistaDaSecao(p: Project, e: Record<string, unknown>, barra: ArmaduraBarra): Vec2[] {
  const kind = e.kind as string;
  if (kind === 'column') {
    const col = e as never;
    const span = columnElevationSpan(p, col);
    const proj = quadroPlanta((e as { at: { x: number; y: number } }).at, (e as { rotation?: number }).rotation ?? 0, span.z0);
    return barra.pontos.map((q) => { const r = proj(q); return { x: r.u, y: r.v }; });
  }
  if (kind === 'beam') {
    const beam = e as never;
    const q = quadroDaViga(p, beam, p.beamTypes![e.typeId as string]!);
    return barra.pontos.map((pt) => { const r = q.proj(pt); return { x: -r.n, y: r.h }; });
  }
  if (kind === 'footing') {
    const f = e as never;
    const span = footingElevationSpan(p, f, p.footingTypes![e.typeId as string]!);
    const proj = quadroPlanta((e as { at: { x: number; y: number } }).at, (e as { rotation?: number }).rotation ?? 0, span.z0, {
      x: (e as { eccentricityX?: number }).eccentricityX ?? 0,
      y: (e as { eccentricityY?: number }).eccentricityY ?? 0,
    });
    const locais = barra.pontos.map((q) => proj(q));
    const ext = (k: 'u' | 'v' | 'z'): number => Math.max(...locais.map((q) => q[k])) - Math.min(...locais.map((q) => q[k]));
    if (ext('z') < 1e-6) return locais.map((q) => ({ x: q.u, y: q.v }));
    if (ext('v') < 1e-6) return locais.map((q) => ({ x: q.u, y: q.z }));
    return locais.map((q) => ({ x: q.v, y: q.z }));
  }
  if (kind === 'pile') {
    const pile = e as never;
    const span = pileElevationSpan(p, pile);
    const proj = quadroPlanta((e as { at: { x: number; y: number } }).at, (e as { rotation?: number }).rotation ?? 0, span.z0);
    return barra.pontos.map((q) => { const r = proj(q); return { x: r.u, y: r.v }; });
  }
  return [];
}

const caixaDoLabel = (l: ReturnType<Pincel['lista']>['labels'][number]) => {
  const font = (l.papel?.fontMm ?? 2.1) / 1000;
  const tw = l.text.length * font * 0.56;
  const x0 = l.center ? l.at.x - tw / 2 : l.at.x;
  return { x0, x1: x0 + tw, y0: l.at.y, y1: l.at.y + font * 0.8, font };
};

const cruzaCaixas = (a: { x0: number; x1: number; y0: number; y1: number }, b: { x0: number; x1: number; y0: number; y1: number }, folga = 0): boolean =>
  a.x0 - folga < b.x1 && b.x0 - folga < a.x1 && a.y0 - folga < b.y1 && b.y0 - folga < a.y1;

const segmentoTocaCaixa = (a: Vec2, b: Vec2, c: { x0: number; x1: number; y0: number; y1: number }, folga = 0): boolean => {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const p = [-dx, dx, -dy, dy];
  const q = [a.x - (c.x0 - folga), c.x1 + folga - a.x, a.y - (c.y0 - folga), c.y1 + folga - a.y];
  for (let i = 0; i < 4; i++) {
    if (Math.abs(p[i]!) < 1e-12) {
      if (q[i]! < 0) return false;
      continue;
    }
    const t = q[i]! / p[i]!;
    if (p[i]! < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return false;
  }
  return true;
};

const distanciaAoSegmento = (q: Vec2, a: Vec2, b: Vec2): number => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / l2));
  return Math.hypot(q.x - (a.x + dx * t), q.y - (a.y + dy * t));
};

function celulaDe(f: FormaTrechos): ReturnType<Pincel['lista']> {
  const p = new Pincel(1, 'mono');
  desenharFormaNaCelula(p, f, { x0: 0, y0: 0, x1: 52, y1: alturaDaForma(f) }, 'forma', 'pt');
  return p.lista();
}
const tracoDaForma = (L: ReturnType<Pincel['lista']>) => L.strokes.find((s) => s.pts.length > 2)!;

const barraReta = (pontos: [number, number, number][], bitolaMm = 8): ArmaduraBarra => ({
  id: 'b',
  papel: 'longitudinal',
  bitolaMm,
  material: 'CA-50',
  pontos,
  comprimentoM: pontos.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - pontos[i]![0], q[1] - pontos[i]![1], q[2] - pontos[i]![2]), 0),
  pesoKg: 0,
});

describe('ferros-forma: canto do gancho e textos da célula', () => {
  it('canto do estribo retangular: forma grande, célula e pequeno iguais ao caminho 3D projetado na vista da seção', () => {
    const contados = { pos: 0, canto: 0 };
    for (const e of Object.values(vitrine.elements) as unknown as Record<string, unknown>[]) {
      if (!e) continue;
      const vistaOk = ['column', 'beam', 'footing', 'pile'].includes(e.kind as string);
      if (!vistaOk) continue;
      for (const pc of posicoesComBarrasDoElemento(vitrine, e.id as string)) {
        if (!pc.barra) continue;
        const f = formaDaPosicao(pc.barra, pc.posicao.comprimentoUnitarioCm);
        if (!ehEstriboRetangular(f)) continue;
        contados.pos++;
        const projetado = projetarNaVistaDaSecao(vitrine, e, pc.barra);
        const esperado = cantoDoCaminhoEstribo(projetado);
        expect(esperado, `${e.id} N${pc.posicao.numero}`).not.toBeNull();
        const lados = ladosNaFormaEstribo(f);
        expect(lados?.canto, `${e.id} N${pc.posicao.numero} lados/forma`).toBe(esperado);
        // Desenho grande (detalhe de dobramento).
        const det = desenharDetalheDobramento(pc.posicao, pc.barra, 'pt', 'mono')!;
        const tracoGrande = det.lista.strokes.find((s) => s.role === 'estribo-corte')!;
        expect(cantoDoCaminhoEstribo(tracoGrande.pts), `${e.id} N${pc.posicao.numero} grande`).toBe(esperado);
        // Célula da tabela de ferros.
        const L = celulaDe(f);
        const tracoCelula = tracoDaForma(L);
        expect(cantoDoCaminhoEstribo(tracoCelula.pts), `${e.id} N${pc.posicao.numero} célula`).toBe(esperado);
        contados.canto++;
      }
    }
    expect(contados.pos).toBeGreaterThan(80);
  });

  it('P1=P2=P14 e V1: seção, desenho pequeno, grande e célula no mesmo canto da projeção 3D', () => {
    for (const marca of ['P1', 'P2', 'P14', 'V1']) {
      const el = Object.values(vitrine.elements).find((e) => e && (((e as { marca?: string }).marca ?? (e as { mark?: string }).mark) === marca))! as { id: string; kind: string; marca?: string };
      const det = el.kind === 'column'
        ? detalharPilar(vitrine, el.id, { ...PT, marcasIguais: marcasIguaisDoElemento(vitrine, el.id) })
        : detalharViga(vitrine, el.id, { ...PT, marcasIguais: marcasIguaisDoElemento(vitrine, el.id) });
      const pc = posicoesComBarrasDoElemento(vitrine, el.id).find((x) => {
        const f = x.barra ? formaDaPosicao(x.barra, x.posicao.comprimentoUnitarioCm) : null;
        return ehEstriboRetangular(f);
      })!;
      const esperado = cantoDoCaminhoEstribo(projetarNaVistaDaSecao(vitrine, el as unknown as Record<string, unknown>, pc.barra!))!;
      const secoes = det.desenhos.filter((d) => el.kind === 'column' ? d.id.startsWith('secao-lance-') : /^corte-/.test(d.id));
      expect(secoes.length, marca).toBeGreaterThan(0);
      for (const s of secoes) {
        const tracos = s.lista.strokes.filter((x) => x.role === 'estribo-corte' && x.pts.length > 10);
        expect(tracos.length, `${marca} ${s.id}`).toBe(2);
        expect(cantoDoCaminhoEstribo(tracos[0]!.pts), `${marca} ${s.id} seção`).toBe(esperado);
        expect(cantoDoCaminhoEstribo(tracos[1]!.pts), `${marca} ${s.id} pequeno`).toBe(esperado);
      }
      if (el.kind === 'column') {
        // O estribo que a seção já desdobra por completo não repete num detalhe solto: o desenho junto da seção é
        // conferido nos dois traços da própria seção (loop e desdobrado), acima, com o mesmo canto da projeção 3D.
        expect(det.desenhos.some((d) => d.id === `forma-N${pc.posicao.numero}`), `${marca} estribo repetido`).toBe(false);
      } else {
        const grande = det.desenhos.find((d) => d.id === `forma-N${pc.posicao.numero}`)!;
        expect(grande, `${marca} grande`).toBeDefined();
        expect(cantoDoCaminhoEstribo(grande.lista.strokes.find((x) => x.role === 'estribo-corte')!.pts), `${marca} grande`).toBe(esperado);
      }
      const f = formaDaPosicao(pc.barra!, pc.posicao.comprimentoUnitarioCm)!;
      const L = celulaDe(f);
      expect(cantoDoCaminhoEstribo(tracoDaForma(L).pts), `${marca} célula`).toBe(esperado);
      // A função de forma do render também devolve o mesmo canto.
      expect(ladosNaFormaEstribo(f)?.canto).toBe(esperado);
    }
  });

  it('barra reta: comprimento com 0,5 mm de folga da linha da barra', () => {
    for (const cm of [94, 863]) {
      const f = formaTrechosDaBarra(barraReta([[0, 0, 0], [cm / 100, 0, 0]]))!;
      const L = celulaDe(f);
      const label = L.labels.find((l) => l.text === String(cm))!;
      expect(label).toBeTruthy();
      const linha = L.strokes.find((s) => s.role === 'forma')!;
      const yLinha = linha.pts[0]!.y;
      const caixa = caixaDoLabel(label);
      const folgaMm = (caixa.y0 - yLinha) * 1000;
      expect(folgaMm).toBeGreaterThanOrEqual(0.5 - 1e-6);
      expect(folgaMm).toBeLessThan(0.6);
    }
  });

  it('arranque S1 N4 e B1 N10: cada ângulo fica junto do próprio vértice, sem cruzar a barra', () => {
    for (const [marca, num] of [['S1', 4], ['B1', 10]] as const) {
      const el = Object.values(vitrine.elements).find((e) => e && (((e as { marca?: string }).marca ?? (e as { mark?: string }).mark) === marca))! as { id: string };
      const pc = posicoesComBarrasDoElemento(vitrine, el.id).find((x) => x.posicao.numero === num)!;
      const f = formaDaPosicao(pc.barra!, pc.posicao.comprimentoUnitarioCm)!;
      const L = celulaDe(f);
      const forma = tracoDaForma(L);
      const segs = forma.pts.slice(1).map((q, i) => [forma.pts[i]!, q] as const);
      const angulos = L.labels.filter((l) => /°$/.test(l.text));
      expect(angulos.filter((l) => l.text === '9,5°').length, `${marca} N${num}`).toBeGreaterThanOrEqual(1);
      for (const l of angulos) {
        const c = caixaDoLabel(l);
        const centro = { x: (c.x0 + c.x1) / 2, y: (c.y0 + c.y1) / 2 };
        const dMin = Math.min(...segs.map(([a, b]) => distanciaAoSegmento(centro, a, b)));
        expect(dMin, `${marca} N${num} ${l.text}`).toBeLessThanOrEqual(3.2 / 1000);
        expect(segs.some(([a, b]) => segmentoTocaCaixa(a, b, c)), `${marca} N${num} ${l.text} cruza barra`).toBe(false);
      }
      const nove = L.labels.filter((l) => l.text === '9,5°');
      if (nove.length === 2) {
        const cs = nove.map(caixaDoLabel);
        expect(cruzaCaixas(cs[0]!, cs[1]!, -1e-6), `${marca} N${num} 9,5° sobrepostos`).toBe(false);
      }
    }
  });

  it('estribo na célula: cota do gancho dentro do estribo e sem encostar na linha', () => {
    for (const e of Object.values(vitrine.elements) as unknown as Record<string, unknown>[]) {
      if (!e) continue;
      for (const pc of posicoesComBarrasDoElemento(vitrine, e.id as string)) {
        if (!pc.barra) continue;
        const f = formaDaPosicao(pc.barra, pc.posicao.comprimentoUnitarioCm);
        if (!ehEstriboRetangular(f)) continue;
        const L = celulaDe(f);
        const traco = tracoDaForma(L);
        const xs = traco.pts.map((q) => q.x);
        const ys = traco.pts.map((q) => q.y);
        const bbox = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
        const label = L.labels[L.labels.length - 1]!;
        expect(label.text, `${e.id} N${pc.posicao.numero}`).toBe(f.trechos[0]!.cm % 1 === 0 ? String(f.trechos[0]!.cm) : f.trechos[0]!.cm.toFixed(1).replace('.', ','));
        const c = caixaDoLabel(label);
        expect(c.x0, `${e.id} N${pc.posicao.numero} dentro esq`).toBeGreaterThanOrEqual(bbox.x0 - 1e-6);
        expect(c.x1, `${e.id} N${pc.posicao.numero} dentro dir`).toBeLessThanOrEqual(bbox.x1 + 1e-6);
        expect(c.y0, `${e.id} N${pc.posicao.numero} dentro baixo`).toBeGreaterThanOrEqual(bbox.y0 - 1e-6);
        expect(c.y1, `${e.id} N${pc.posicao.numero} dentro cima`).toBeLessThanOrEqual(bbox.y1 + 1e-6);
        for (let i = 0; i + 1 < traco.pts.length; i++) {
          expect(segmentoTocaCaixa(traco.pts[i]!, traco.pts[i + 1]!, c), `${e.id} N${pc.posicao.numero} sobre a linha`).toBe(false);
        }
      }
    }
  });
});
