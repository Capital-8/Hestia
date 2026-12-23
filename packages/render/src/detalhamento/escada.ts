import type { Vec2 } from '@hestia/geom';
import {
  barrasDoElemento,
  chavePosicaoBarra,
  gerarArmaduraEstrutural,
  isStair,
  posicoesComBarrasDoElemento,
  posicoesDoElemento,
  stairBaseZ,
  stairTopZ,
  type ArmaduraBarra,
  type Project,
  type Stair,
  type StairRun,
  type StairType,
} from '@hestia/model';
import { chaveOpcoes, comCache } from './cacheDetalhe.ts';
import { chamadaDaPosicao } from './chamadas.ts';
import { blocoDe, comporBlocosEmLinhas, comporBlocosQuebrando } from './compor.ts';
import { ESTILO_DESENHO_DETALHAMENTO, textoCota } from './estilo.ts';
import { desenhosDeDobramento } from './formaDetalhe.ts';
import { Pincel } from './pincel.ts';
import { desenhosDasTabelas, desenharTabelaFerros, desenharTabelaPesos, type DadosTabelaElemento } from './tabelaFerrosDesenho.ts';
import { textoEscalaImpresso, tx } from './textos.ts';
import type { DesenhoDetalhe, DetalheElemento, OpcoesDetalhe } from './tipos.ts';
import { opcoesComEscalasDaPeca } from './escalasDetalhamento.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;
const LARGURA_ALVO_MM = 420;

interface Tramo {
  tipo: 'run' | 'landing';
  s0: number;
  s1: number;
  z0: number;
  z1: number;
  risers: number;
  tread: number;
  rise: number;
  axis: Vec2;
  origin: Vec2;
}

/** Marca exibida da escada: `marca` do elemento (se houver), `mark`, senão o id. */
function marcaDaEscada(stair: Stair): string {
  const marca = (stair as { marca?: string }).marca;
  if (typeof marca === 'string' && marca.trim() !== '') return marca.trim();
  if (typeof stair.mark === 'string' && stair.mark.trim() !== '') return stair.mark.trim();
  return stair.id;
}

/** Tramos da escada em coordenadas locais (s ao longo do lance, z acima da base), com o número de espelhos de cada um. */
function montarTramos(stair: Stair, z0: number, z1: number): { tramos: Tramo[]; total: number } {
  const total = Math.max(1, stair.components.reduce((n, c) => n + (c.kind === 'run' ? c.risers.length : 0), 0));
  const rise = (z1 - z0) / total;
  let s = 0;
  let risers = 0;
  const tramos: Tramo[] = [];
  for (const comp of stair.components) {
    if (comp.kind === 'run') {
      const run = comp as StairRun;
      const l0 = run.boundaryLeft[0];
      const l1 = run.boundaryLeft[run.boundaryLeft.length - 1];
      if (!l0 || !l1) continue;
      const a = l0.a;
      const b = l1.b ?? l1.a;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const L = Math.hypot(dx, dy);
      if (!(L > 1e-6)) continue;
      const n = Math.max(1, run.risers.length);
      const za = z0 + risers * rise;
      const zb = z0 + (risers + n) * rise;
      tramos.push({ tipo: 'run', s0: s, s1: s + L, z0: za, z1: zb, risers: n, tread: L / n, rise, axis: { x: dx / L, y: dy / L }, origin: a });
      s += L;
      risers += n;
    } else {
      const pts = comp.boundary.flatMap((c) => [c.a, c.b]);
      if (pts.length < 3) continue;
      const xs = pts.map((q) => q.x);
      const ys = pts.map((q) => q.y);
      const L = Math.max(0.3, Math.max(...xs) - Math.min(...xs));
      const z = z0 + risers * rise;
      tramos.push({ tipo: 'landing', s0: s, s1: s + L, z0: z, z1: z, risers: 0, tread: 0, rise, axis: { x: 1, y: 0 }, origin: { x: Math.min(...xs), y: Math.min(...ys) } });
      s += L;
    }
  }
  return { tramos, total };
}

