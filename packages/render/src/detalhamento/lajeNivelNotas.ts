import { beamPolygon, findBeamType, isBeam, type Project } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import { chamadaDaPosicao } from './chamadas.ts';
import { ESTILO_DESENHO_DETALHAMENTO, larguraTextoMm, textoCota, textoTrecho } from './estilo.ts';
import type { CotasPernas } from './formaTrechos.ts';
import { caixaDoTexto, type Pincel } from './pincel.ts';
import { caixaTextoAngulo, pontoNoAnel, type Caixa, type LajeDoNivel, type Trecho } from './lajeNivelGeom.ts';
import type { ApoioDesenhado } from './lajeApoios.ts';
import type { ContextoLaje } from './laje.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

export interface FaixaPosta {
  l: LajeDoNivel;
  t: Trecho;
  ks: number[];
  a0: number;
  a1: number;
  k: number;
  k0: number;
  k1: number;
  cotas: CotasPernas | null;
  propria: Caixa;
  inicioEmA0: boolean;
  fimEmA0: boolean;
}

export interface ContextoNotas {
  p: Pincel;
  project: Project;
  face: 'inf' | 'sup';
  lang: ContextoLaje['base']['lang'];
  escala: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  pecasDesenhadas: readonly ApoioDesenhado[];
  caixasPostas: Caixa[];
  faixasPostas: readonly FaixaPosta[];
  /** Obstáculos da caixa; `apertado` deixa o texto ficar sobre viga, pilar ou linha fina (só sem lugar livre perto). */
  colisoesDaCaixa: (caixa: Caixa, folga?: number, apertado?: Aperto) => number;
  addSeg: (a: Vec2, b: Vec2) => void;
  P: (giro: number, dir: 'u' | 'v', ao: number, cr: number) => Vec2;
  loc: (q: Vec2) => Vec2;
}

/** `linhas`: o texto pode cruzar linha fina; `true`: também ficar sobre viga ou pilar. */
export type Aperto = boolean | 'linhas';

/**
 * Prioridade do texto: a chamada nunca se perde (sai da planta com líder se preciso), a medida obrigatória fica junto do
 * que mede (sobre a viga se preciso) e o texto opcional só entra se houver lugar livre perto.
 */
type Prioridade = 'chamada' | 'medida' | 'opcional';

