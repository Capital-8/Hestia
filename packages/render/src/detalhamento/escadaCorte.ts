import type { Vec2 } from '@hestia/geom';
import {
  barrasDoElemento,
  chavePosicaoBarra,
  posicoesComBarrasDoElemento,
  stairBaseZ,
  stairTopZ,
  type ArmaduraBarra,
  type Project,
  type Stair,
  type StairType,
} from '@hestia/model';
import { chamadaDaPosicao } from './chamadas.ts';
import { ESTILO_DESENHO_DETALHAMENTO, textoCota } from './estilo.ts';
import {
  espessuraDaEscada,
  espessuraDoPatamar,
  PATAMAR_IMPLICITO_M,
  type CorteMontado,
  type Tramo,
} from './escadaGeometria.ts';
import { Pincel } from './pincel.ts';
import { textoEscalaImpresso, tx } from './textos.ts';
import type { DesenhoDetalhe, OpcoesDetalhe } from './tipos.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

export function desenharCorteEscada(
  project: Project,
  stair: Stair,
  tipo: StairType,
  marca: string,
  opcoes: OpcoesDetalhe,
  corte: CorteMontado,
): DesenhoDetalhe {
  const lang = opcoes.lang ?? project.lang ?? 'pt';
  const perfil = opcoes.perfil ?? 'mono';
  const escala = opcoes.escalaCorte ?? 25;
  const z0 = stairBaseZ(project, stair);
  const z1 = stairTopZ(project, stair);
  const { tramos, runIndex, letra, origin: refOrigin, axis: refAxis } = corte;
  const p = new Pincel(escala, perfil);
  const th = espessuraDaEscada(tipo);
  const thLanding = espessuraDoPatamar(tipo);
  const maxS = Math.max(0, ...tramos.map((t) => t.s1));
  const minS = Math.min(0, ...tramos.map((t) => t.s0));
  const paraLocal = (q: readonly [number, number, number]): { s: number; n: number; z: number } => {
    const dx = q[0] - refOrigin.x;
    const dy = q[1] - refOrigin.y;
    return { s: dx * refAxis.x + dy * refAxis.y, n: -dx * refAxis.y + dy * refAxis.x, z: q[2] - z0 };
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
  const PLAT = PATAMAR_IMPLICITO_M;
  // Perfil longitudinal: patamares, degraus, laje inclinada e encontro com os apoios.
  for (const t of tramos) {
    if (t.tipo === 'run') {
      const zBase = t.z0 - th;
      p.preencher(
        [
          { x: t.s0, y: zBase },
          { x: t.s1, y: t.z1 - th },
          { x: t.s1, y: t.z1 },
          { x: t.s0, y: t.z0 },
        ],
        p.paleta.concreto,
      );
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
        p.preencher([{ x: sA, y: zA }, { x: sA, y: zB }, { x: sB, y: zB }], p.paleta.concreto);
        p.linha('contorno-concreto', [{ x: sA, y: zA }, { x: sA, y: zB }, { x: sB, y: zB }]);
      }
    } else {
      p.preencher(
        [
          { x: t.s0, y: t.z0 - thLanding },
          { x: t.s1, y: t.z0 - thLanding },
          { x: t.s1, y: t.z0 },
          { x: t.s0, y: t.z0 },
        ],
        p.paleta.concreto,
      );
      p.linha(
        'contorno-concreto',
        [
          { x: t.s0, y: t.z0 - thLanding },
          { x: t.s1, y: t.z0 - thLanding },
          { x: t.s1, y: t.z0 },
          { x: t.s0, y: t.z0 },
        ],
        { closed: true },
      );
    }
  }
  if (!temPatamar) {
    const patamares = [
      { s0: -PLAT, s1: 0, z: 0 },
      { s0: maxS, s1: maxS + PLAT, z: z1 - z0 },
    ];
    for (const q of patamares) {
      p.preencher(
        [
          { x: q.s0, y: q.z - thLanding },
          { x: q.s1, y: q.z - thLanding },
          { x: q.s1, y: q.z },
          { x: q.s0, y: q.z },
        ],
        p.paleta.concreto,
      );
      p.linha(
        'contorno-concreto',
        [
          { x: q.s0, y: q.z - thLanding },
          { x: q.s1, y: q.z - thLanding },
          { x: q.s1, y: q.z },
          { x: q.s0, y: q.z },
        ],
        { closed: true },
      );
    }
  }
  const apoios: { x: number; y: number; s: number }[] = [];
  const apPrimeiro = temPatamar ? minS : -PLAT;
  const apUltimo = temPatamar ? maxS : maxS + PLAT;
  const zPrimeiro = temPatamar ? tramos[0]!.z0 : 0;
  const zUltimo = temPatamar ? tramos[tramos.length - 1]!.z1 : z1 - z0;
  const zBaseAp = zPrimeiro - thLanding;
  const zTopoAp = zUltimo - thLanding;
  for (const [sA, sB, zA, lado] of [
    [apPrimeiro, apPrimeiro + Math.max(0.18, PLAT * 0.5), zBaseAp, -1],
    [apUltimo - Math.max(0.18, PLAT * 0.5), apUltimo, zTopoAp, 1],
  ] as const) {
    const baseY = zA - p.m(4);
    p.preencher(
      [
        { x: sA, y: baseY },
        { x: sB, y: baseY },
        { x: sB, y: zA },
        { x: sA, y: zA },
      ],
      p.paleta.concreto,
    );
    p.linha(
      'contorno-concreto',
      [
        { x: sA, y: baseY },
        { x: sB, y: baseY },
        { x: sB, y: zA },
        { x: sA, y: zA },
      ],
      { closed: true },
    );
    p.seg('lider', { x: sA, y: baseY }, { x: sB, y: zA });
    apoios.push({ x: (sA + sB) / 2, y: zA - p.m(2.5), s: lado });
  }

  const barras = barrasDoElemento(project, stair.id).filter((b) => b.lanceIndice === undefined || b.lanceIndice === runIndex);
  const porChave = new Map<string, ArmaduraBarra[]>();
  for (const b of barras) {
    const k = chavePosicaoBarra(b);
    const l = porChave.get(k);
    if (l) l.push(b);
    else porChave.set(k, [b]);
  }
  const posicoes = posicoesComBarrasDoElemento(project, stair.id);
  interface Alvo {
    texto: string;
    ponto: Vec2;
  }
  const alvos: Alvo[] = [];
  const vistas = new Set<string>();
  for (const { posicao } of posicoes) {
    const lista = porChave.get(posicao.chave) ?? [];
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
        const sMeio = (sMin + sMax) / 2;
        const zMeio = pts.reduce((acc, q) => acc + q.z, 0) / pts.length;
        p.ponto({ x: sMeio, y: zMeio }, b.raioM ?? b.bitolaMm / 2000, cor);
        if (!alvo) alvo = { x: sMeio, y: zMeio };
      } else if (ds > 0.05) {
        const chaveLinha = `${posicao.chave}|${face}|${sMin.toFixed(3)}|${sMax.toFixed(3)}`;
        if (vistas.has(chaveLinha)) continue;
        vistas.add(chaveLinha);
        const caminho: Vec2[] = [];
        for (const q of pts) {
          const novo = { x: q.s, y: q.z };
          const ult = caminho[caminho.length - 1];
          if (!ult || Math.hypot(novo.x - ult.x, novo.y - ult.y) > 1e-9) caminho.push(novo);
        }
        if (caminho.length < 2) continue;
        const papelLinha = ehEstribo ? 'estribo-corte' : face === 'superior' ? 'barra-negativa' : 'barra';
        p.linha(papelLinha, caminho);
        if (!alvo || Math.abs((sMin + sMax) / 2 - maxS / 2) < Math.abs((alvo.x - maxS / 2))) {
          alvo = { x: (sMin + sMax) / 2, y: caminho[Math.floor(caminho.length / 2)]!.y };
        }
      }
    }
    if (!alvo) alvo = { x: Math.max(0, maxS * 0.5), y: Math.max(0, z1 - z0 - th * 0.5) };
    alvos.push({ texto: chamadaDaPosicao(posicao, lang, posicao.quantidade), ponto: alvo });
  }

  // Cotas gerais e de nível.
  p.cotaH(minS - PLAT, maxS + PLAT, -p.m(10), textoCota(maxS - minS), { abaixo: true });
  p.cotaV(0, z1 - z0, minS - PLAT - p.m(5), textoCota(z1 - z0), { lado: 'esq' });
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
    : [
        { s0: -PLAT, s1: 0, z: 0 },
        { s0: maxS, s1: maxS + PLAT, z: z1 - z0 },
      ];
  for (const q of patamaresDesenhados) p.cotaH(q.s0, q.s1, q.z + p.m(4), textoCota(q.s1 - q.s0), { yRef: q.z });

  // Legendas de patamar e apoio em posições livres, para não encobrir o desenho.
  if (!temPatamar) {
    for (const [sx, sy] of [
      [-PLAT / 2, -thLanding - p.m(2.5)],
      [maxS + PLAT / 2, z1 - z0 + p.m(1.5)],
    ] as const) {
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

  const nome = `${marca} ${tx(lang, 'corte')} ${letra}-${letra}`;
  const cb = p.caixa();
  p.titulo({ x: cb.minX, y: cb.maxY + p.m(E.texto.tituloMm + 6) }, nome, textoEscalaImpresso(lang, escala));
  return {
    id: `corte-${letra}`,
    tipo: 'corte',
    titulo: nome,
    escala,
    textoEscala: textoEscalaImpresso(lang, escala),
    lista: p.lista(),
    caixa: p.caixa(),
  };
}