function volumeDaEscada(stair: Stair, tipo: StairType, tramos: readonly Tramo[]): number {
  const th = tipo.structuralDepth > 0 ? tipo.structuralDepth : tipo.treadThickness > 0 ? tipo.treadThickness : 0.15;
  let area = 0;
  for (const t of tramos) if (t.tipo === 'run') area += (t.s1 - t.s0) * (Math.hypot(t.s1 - t.s0, t.z1 - t.z0) > 0 ? 1 : 1);
  // Largura média do primeiro lance (aproximação de apresentação para o volume do resumo).
  const firstRun = stair.components.find((c): c is StairRun => c.kind === 'run');
  const w = firstRun ? Math.hypot((firstRun.boundaryRight[0]?.a.x ?? 0) - (firstRun.boundaryLeft[0]?.a.x ?? 0), (firstRun.boundaryRight[0]?.a.y ?? 0) - (firstRun.boundaryLeft[0]?.a.y ?? 0)) : 0.9;
  return area * Math.max(0.1, w) * th;
}

function desenharCorteEscada(project: Project, stair: Stair, tipo: StairType, marca: string, opcoes: OpcoesDetalhe): DesenhoDetalhe {
  const lang = opcoes.lang ?? project.lang ?? 'pt';
  const perfil = opcoes.perfil ?? 'mono';
  const escala = opcoes.escalaCorte ?? 25;
  const z0 = stairBaseZ(project, stair);
  const z1 = stairTopZ(project, stair);
  const { tramos } = montarTramos(stair, z0, z1);
  const p = new Pincel(escala, perfil);
  const th = tipo.structuralDepth > 0 ? tipo.structuralDepth : tipo.treadThickness > 0 ? tipo.treadThickness : 0.15;
  const thLanding = tipo.landingThickness > 0 ? tipo.landingThickness : th;
  const maxS = Math.max(0, ...tramos.map((t) => t.s1));
  const ref = tramos.find((t) => t.tipo === 'run') ?? tramos[0] ?? { origin: { x: 0, y: 0 }, axis: { x: 1, y: 0 }, s0: 0 };
  const paraLocal = (q: readonly [number, number, number]): { s: number; n: number; z: number } => {
    const dx = q[0] - ref.origin.x;
    const dy = q[1] - ref.origin.y;
    return { s: ref.s0 + dx * ref.axis.x + dy * ref.axis.y, n: -dx * ref.axis.y + dy * ref.axis.x, z: q[2] - z0 };
  };
  const superficieEm = (s: number): number => {
    let melhor: Tramo | null = null;
    let dist = Infinity;
    for (const t of tramos) {
      const d = s < t.s0 ? t.s0 - s : s > t.s1 ? s - t.s1 : 0;
      if (d < dist - 1e-9) {
        dist = d;
        melhor = t;
      }
    }
    if (!melhor) return 0;
    if (melhor.tipo === 'landing' || melhor.s1 - melhor.s0 < 1e-9) return melhor.z0;
    const u = Math.max(0, Math.min(1, (s - melhor.s0) / (melhor.s1 - melhor.s0)));
    return melhor.z0 + (melhor.z1 - melhor.z0) * u;

  };
  const temPatamar = tramos.some((t) => t.tipo === 'landing');
  const PLAT = 0.45;
  // Perfil longitudinal: patamares, degraus, laje inclinada e encontro com os apoios.
  for (const t of tramos) {
    if (t.tipo === 'run') {
      const zBase = t.z0 - th;
      p.preencher([
        { x: t.s0, y: zBase },
        { x: t.s1, y: t.z1 - th },
        { x: t.s1, y: t.z1 },
        { x: t.s0, y: t.z0 },
      ], p.paleta.concreto);
      p.linha('contorno-concreto', [
        { x: t.s0, y: t.z0 },
        { x: t.s0, y: zBase },
        { x: t.s1, y: t.z1 - th },
        { x: t.s1, y: t.z1 },
      ]);
      for (let k = 0; k < t.risers; k++) {
        const sA = t.s0 + k * t.tread;
        const sB = sA + t.tread;
        const zA = t.z0 + k * t.rise;
        const zB = zA + t.rise;
        // Degrau é concreto (acima da laje inclinada), com o mesmo preenchimento cinza da laje.
        p.preencher([{ x: sA, y: zA }, { x: sA, y: zB }, { x: sB, y: zB }], p.paleta.concreto);
        p.linha('contorno-concreto', [{ x: sA, y: zA }, { x: sA, y: zB }, { x: sB, y: zB }]);
      }
    } else {
      p.preencher([{ x: t.s0, y: t.z0 - thLanding }, { x: t.s1, y: t.z0 - thLanding }, { x: t.s1, y: t.z0 }, { x: t.s0, y: t.z0 }], p.paleta.concreto);
      p.linha('contorno-concreto', [{ x: t.s0, y: t.z0 - thLanding }, { x: t.s1, y: t.z0 - thLanding }, { x: t.s1, y: t.z0 }, { x: t.s0, y: t.z0 }], { closed: true });
    }
  }
  if (!temPatamar) {
    // Patamares de chegada e de partida, e os apoios sob eles.
    const patamares = [
      { s0: -PLAT, s1: 0, z: 0 },
      { s0: maxS, s1: maxS + PLAT, z: z1 - z0 },
    ];
    for (const q of patamares) {
      p.preencher([{ x: q.s0, y: q.z - thLanding }, { x: q.s1, y: q.z - thLanding }, { x: q.s1, y: q.z }, { x: q.s0, y: q.z }], p.paleta.concreto);
      p.linha('contorno-concreto', [{ x: q.s0, y: q.z - thLanding }, { x: q.s1, y: q.z - thLanding }, { x: q.s1, y: q.z }, { x: q.s0, y: q.z }], { closed: true });
    }
  }
  // Apoios: um bloco de concreto sob o patamar/arranque e outro no topo, com hachura simples (triângulo) e a palavra apoio.
  const apoios: { x: number; y: number; s: number }[] = [];
  const apPrimeiro = temPatamar ? tramos[0]!.s0 : -PLAT;
  const apUltimo = temPatamar ? tramos[tramos.length - 1]!.s1 : maxS + PLAT;
  const zBaseAp = temPatamar ? tramos[0]!.z0 - thLanding : -thLanding;
  const zTopoAp = temPatamar ? tramos[tramos.length - 1]!.z0 - thLanding : z1 - z0 - thLanding;
  for (const [sA, sB, zA, lado] of [
    [apPrimeiro, apPrimeiro + Math.max(0.18, PLAT * 0.5), zBaseAp, -1],
    [apUltimo - Math.max(0.18, PLAT * 0.5), apUltimo, zTopoAp, 1],
  ] as const) {
    const baseY = zA - p.m(4);
    p.preencher([{ x: sA, y: baseY }, { x: sB, y: baseY }, { x: sB, y: zA }, { x: sA, y: zA }], p.paleta.concreto);
    p.linha('contorno-concreto', [{ x: sA, y: baseY }, { x: sB, y: baseY }, { x: sB, y: zA }, { x: sA, y: zA }], { closed: true });
    p.seg('lider', { x: sA, y: baseY }, { x: sB, y: zA });
    apoios.push({ x: (sA + sB) / 2, y: zA - p.m(2.5), s: lado });
  }

  // Barras geradas para a escada: as longitudinais viram linhas na face certa; as transversais, pontos ao longo do lance.
  const barras = barrasDoElemento(project, stair.id);
  const posicoes = posicoesComBarrasDoElemento(project, stair.id);
  const porChave = new Map<string, ArmaduraBarra[]>();
  for (const b of barras) {
    const k = chavePosicaoBarra(b);
    const l = porChave.get(k);
    if (l) l.push(b);
    else porChave.set(k, [b]);
  }
  const cobrimento = 0.03;
  const naZonaDoPatamar = (s: number): boolean => (!temPatamar && (s < -1e-9 || s > maxS + 1e-9));
  const faceZ = (s: number, face: ArmaduraBarra['face']): number => {
    const sup = superficieEm(s);
    const esp = naZonaDoPatamar(s) ? thLanding : th;
    return face === 'superior' ? sup - cobrimento : sup - esp + cobrimento;
  };
  /** Caminho da barra longitudinal no corte: segue todos os pontos do modelo (dobra no patamar) e respeita a face. */
  const caminhoLongitudinal = (pts: readonly { s: number; n: number; z: number }[], face: ArmaduraBarra['face']): Vec2[] => {
    if (pts.length <= 2) {
      const a0 = pts[0]!;
      const b0 = pts[pts.length - 1]!;
      return [{ x: a0.s, y: faceZ(a0.s, face) }, { x: b0.s, y: faceZ(b0.s, face) }];
    }
    const out: Vec2[] = [];
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      const patamar = (a.s < -1e-9 && b.s <= 1e-9) || (a.s >= maxS - 1e-9 && b.s > maxS + 1e-9);
      const esp = patamar ? thLanding : th;
      const zA = face === 'superior' ? a.z - cobrimento : a.z - esp + cobrimento;
      const zB = face === 'superior' ? b.z - cobrimento : b.z - esp + cobrimento;
      const pa = { x: a.s, y: zA };
      const pb = { x: b.s, y: zB };
      if (out.length === 0) out.push(pa);
      else if (Math.hypot(out[out.length - 1]!.x - pa.x, out[out.length - 1]!.y - pa.y) > 1e-9) out.push(pa);
      out.push(pb);
    }
    return out;
  };
  interface Alvo {
    texto: string;
    ponto: Vec2;
  }
  const alvos: Alvo[] = [];
  const vistas = new Set<string>();
  for (const { posicao, barra } of posicoes) {
    const lista = porChave.get(posicao.chave) ?? (barra ? [barra] : []);
    if (lista.length === 0) continue;
    const ehEstribo = posicao.papel === 'estribo' || posicao.papel === 'estriboVertical';
    let alvo: Vec2 | null = null;
    const locaisPorBarra = lista.map((b) => ({ b, pts: b.pontos.map((q) => paraLocal(q)) }));
    for (const { b, pts } of locaisPorBarra) {
      if (pts.length < 2) continue;
      const face = b.face ?? 'inferior';
      const cor = ehEstribo ? p.paleta.estriboCorte : face === 'superior' ? p.paleta.negativa : p.paleta.barra;
      const ss = pts.map((q) => q.s);
      const ns = pts.map((q) => q.n);
      const sMin = Math.min(...ss);
      const sMax = Math.max(...ss);
      const ds = sMax - sMin;
      const dn = Math.max(...ns) - Math.min(...ns);
      const transversal = ds <= Math.max(dn * 0.5, 0.04);
      if (transversal && dn > 0.03) {
        // Barra transversal: perpendicular ao corte longitudinal, aparece como ponto cheio.
        const sMeio = (sMin + sMax) / 2;
        const z = faceZ(sMeio, face);
        p.ponto({ x: sMeio, y: z }, b.raioM ?? b.bitolaMm / 2000, cor);
        if (!alvo) alvo = { x: sMeio, y: z };
      } else if (ds > 0.05) {
        // Barra longitudinal: linha na face correspondente (superior ou inferior), seguindo a dobra do modelo.
        const chaveLinha = `${posicao.chave}|${face}|${sMin.toFixed(3)}|${sMax.toFixed(3)}`;
        if (vistas.has(chaveLinha)) continue;
        vistas.add(chaveLinha);
        const caminho = caminhoLongitudinal(pts, face);
        const a = caminho[0]!;
        const b2 = caminho[caminho.length - 1]!;
        const papelLinha = ehEstribo ? 'estribo-corte' : face === 'superior' ? 'barra-negativa' : 'barra';
        p.linha(papelLinha, caminho);
        if (!alvo || Math.abs((sMin + sMax) / 2 - maxS / 2) < Math.abs((alvo.x - maxS / 2))) alvo = { x: (sMin + sMax) / 2, y: (a.y + b2.y) / 2 };
      }
    }
    if (!alvo) alvo = { x: Math.max(0, maxS * 0.5), y: Math.max(0, z1 - z0 - th * 0.5) };
    alvos.push({ texto: chamadaDaPosicao(posicao, lang, posicao.quantidade), ponto: alvo });
  }

  // Cotas gerais e de nível.
  p.cotaH(-PLAT, maxS + PLAT, -p.m(10), textoCota(maxS), { abaixo: true });
  p.cotaV(0, z1 - z0, -PLAT - p.m(5), textoCota(z1 - z0), { lado: 'esq' });
  // Cotas do degrau (piso e espelho), espessura da laje e comprimento dos patamares.
  const runRef = tramos.find((t) => t.tipo === 'run');
  if (runRef && runRef.risers > 0) {
    const k = Math.floor(runRef.risers / 2);
    const sA = runRef.s0 + k * runRef.tread;
    const sB = sA + runRef.tread;
    const zA = runRef.z0 + k * runRef.rise;
    const zB = zA + runRef.rise;
    p.cotaH(sA, sB, zB + p.m(4), textoCota(runRef.tread), { yRef: zB });
    p.cotaV(zA, zB, sB + p.m(4), textoCota(runRef.rise), { xRef: sB });
  }
  {
    const sMid = (runRef?.s0 ?? 0) + ((runRef?.s1 ?? maxS) - (runRef?.s0 ?? 0)) * 0.5;
    const topoMeio = superficieEm(sMid);
    p.cotaV(topoMeio - th, topoMeio, sMid + p.m(18), textoCota(th), { lado: 'dir' });
  }
  const patamaresDesenhados = temPatamar
    ? tramos.filter((t) => t.tipo === 'landing').map((t) => ({ s0: t.s0, s1: t.s1, z: t.z0 }))
    : [{ s0: -PLAT, s1: 0, z: 0 }, { s0: maxS, s1: maxS + PLAT, z: z1 - z0 }];
  for (const q of patamaresDesenhados) p.cotaH(q.s0, q.s1, q.z + p.m(4), textoCota(q.s1 - q.s0), { yRef: q.z });

  // Legendas de patamar e apoio em posições livres, para não encobrir o desenho.
  if (!temPatamar) {
    for (const [sx, sy] of [[-PLAT / 2, -thLanding - p.m(2.5)], [maxS + PLAT / 2, z1 - z0 + p.m(1.5)]] as const) {
      const txt = tx(lang, 'patamar');
      const cands: Vec2[] = [
        { x: sx, y: sy },
        { x: sx - p.m(4), y: sy - p.m(4) },
        { x: sx + p.m(4), y: sy + p.m(4) },
        { x: sx, y: sy - p.m(8) },
        { x: sx - p.m(8), y: sy - p.m(4) },
        { x: sx + p.m(8), y: sy - p.m(4) },
        { x: sx - p.m(4), y: sy + p.m(4) },
        { x: sx + p.m(4), y: sy - p.m(4) },
      ];
      p.textoEmLugar(txt, cands, { fontMm: E.texto.notaMm, center: true });
    }
  }
  for (const a of apoios) {
    const txt = tx(lang, 'apoio');
    const cands: Vec2[] = [
      { x: a.x, y: a.y - p.m(3.2) },
      { x: a.x + a.s * p.m(5), y: a.y - p.m(1.8) },
      { x: a.x - a.s * p.m(5), y: a.y - p.m(1.8) },
      { x: a.x, y: a.y - p.m(8) },
      { x: a.x + a.s * p.m(9), y: a.y - p.m(4) },
      { x: a.x - a.s * p.m(9), y: a.y - p.m(4) },
      { x: a.x + a.s * p.m(5), y: a.y + p.m(2) },
      { x: a.x - a.s * p.m(5), y: a.y + p.m(2) },
    ];
    p.textoEmLugar(txt, cands, { fontMm: E.texto.notaMm, center: true });
  }

  // Chamadas das posições à direita, cada uma na altura da barra que representa, empilhadas se vizinhas.
  const xTxt = maxS + PLAT + p.m(12);
  const passo = p.m(E.texto.corpoMm * 1.5);
  alvos.sort((a, b) => b.ponto.y - a.ponto.y);
  let yAnt = Infinity;
  for (const a of alvos) {
    const y0 = Math.min(a.ponto.y, yAnt - passo);
    const cands: Vec2[] = [
      { x: xTxt, y: y0 },
      { x: xTxt, y: y0 + passo },
      { x: xTxt, y: y0 - passo },
      { x: xTxt, y: y0 + 2 * passo },
      { x: xTxt, y: y0 - 2 * passo },
    ];
    const caixa = p.textoEmLugar(a.texto, cands, {});
    const yLig = (caixa.y0 + caixa.y1) / 2;
    const xFora = caixa.x0 - p.m(1.5);
    const xSem = Math.max(maxS + PLAT + p.m(2), Math.min(xFora - p.m(1), xTxt - p.m(6)));
    p.linha('lider', [a.ponto, { x: xSem, y: a.ponto.y }, { x: xFora, y: yLig }]);
    yAnt = caixa.y0 - p.m(1);
  }

  const nome = `${marca} ${tx(lang, 'corte')} A-A`;
  const cb = p.caixa();
  p.titulo({ x: cb.minX, y: cb.maxY + p.m(E.texto.tituloMm + 6) }, nome, textoEscalaImpresso(lang, escala));
  return { id: 'corte-A', tipo: 'corte', titulo: nome, escala, textoEscala: textoEscalaImpresso(lang, escala), lista: p.lista(), caixa: p.caixa() };
}