/** Rótulos das vigas, chamadas e trechos retos das barras, medidas das dobras e cotas até a face da viga. */
export function desenharNotasDaFace(ctx: ContextoNotas): number {
  const { p, project, face, lang, escala, minX, maxX, minY, maxY, pecasDesenhadas, caixasPostas, faixasPostas, colisoesDaCaixa, addSeg, P, loc } = ctx;
  const aneis = [...new Set(faixasPostas.map((f) => f.l))].map((laje) => {
    const contorno = laje.c.slab.boundary.map(loc);
    const furos = (laje.c.slab.holes ?? []).map((h) => h.map(loc));
    return { laje, dentro: (q: Vec2): boolean => pontoNoAnel(q, contorno) && !furos.some((h) => pontoNoAnel(q, h)) };
  });

  // Coloca um texto com ângulo em torno de `center`, com caixa própria para obstáculos.
  const desenharTextoAngulo = (center: Vec2, angle: number, texto: string, fontMm: number): Caixa => {
    if (Math.abs(angle) < 1e-6) {
      const at = { x: center.x, y: center.y - p.m(fontMm * 0.4) };
      p.texto(at, texto, { center: true, fontMm });
      return caixaDoTexto(p, at, texto, { center: true, fontMm });
    }
    if (Math.abs(angle - 90) < 1e-6) {
      // As letras ficam à esquerda da linha de base girada: a âncora vai um pouco à direita para elas caírem na caixa.
      p.textoVertical(center.x + p.m(fontMm * 0.085), center.y, texto, { fontMm });
      const lw = p.m(larguraTextoMm(texto, fontMm));
      return { x0: center.x - p.m(fontMm * 0.5), x1: center.x + p.m(fontMm * 0.5), y0: center.y - lw / 2, y1: center.y + lw / 2 };
    }
    p.textoGirado(center, angle, texto, { fontMm });
    return caixaTextoAngulo(center, angle, texto, fontMm, escala);
  };

  const anguloBarra = (t: Trecho, giro: number): number => (t.dir === 'u' ? giro : giro + 90);
  const caixaCandidata = (center: Vec2, angle: number, texto: string, fontMm: number): Caixa => {
    if (Math.abs(angle) < 1e-6) {
      const at = { x: center.x, y: center.y - p.m(fontMm * 0.4) };
      return caixaDoTexto(p, at, texto, { center: true, fontMm });
    }
    if (Math.abs(angle - 90) < 1e-6) {
      const lw = p.m(larguraTextoMm(texto, fontMm));
      return { x0: center.x - p.m(fontMm * 0.5), x1: center.x + p.m(fontMm * 0.5), y0: center.y - lw / 2, y1: center.y + lw / 2 };
    }
    return caixaTextoAngulo(center, angle, texto, fontMm, escala);
  };

  /** Textos que não couberam no lugar natural (apertados, em duas linhas ou com líder): mede a densidade da planta. */
  let comprimidos = 0;
  /** Barra curta: "quantidade N ø" numa linha e "espaçamento C=" na de baixo ocupam metade do comprimento. */
  const emDuasLinhas = (candidatos: readonly Vec2[], angle: number, texto: string, fontMm: number, apertado: Aperto, aceita: (c: Vec2) => boolean): boolean => {
    const corte = texto.indexOf(' c/');
    if (corte < 0) return false;
    const linhas = [texto.slice(0, corte), texto.slice(corte + 1)];
    const rad = (angle * Math.PI) / 180;
    const passo = p.m(fontMm * 0.65);
    const abaixo = { x: Math.sin(rad) * passo, y: -Math.cos(rad) * passo };
    for (const c of candidatos) {
      if (!aceita(c)) continue;
      const centros = [{ x: c.x - abaixo.x, y: c.y - abaixo.y }, { x: c.x + abaixo.x, y: c.y + abaixo.y }];
      if (centros.some((q, i) => colisoesDaCaixa(caixaCandidata(q, angle, linhas[i]!, fontMm), p.m(0.5), apertado) !== 0)) continue;
      centros.forEach((q, i) => caixasPostas.push(desenharTextoAngulo(q, angle, linhas[i]!, fontMm)));
      return true;
    }
    return false;
  };

  /** Escolhe o candidato livre próximo; o que fazer sem lugar livre depende da prioridade do texto. */
  const colocarJunto = (ancora: Vec2, candidatosCentro: readonly Vec2[], angle: number, texto: string, fontMm: number, prioridade: Prioridade, aceita: (c: Vec2) => boolean = () => true): void => {
    // A chamada nunca vai para cima de viga ou pilar: sem lugar livre, sai da planta com líder.
    for (const apertado of [false, prioridade === 'chamada' ? 'linhas' as const : true]) {
      if (apertado && prioridade === 'opcional') return;
      for (const center of candidatosCentro) {
        if (!aceita(center) || colisoesDaCaixa(caixaCandidata(center, angle, texto, fontMm), p.m(0.3), apertado) !== 0) continue;
        caixasPostas.push(desenharTextoAngulo(center, angle, texto, fontMm));
        if (apertado) comprimidos += 1;
        return;
      }
      // A chamada em duas linhas, fora das vigas, vem antes de escrever por cima de uma delas.
      if (prioridade === 'chamada' && emDuasLinhas(candidatosCentro, angle, texto, fontMm, apertado, aceita)) { comprimidos += 1; return; }
    }
    if (prioridade === 'medida') {
      caixasPostas.push(desenharTextoAngulo(candidatosCentro[0]!, angle, texto, fontMm));
      return;
    }
    // Fora da planta: grade determinística ao redor da envolvente, com líder curto.
    comprimidos += 1;
    const wTxt = p.m(larguraTextoMm(texto, fontMm));
    const hTxt = p.m(fontMm * 0.9);
    const margem = p.m(6);
    const stepY = hTxt + p.m(2.5);
    const stepX = wTxt + p.m(3);
    const slots: Vec2[] = [];
    const topoY = maxY + margem;
    const baseY = minY - p.m(14) - margem - hTxt;
    const dirX = maxX + margem + wTxt / 2;
    const esqX = minX - p.m(14) - margem - wTxt / 2;
    for (let ring = 0; ring < 10; ring++) {
      for (let k = 0; k <= 12; k++) {
        const off = ((k + 1) >> 1) * (k % 2 === 0 ? 1 : -1) * stepX;
        const x = ancora.x + off;
        if (ring === 0 && k > 2) continue;
        slots.push({ x, y: topoY + ring * stepY });
        slots.push({ x, y: baseY - ring * stepY });
      }
      for (let k = 0; k <= 8; k++) {
        const off = ((k + 1) >> 1) * (k % 2 === 0 ? 1 : -1) * stepY;
        const y = ancora.y + off;
        slots.push({ x: dirX + ring * p.m(3), y });
        slots.push({ x: esqX - ring * p.m(3), y });
      }
    }
    // Também dentro da planta, ao redor da barra: um líder curto vale mais que a margem.
    for (let i = -8; i <= 8; i++) for (let j = -10; j <= 10; j++) slots.push({ x: ancora.x + (i * stepX) / 4, y: ancora.y + j * stepY });
    // O lugar livre mais perto da barra: o líder fica o mais curto possível.
    slots.sort((a, b) => Math.hypot(a.x - ancora.x, a.y - ancora.y) - Math.hypot(b.x - ancora.x, b.y - ancora.y));
    // Líder curto (até 4 cm no papel) mesmo cruzando linha fina vale mais que um líder atravessando a planta.
    const perto = slots.filter((s) => Math.hypot(s.x - ancora.x, s.y - ancora.y) <= p.m(40));
    const passes: Array<readonly [readonly Vec2[], Aperto]> = [[perto, false], [perto, 'linhas'], [slots, false]];
    for (const [lista, aperto] of passes) for (const center of lista) {
      const c = caixaCandidata(center, angle, texto, fontMm);
      if (colisoesDaCaixa(c, p.m(0.4), aperto) !== 0) continue;
      const desenhada = desenharTextoAngulo(center, angle, texto, fontMm);
      caixasPostas.push(desenhada);
      // Líder da âncora até a borda mais próxima da caixa.
      const alvo = {
        x: Math.min(Math.max(ancora.x, desenhada.x0), desenhada.x1),
        y: Math.min(Math.max(ancora.y, desenhada.y0), desenhada.y1),
      };
      if (Math.hypot(alvo.x - ancora.x, alvo.y - ancora.y) > p.m(0.5)) {
        const alvo2 = {
          x: Math.max(desenhada.x0, Math.min(desenhada.x1, ancora.x)),
          y: Math.max(desenhada.y0, Math.min(desenhada.y1, ancora.y)),
        };
        p.linha('lider', [ancora, alvo2]);
        addSeg(ancora, alvo2);
      }
      return;
    }
    // Último recurso: escreve no primeiro candidato mesmo que encoste (nunca perde a chamada).
    const center = candidatosCentro[0]!;
    const c = desenharTextoAngulo(center, angle, texto, fontMm);
    caixasPostas.push(c);
  };

  // Nome e seção de cada viga e pilar junto da peça, quando há lugar (opcional: nunca empurra uma chamada).
  const rotularApoiosDoNivel = (): void => {
  for (const d of pecasDesenhadas) {
    const { x0, y0, x1, y1 } = d.caixa;
    const w = p.m(larguraTextoMm(d.apoio.rotulo, E.texto.notaMm));
    const h = p.m(E.texto.notaMm * 0.8);
    const gap = p.m(1.2);
    const cands: Vec2[] = [];
    for (const f of [0.5, 0.25, 0.75, 0.1, 0.9, 0.35, 0.65]) {
      const cx = x0 + (x1 - x0) * f;
      const cy = y0 + (y1 - y0) * f;
      for (const k of [1, 2, 3, 5, 8]) {
        cands.push({ x: cx, y: y1 + gap * k + h / 2 });
        cands.push({ x: cx, y: y0 - gap * k - h / 2 });
        cands.push({ x: x1 + gap * k + w / 2, y: cy });
        cands.push({ x: x0 - gap * k - w / 2, y: cy });
      }
    }
    colocarJunto({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, cands, 0, d.apoio.rotulo, E.texto.notaMm, 'opcional');
  }
  };

  /**
   * Sem linha de chamada, o texto só pode ficar na laje da barra (ou numa que leve boa parte dela) ou fora da planta:
   * dentro de outra laje ele é lido como se fosse dela.
   */
  const semLider = (dona: LajeDoNivel, a: Vec2, b: Vec2): ((c: Vec2) => boolean) => {
    const amostras = Array.from({ length: 11 }, (_, i) => ({ x: a.x + ((b.x - a.x) * (i + 0.5)) / 11, y: a.y + ((b.y - a.y) * (i + 0.5)) / 11 }));
    const alheias = aneis.filter((x) => x.laje !== dona && amostras.filter((q) => x.dentro(q)).length < 5);
    return (c) => !alheias.some((x) => x.dentro(c));
  };

  // Chamada e trecho reto de cada faixa, com as medidas das dobras e da faixa.
  // Chamadas primeiro, das barras mais curtas (menos lugar possível) para as mais longas; depois as medidas.
  const curtasPrimeiro = [...faixasPostas].sort((a, b) => a.a1 - a.a0 - (b.a1 - b.a0));
  for (const fase of ['chamadas', 'medidas'] as const) for (const { l, t, a0, a1, k, cotas, inicioEmA0, fimEmA0 } of fase === 'chamadas' ? curtasPrimeiro : faixasPostas) {
    const giro = l.c.giro;
    const angle = anguloBarra(t, giro);
    const Pgiro = (ao: number, cr: number): Vec2 => P(giro, t.dir, ao, cr);
    const q0 = Pgiro(a0, k);
    const q1 = Pgiro(a1, k);
    const dirBar = { x: q1.x - q0.x, y: q1.y - q0.y };
    const compBar = Math.hypot(dirBar.x, dirBar.y) || 1;
    const uBar = { x: dirBar.x / compBar, y: dirBar.y / compBar };
    const nBar = { x: -uBar.y, y: uBar.x };
    const meioPonto = { x: (q0.x + q1.x) / 2, y: (q0.y + q1.y) / 2 };
    const txt = chamadaDaPosicao(t.grupo.posicao, lang, t.barras.length);
    // Barra reta já diz o comprimento na chamada; o trecho reto sob a linha só existe quando há dobra.
    const retoTxt = cotas && (cotas.inicio !== undefined || cotas.fim !== undefined) ? textoTrecho(cotas.principal, lang) : '';
    const fontCall = E.texto.corpoMm;
    const fontNota = E.texto.notaMm;
    const halfLenCall = p.m(larguraTextoMm(txt, fontCall)) / 2;
    const halfLenReto = retoTxt ? p.m(larguraTextoMm(retoTxt, fontNota)) / 2 : 0;
    const callCands: Vec2[] = [];
    const retoCands: Vec2[] = [];
    const halfCall = p.m(fontCall * 0.42);
    const halfReto = p.m(fontNota * 0.42);
    const desviosMm = [1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 8, 10];
    const fracs = [0.5, 0.42, 0.58, 0.35, 0.65, 0.25, 0.75, 0.15, 0.85, 0.08, 0.92];
    for (const f of fracs) {
      const basePt = { x: q0.x + dirBar.x * f, y: q0.y + dirBar.y * f };
      for (const mm of desviosMm) {
        const d = p.m(mm) + halfCall;
        callCands.push({ x: basePt.x + nBar.x * d, y: basePt.y + nBar.y * d });
        callCands.push({ x: basePt.x - nBar.x * d, y: basePt.y - nBar.y * d });
      }
    }
    // Barra curta: a chamada pode correr ao longo do eixo, meia ou uma largura para cada lado, ainda encostada nela.
    for (const mm of desviosMm) {
      const d = p.m(mm) + halfCall;
      for (const ao of [0.5, -0.5, 1, -1].map((x) => x * halfLenCall)) {
        for (const lado of [d, -d]) callCands.push({ x: meioPonto.x + uBar.x * ao + nBar.x * lado, y: meioPonto.y + uBar.y * ao + nBar.y * lado });
      }
    }
    for (const mm of desviosMm) {
      const d = p.m(mm) + halfCall;
      callCands.push({ x: q1.x + uBar.x * (halfLenCall + p.m(1.5)) + nBar.x * d, y: q1.y + uBar.y * (halfLenCall + p.m(1.5)) + nBar.y * d });
      callCands.push({ x: q0.x - uBar.x * (halfLenCall + p.m(1.5)) + nBar.x * d, y: q0.y - uBar.y * (halfLenCall + p.m(1.5)) + nBar.y * d });
      callCands.push({ x: q1.x + uBar.x * (halfLenCall + p.m(1.5)) - nBar.x * d, y: q1.y + uBar.y * (halfLenCall + p.m(1.5)) - nBar.y * d });
      callCands.push({ x: q0.x - uBar.x * (halfLenCall + p.m(1.5)) - nBar.x * d, y: q0.y - uBar.y * (halfLenCall + p.m(1.5)) - nBar.y * d });
    }
    // Chamada em cima da barra (preferência centralizada); em barra vertical, ao lado, na vertical.
    if (fase === 'chamadas') {
    colocarJunto(meioPonto, callCands, angle, txt, fontCall, 'chamada', semLider(l, q0, q1));
    continue;
    }
    if (retoTxt) {
      for (const f of fracs) {
        const basePt = { x: q0.x + dirBar.x * f, y: q0.y + dirBar.y * f };
        for (const mm of desviosMm.filter((x) => x <= 5)) {
          const d = p.m(mm) + halfReto;
          retoCands.push({ x: basePt.x - nBar.x * d, y: basePt.y - nBar.y * d });
          retoCands.push({ x: basePt.x + nBar.x * d, y: basePt.y + nBar.y * d });
        }
      }
      for (const mm of desviosMm.filter((x) => x <= 5)) {
        const d = p.m(mm) + halfReto;
        retoCands.push({ x: q1.x + uBar.x * (halfLenReto + p.m(1.5)) - nBar.x * d, y: q1.y + uBar.y * (halfLenReto + p.m(1.5)) - nBar.y * d });
        retoCands.push({ x: q0.x - uBar.x * (halfLenReto + p.m(1.5)) - nBar.x * d, y: q0.y - uBar.y * (halfLenReto + p.m(1.5)) - nBar.y * d });
        retoCands.push({ x: q1.x + uBar.x * (halfLenReto + p.m(1.5)) + nBar.x * d, y: q1.y + uBar.y * (halfLenReto + p.m(1.5)) + nBar.y * d });
        retoCands.push({ x: q0.x - uBar.x * (halfLenReto + p.m(1.5)) + nBar.x * d, y: q0.y - uBar.y * (halfLenReto + p.m(1.5)) + nBar.y * d });
      }
      colocarJunto(meioPonto, retoCands, angle, retoTxt, fontNota, 'medida');
    }
    // Medida de cada dobra, ao lado da perna (uma ou duas, conforme a forma real da barra).
    const medirPerna = (ao: number, valor: number): void => {
      const baseLeg = Pgiro(ao, k);
      const tipLeg = Pgiro(ao, k - p.m(2));
      const midLeg = { x: (baseLeg.x + tipLeg.x) / 2, y: (baseLeg.y + tipLeg.y) / 2 };
      const legDir = { x: tipLeg.x - baseLeg.x, y: tipLeg.y - baseLeg.y };
      const legLen = Math.hypot(legDir.x, legDir.y) || 1;
      const nLeg = { x: legDir.x / legLen, y: legDir.y / legLen };
      const txtLeg = textoTrecho(valor, lang);
      const cands: Vec2[] = [];
      for (const f of [1.3, 1.8, 2.5, 3.4]) {
        for (const along of [-1, 1]) {
          cands.push({ x: midLeg.x + nLeg.x * p.m(2) * f + uBar.x * p.m(2) * along, y: midLeg.y + nLeg.y * p.m(2) * f + uBar.y * p.m(2) * along });
        }
      }
      colocarJunto(midLeg, cands, angle, txtLeg, fontNota, 'medida');
    };
    if (cotas?.inicio !== undefined) medirPerna(inicioEmA0 ? a0 : a1, cotas.inicio);
    if (cotas?.fim !== undefined) medirPerna(fimEmA0 ? a0 : a1, cotas.fim);
    // Barra negativa sobre viga interna: cota da ponta até a face da viga, uma se iguais, duas se diferentes.
    if (face === 'sup') {
      const segLen = Math.hypot(q1.x - q0.x, q1.y - q0.y);
      if (segLen > 1e-6) {
        const uu = { x: (q1.x - q0.x) / segLen, y: (q1.y - q0.y) / segLen };
        for (const ap of l.c.slab.apoiosBorda ?? []) {
          if (ap.tipo !== 'eixo' || !ap.vigaId) continue;
          const viga = project.elements[ap.vigaId];
          if (!viga || !isBeam(viga) || viga.levelId !== l.c.slab.levelId) continue;
          const polyB = beamPolygon(viga, findBeamType(project, viga.typeId)).map(loc);
          const ts = [0, 1];
          for (let i = 0; i < polyB.length; i++) {
            const a = polyB[i]!;
            const b = polyB[(i + 1) % polyB.length]!;
            const ex = b.x - a.x;
            const ey = b.y - a.y;
            const den = uu.x * ey - uu.y * ex;
            if (Math.abs(den) < 1e-12) continue;
            const qx = a.x - q0.x;
            const qy = a.y - q0.y;
            const t = (qx * ey - qy * ex) / den;
            const u = (qx * uu.y - qy * uu.x) / den;
            if (t > 1e-6 && t < 1 - 1e-6 && u >= -1e-5 && u <= 1 + 1e-5) ts.push(t);
          }
          ts.sort((a, b) => a - b);
          const uniq = ts.filter((t, i) => i === 0 || Math.abs(t - ts[i - 1]!) > 1e-6);
          let iv: [number, number] | null = null;
          let maior = 0;
          for (let i = 0; i + 1 < uniq.length; i++) {
            const mid = (uniq[i]! + uniq[i + 1]!) / 2;
            const pt = { x: q0.x + (q1.x - q0.x) * mid, y: q0.y + (q1.y - q0.y) * mid };
            if (!pontoNoAnel(pt, polyB)) continue;
            const len = (uniq[i + 1]! - uniq[i]!) * segLen;
            if (len > maior) { maior = len; iv = [uniq[i]!, uniq[i + 1]!]; }
          }
          if (!iv || maior < 0.03) continue;
          const dIni = iv[0] * segLen;
          const dFim = (1 - iv[1]) * segLen;
          if (dIni < 0.03 || dFim < 0.03) continue;
          const iguais = Math.abs(dIni - dFim) < 1e-4;
          const cotar = (t0: number, t1: number, dist: number): void => {
            const midT = (t0 + t1) / 2;
            const pt = { x: q0.x + (q1.x - q0.x) * midT, y: q0.y + (q1.y - q0.y) * midT };
            const txt = textoCota(dist);
            const cands: Vec2[] = [];
            for (const off of [1.5, 2.2, 3.0, 4.0, 5.5, 7]) {
              for (const sgn of [1, -1]) {
                cands.push({ x: pt.x + nBar.x * p.m(off) * sgn, y: pt.y + nBar.y * p.m(off) * sgn });
                cands.push({ x: pt.x + nBar.x * p.m(off) * sgn + uBar.x * p.m(3), y: pt.y + nBar.y * p.m(off) * sgn + uBar.y * p.m(3) });
                cands.push({ x: pt.x + nBar.x * p.m(off) * sgn - uBar.x * p.m(3), y: pt.y + nBar.y * p.m(off) * sgn - uBar.y * p.m(3) });
              }
            }
            colocarJunto(pt, cands, angle, txt, fontNota, 'medida');
          };
          cotar(0, iv[0], dIni);
          if (!iguais) cotar(iv[1], 1, dFim);
        }
      }
    }
  }
  rotularApoiosDoNivel();
  return comprimidos;
}