/** Tabelas da escada: usa a tabela do projeto quando ela tem marca; senão monta direto das posições do próprio elemento. */
function tabelasDaEscada(project: Project, stairId: string, marca: string, lang: OpcoesDetalhe['lang'], perfil: OpcoesDetalhe['perfil'], perdaPct = 0, volume = 0, escalaGanchos?: number): DesenhoDetalhe[] {
  const l = lang ?? project.lang ?? 'pt';
  const pf = perfil ?? 'mono';
  const tabela = desenhosDasTabelas(project, stairId, marca, l, pf, perdaPct, volume > 0 ? volume : undefined, true, undefined, undefined, escalaGanchos);
  if (tabela.length >= 2) return tabela;
  const posicoes = posicoesDoElemento(project, stairId);
  if (posicoes.length === 0) return tabela;
  const barras = new Map<string, ArmaduraBarra>();
  for (const b of barrasDoElemento(project, stairId)) barras.set(chavePosicaoBarra(b), b);
  const d: DadosTabelaElemento = {
    marca,
    pecas: 1,
    posicoes,
    volumeM3: volume > 0 ? volume : null,
    areaFormaM2: null,
    barras,
  };
  const out: DesenhoDetalhe[] = [desenharTabelaFerros(d, l, pf), desenharTabelaPesos(d, l, pf, perdaPct)];
  return out;
}

/**
 * Folha de detalhamento de uma escada: corte longitudinal com degraus, laje, barras e posições N, além das tabelas de
 * ferros e de pesos (e formas quando o gerador as produz). Função pura com cache por elemento/opções.
 */
export function detalharEscada(project: Project, escadaId: string, opcoes: OpcoesDetalhe = {}): DetalheElemento {
  const stair = project.elements[escadaId];
  if (!stair || !isStair(stair)) return { elementoId: escadaId, marca: escadaId, desenhos: [], avisos: ['nao-e-escada'] };
  opcoes = opcoesComEscalasDaPeca(project, escadaId, opcoes);
  const tipo = project.stairTypes[stair.typeId];
  const armadura = gerarArmaduraEstrutural(project, stair);
  const marca = marcaDaEscada(stair);
  return comCache(stair, chaveOpcoes(opcoes, project), [stair, tipo, armadura, project.levels, project.stairTypes], () => {
    if (!tipo) return { elementoId: escadaId, marca, desenhos: [], avisos: ['sem-armadura'] };
    const z0 = stairBaseZ(project, stair);
    const z1 = stairTopZ(project, stair);
    const { tramos } = montarTramos(stair, z0, z1);
    const corte = desenharCorteEscada(project, stair, tipo, marca, opcoes);
    const volume = volumeDaEscada(stair, tipo, tramos);
    const resto: DesenhoDetalhe[] = [];
    resto.push(...desenhosDeDobramento(project, escadaId, opcoes.lang ?? project.lang ?? 'pt', opcoes.perfil ?? 'mono', undefined, opcoes.escalaForma));
    resto.push(...tabelasDaEscada(project, escadaId, marca, opcoes.lang, opcoes.perfil, opcoes.perdaPct, volume, opcoes.escalaGanchos));
    const linhas = [corte ? [blocoDe(corte)] : [], ...comporBlocosQuebrando(resto.map(blocoDe), LARGURA_ALVO_MM)];
    const { desenhos, composicao } = comporBlocosEmLinhas(linhas);
    return { elementoId: escadaId, marca, desenhos, composicao, avisos: [] };
  });
}
