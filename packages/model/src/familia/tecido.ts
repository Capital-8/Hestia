/*
 * TECIDO (0.2.9): módulo reutilizável de pano sobre forma, sem nenhuma ligação com a cama. Hoje serve o lençol/colcha/manta;
 * a mesma API atende capas, toalhas e (futuras) cortinas.
 *
 * `gerarPanoSobreContorno` gera uma casca dupla (espessura de 3 mm, malha fechada na barra/bainha) que cobre o TOPO de um
 * prisma de planta retangular de quinas arredondadas, contorna a quina com um raio pequeno e cai pelos lados:
 *  - o comprimento de tecido que cai (`comprimentoQueda`) é CONSTANTE medido sobre a superfície: onde há mais ondas, pregas ou
 *    saliência de quina, a barra sobe; onde o pano está liso, desce mais. A altura da barra é consequência, não um corte reto;
 *  - ondas só para fora (nada entra no volume coberto), pregas em leque e saliência nas quinas, barra contínua e suavizada;
 *  - o lado +Y (cabeceira) não cai: o tecido some atrás/rente a ela.
 * Medidas em metros, no espaço [0, largura] × [0, profundidade] × [0, altura]; `altura` inclui a queda. O contorno do pano fica a
 * `folga` (≈ 45 mm: quina, saliência e dobras) do retângulo da caixa, então o chamador dimensiona o contêiner com essa folga.
 */

import type { MalhaEstofada } from './estofadoMalha.ts';

export type MalhaTecido = MalhaEstofada;

export interface OpcoesPano {
  largura: number;
  profundidade: number;
  altura: number;
  /** 0..1: amplitude das ondas. */
  fofo: number;
  /** Raio (m) da quina do contorno coberto. */
  raioCanto: number;
  /** Comprimento (m) de tecido que cai depois de contornar a quina; ausente = o máximo que cabe em `altura`. */
  comprimentoQueda?: number;
}

export function gerarPanoSobreContorno(o: OpcoesPano): MalhaTecido {
  const { largura, profundidade, altura, fofo, raioCanto } = o;
  const esp = 0.003;
  const rf = 0.02;
  const folga = 0.045;
  const amp = 0.008 + 0.005 * fofo;
  const a = Math.max(0.02, largura / 2 - folga - rf);
  const b = Math.max(0.02, profundidade / 2 - folga - rf);
  const r = Math.min(Math.max(0.005, raioCanto), a - 0.005, b - 0.005);
  const cx = largura / 2;
  const cy = profundidade / 2;
  const N = 320;
  const MT = 14;
  const MF = 6;
  const MW = 48;
  const topo = altura - esp - 0.002;
  // Comprimento de tecido que sobra depois de cobrir o topo e contornar a quina (medido sobre a superfície).
  const queda = o.comprimentoQueda ?? Math.max(0.01, topo - rf - 0.004 - 0.05);
  // Contorno retangular de quinas arredondadas, por comprimento de arco, começando em (a, 0) e girando no sentido anti-horário.
  const lx = 2 * (a - r);
  const ly = 2 * (b - r);
  const la = (Math.PI * r) / 2;
  const total = 2 * lx + 2 * ly + 4 * la;
  const contorno = (s: number): { x: number; y: number; nx: number; ny: number } => {
    let t = ((s % total) + total) % total;
    // Lado direito (sobe), arco superior direito, lado de cima (vai para a esquerda), arco, lado esquerdo (desce), arco, lado de baixo, arco.
    const segs: Array<[number, (u: number) => [number, number, number, number]]> = [
      [ly / 2, (u) => [a, u, 1, 0]],
      [la, (u) => { const t2 = u / r; return [a - r + r * Math.cos(t2), b - r + r * Math.sin(t2), Math.cos(t2), Math.sin(t2)]; }],
      [lx, (u) => [a - r - u, b, 0, 1]],
      [la, (u) => { const t2 = Math.PI / 2 + u / r; return [-(a - r) + r * Math.cos(t2), b - r + r * Math.sin(t2), Math.cos(t2), Math.sin(t2)]; }],
      [ly, (u) => [-a, b - r - u, -1, 0]],
      [la, (u) => { const t2 = Math.PI + u / r; return [-(a - r) + r * Math.cos(t2), -(b - r) + r * Math.sin(t2), Math.cos(t2), Math.sin(t2)]; }],
      [lx, (u) => [-(a - r) + u, -b, 0, -1]],
      [la, (u) => { const t2 = (3 * Math.PI) / 2 + u / r; return [a - r + r * Math.cos(t2), -(b - r) + r * Math.sin(t2), Math.cos(t2), Math.sin(t2)]; }],
      [ly / 2, (u) => [a, -(b - r) + u, 1, 0]],
    ];
    // O primeiro segmento começa no meio do lado direito (y = 0): desloca para ele.
    t = (t + ly / 2) % total;
    let acc = 0;
    for (let k = 0; k < segs.length; k++) {
      const [len, f] = segs[k]!;
      const u = t - acc;
      if (u <= len || k === segs.length - 1) {
        const [x, y, nx, ny] = f(Math.max(0, Math.min(len, u)));
        // O primeiro segmento percorre y de 0 a ly/2 com u medido de 0 em y = 0.
        return k === 0 ? { x, y: u, nx, ny } : { x, y, nx, ny };
      }
      acc += len;
    }
    return { x: a, y: 0, nx: 1, ny: 0 };
  };
  const smooth = (e0: number, e1: number, x: number): number => {
    const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };
  const pe: Array<{ x: number; y: number; nx: number; ny: number; s: number; canto: number; alfa: number; cai: number }> = [];
  for (let i = 0; i < N; i++) {
    const s = (total * i) / N;
    const p = contorno(s);
    // Peso de canto: 1 no meio do arco, 0 ao longo do lado.
    const dx = Math.abs(p.x) - (a - r);
    const dy = Math.abs(p.y) - (b - r);
    const canto = dx > 0 && dy > 0 ? Math.sin((Math.PI * Math.atan2(dy, dx)) / (Math.PI / 2)) ** 1 : 0;
    pe.push({ x: p.x, y: p.y, nx: p.nx, ny: p.ny, s, canto: Math.max(0, canto), alfa: Math.atan2(p.ny, p.nx), cai: 1 - smooth(b - r - 0.14, b - r + 0.005, p.y) });
  }
  const lambda = Math.max(0.06, Math.min(0.14, total / 26));
  const perfil: Array<{ r: number; fase: number; w: number }> = [];
  for (let j = 0; j <= MT; j++) perfil.push({ r: j / MT, fase: 0, w: -1 });
  for (let j = 1; j <= MF; j++) perfil.push({ r: 1, fase: j / MF, w: -2 });
  for (let j = 1; j <= MW; j++) perfil.push({ r: 1, fase: 1, w: j / MW });
  const linhas = perfil.length;
  const posicoes: number[] = [];
  const indices: number[] = [];
  // Deslocamento para fora (ondas, pregas de quina, saliência) em função de w (0 = quina, 1 = barra) numa coluna.
  const fora = (p: (typeof pe)[number], w: number): number => {
    const f = p.cai;
    const lado1 = 0.8 * (0.5 + 0.5 * Math.sin((2 * Math.PI * p.s) / lambda)) + 0.2 * (0.5 + 0.5 * Math.sin((2 * Math.PI * p.s) / (lambda * 2.3) + 2.1));
    const leque = 0.5 + 0.5 * Math.sin(6 * p.alfa);
    const afina = 1 - 0.75 * smooth(0.8, 1, w);
    const afinaC = 1 - 0.5 * smooth(0.8, 1, w);
    return amp * Math.pow(w, 1.15) * afina * lado1 * f + 0.022 * p.canto * Math.pow(w, 1.2) * afinaC * (0.3 + 0.7 * leque) * f + 0.016 * p.canto * Math.pow(w, 1.4) * afinaC * f;
  };
  // Altura da barra por coluna: acha a queda vertical h tal que o comprimento do tecido (curva com as ondas) seja `queda · f`.
  const hBarra: number[] = pe.map((p) => {
    const alvo = queda * p.cai;
    if (alvo <= 1e-6) return 0;
    const dw = 1 / MW;
    const o2: number[] = [];
    for (let k = 0; k <= MW; k++) o2.push(fora(p, k * dw));
    const comp = (h: number): number => {
      let c = 0;
      for (let k = 1; k <= MW; k++) c += Math.hypot(h * dw, o2[k]! - o2[k - 1]!);
      return c;
    };
    let lo = 0;
    let hi = alvo;
    for (let it = 0; it < 40; it++) {
      const mid = (lo + hi) / 2;
      if (comp(mid) < alvo) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  });
  // Suaviza ao longo do perímetro (a barra é uma linha contínua, sem degraus).
  const hSuave = hBarra.map((_, i) => {
    let s = 0;
    for (let d = -3; d <= 3; d++) s += hBarra[(i + d + N) % N]!;
    return s / 7;
  });
  const ponto = (i: number, j: number, lado: number): [number, number, number] => {
    const p = pe[i]!;
    const q = perfil[j]!;
    const e = lado === 1 ? esp : 0;
    if (q.w === -1) {
      const rr = q.r;
      const ondaTopo = 0.0009 * (1 + Math.sin((2 * Math.PI * p.s) / (lambda * 1.9) + 1.3)) * rr * rr;
      return [cx + p.x * rr, cy + p.y * rr, topo + ondaTopo + e];
    }
    if (q.w === -2) {
      const ang = (Math.PI / 2) * q.fase;
      const out = rf * Math.sin(ang) + e * Math.sin(ang);
      const dz = rf * (1 - Math.cos(ang));
      return [cx + p.x + p.nx * out, cy + p.y + p.ny * out, topo - dz + e * Math.cos(ang)];
    }
    const w = q.w;
    const out = rf + fora(p, w) + e;
    const z = topo - rf - hSuave[i]! * w;
    return [cx + p.x + p.nx * out, cy + p.y + p.ny * out, Math.max(0.002, z)];
  };
  const idx = (lado: number, i: number, j: number): number => lado * N * linhas + i * linhas + j;
  for (let lado = 0; lado < 2; lado++) {
    for (let i = 0; i < N; i++) for (let j = 0; j < linhas; j++) posicoes.push(...ponto(i, j, lado));
  }
  for (let lado = 0; lado < 2; lado++) {
    for (let i = 0; i < N; i++) {
      const k = (i + 1) % N;
      for (let j = 0; j + 1 < linhas; j++) {
        const a0 = idx(lado, i, j), a1 = idx(lado, k, j), a2 = idx(lado, k, j + 1), a3 = idx(lado, i, j + 1);
        if (lado === 1) indices.push(a0, a1, a2, a0, a2, a3);
        else indices.push(a0, a2, a1, a0, a3, a2);
      }
    }
  }
  const u = linhas - 1;
  for (let i = 0; i < N; i++) {
    const k = (i + 1) % N;
    const o0 = idx(1, i, u), o1 = idx(1, k, u), n0 = idx(0, i, u), n1 = idx(0, k, u);
    indices.push(o0, n1, o1, o0, n0, n1);
  }
  return { posicoes, indices, dimensaoBase: [largura, profundidade, altura] };
}


/**
 * Pregas de uma cortina (ou qualquer pano franzido): dado o pano disponível e a largura que ele ocupa, devolve a
 * profundidade (amplitude) da onda por prega, de modo que o comprimento de tecido por prega seja constante. A família de
 * cortina usa exatamente esta relação em fórmulas (amp = √(pano² − largura²) / 4 por prega, limitada a `ampMax`).
 */
export function amplitudeDePrega(panoTotal: number, larguraOcupada: number, pregas: number, ampMax = Infinity): number {
  if (!(pregas > 0)) return 0;
  const c = panoTotal / pregas;
  const p = larguraOcupada / pregas;
  return Math.min(ampMax, Math.sqrt(Math.max(0, c * c - p * p)) / 4);
}

export interface OpcoesCortinaCaida {
  /** Largura (m) que a folha ocupa. */
  largura: number;
  /** Profundidade total (m) da folha franzida: o dobro da amplitude das pregas mais a margem do tecido. */
  profundidade: number;
  /** Altura (m) da folha, do varão (topo) à barra. */
  altura: number;
  /** Número de pregas (ondas) ao longo da largura. */
  pregas: number;
  /** Semente do padrão das dobras: folhas com sementes diferentes têm dobras diferentes. */
  semente?: number;
}

/**
 * Folha de CORTINA pendurada (pano que cai de verdade): casca dupla fechada, no espaço [0, largura] × [0, profundidade] × [0, altura],
 * com o topo preso no varão (z = altura) e a barra solta embaixo (z ≈ 0).
 *  - as pregas são ondas macias (seno com um harmônico leve), com altura variando de uma prega para outra e fase que desliza com a
 *    altura, então os vincos descem em leve diagonal, sem o zigue-zague regular;
 *  - no alto as pregas são mais fundas (presas pelos ganchos) e vão se abrindo e suavizando rumo à barra;
 *  - o comprimento de tecido que cai é constante: onde a prega é funda a barra sobe um pouco, onde é rasa ela desce (barra ondulada);
 *  - a malha é normalizada na caixa: ao esticar a largura/profundidade/altura, as pregas se juntam e se aprofundam juntas.
 * No alto as pregas são regulares (presas pelos ganchos da fita franzidora); para baixo elas se abrem, ficam irregulares, de
 * profundidades diferentes e inclinam-se em "S" (dobras que se sobrepõem, mais visíveis quando a folha se junta numa pilha).
 * Determinística: mesmos valores e semente geram os mesmos arrays.
 */
export function gerarCortinaCaida(o: OpcoesCortinaCaida): MalhaTecido {
  const largura = Math.max(0.01, o.largura);
  const profundidade = Math.max(0.01, o.profundidade);
  const altura = Math.max(0.05, o.altura);
  const pregas = Math.max(2, Math.round(o.pregas));
  const ph = (Number.isFinite(o.semente ?? NaN) ? (o.semente as number) : 0) * 2.399;
  const esp = 0.0025;
  const margem = Math.min(profundidade / 2 - 0.0005, esp + 0.0035);
  const amp = Math.max(0.0005, profundidade / 2 - margem);
  const NU = pregas * 14;
  const NV = 40;
  const passo = largura / pregas;
  const smooth = (e0: number, e1: number, x: number): number => {
    const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };
  // Posição (x, y), altura relativa da barra e fase da prega no ponto (u, v); v = 0 no topo e 1 na barra.
  // A semente muda as fases E as frequências: duas folhas com sementes diferentes não têm o mesmo desenho de dobras.
  const sm = Number.isFinite(o.semente ?? NaN) ? (o.semente as number) : 0;
  const q1 = 0.5 + 0.5 * Math.sin(sm * 4.1 + 0.3);
  const q2 = 0.5 + 0.5 * Math.sin(sm * 7.7 + 1.1);
  const q3 = 0.5 + 0.5 * Math.sin(sm * 2.3 + 2.0);
  // Pano recolhido (pilha): pregas muito mais fundas que largas. As dobras tombam de lado e se sobrepõem, vistas de frente.
  const pilha = Math.min(1, Math.max(0, (profundidade / passo - 1.2) / 2.5));
  const ponto = (u: number, v: number): { x: number; y: number; sobe: number; w: number } => {
    const t0 = u * pregas;
    const solta = smooth(0.03, 0.65, v);
    const bordas = Math.min(1, 5 * Math.min(u, 1 - u));
    // Mais macio: as pregas perdem a profundidade e o vinco rumo à barra, e as cristas ficam arredondadas.
    const envelope = (1 - 0.5 * smooth(0.15, 1, v)) * (1 + 0.1 * Math.sin((8 + 3 * q1) * v + 1.2 + ph) * solta);
    const deriva = solta * (0.3 + 0.25 * q2) * Math.sin((1.7 + 0.8 * q1) * Math.PI * v + (0.9 + 0.5 * q3) * t0 + ph) * bordas
      + solta * 0.2 * Math.sin(0.37 * t0 * (1 + q3) + 3 * v + ph * 0.7) * bordas;
    const irregular = (0.14 + 0.16 * q2) * Math.sin(2 * Math.PI * (0.33 + 0.2 * q1) * t0 + 1.3 + ph) * smooth(0.04, 1, v) * bordas;
    const t = t0 + deriva + irregular;
    const variacao = 1 + (0.12 + 0.3 * solta + 0.35 * pilha) * (Math.sin((2.1 + 0.6 * q3) * t0 + 0.7 + ph) + 0.6 * Math.sin((4.6 + q1) * t0 + 1.9 + ph * 1.7)) / 1.6;
    const h2 = 0.04 + 0.2 * smooth(0, 1, v);
    const w = Math.max(-1, Math.min(1, (((Math.cos(2 * Math.PI * t) + h2 * Math.cos(4 * Math.PI * t + 0.8)) / (1 + h2)) * variacao * envelope) / 1.2));
    // Inclinação em "S" das dobras (cresce abaixo da fita) e balanço lento do conjunto, como o pano que cede ao próprio peso.
    const inclina = (0.12 + 0.1 * q2 + pilha * (0.55 + 0.25 * q3)) * passo * smooth(0.02, 0.4, v) * bordas * Math.sin(2 * Math.PI * t + 0.6 + pilha * 1.6 * Math.sin(2 * Math.PI * 0.8 * v + ph));
    const balanco = 0.012 * (0.5 + q1) * Math.sin(Math.PI * u) * Math.sin((1.3 + 0.7 * q3) * Math.PI * u + 0.5 + ph) * smooth(0.3, 1, v);
    const x = Math.min(largura, Math.max(0, u * largura + inclina + balanco));
    // Barra: onde a dobra é funda o pano gasta comprimento e a barra sobe; no ponto mais liso ela toca z = 0.
    const sobe = (0.016 * w * w + 0.012 * (0.5 + 0.5 * Math.sin(2 * Math.PI * t * 1.7 + 2 + ph))) * smooth(0.5, 1, v);
    return { x, y: profundidade / 2 + amp * w, sobe, w };
  };
  const grade: Array<Array<{ x: number; y: number; z: number; nx: number; ny: number }>> = [];
  for (let j = 0; j <= NV; j++) {
    const v = j / NV;
    const linha: Array<{ x: number; y: number; z: number; nx: number; ny: number }> = [];
    for (let i = 0; i <= NU; i++) {
      const u = i / NU;
      const du = 1 / (NU * 6);
      const p0 = ponto(Math.max(0, u - du), v);
      const p1 = ponto(Math.min(1, u + du), v);
      const p = ponto(u, v);
      const tx = p1.x - p0.x;
      const ty = p1.y - p0.y;
      const n = Math.hypot(tx, ty) || 1;
      linha.push({ x: p.x, y: p.y, z: altura * (p.sobe + (1 - p.sobe) * (1 - v)), nx: -ty / n, ny: tx / n });
    }
    grade.push(linha);
  }
  const posicoes: number[] = [];
  const indices: number[] = [];
  const nl = NV + 1;
  const nc = NU + 1;
  const id = (lado: number, i: number, j: number): number => lado * nl * nc + j * nc + i;
  for (let lado = 0; lado < 2; lado++) {
    const sinal = lado === 0 ? 1 : -1;
    for (let j = 0; j <= NV; j++) {
      for (let i = 0; i <= NU; i++) {
        const p = grade[j]![i]!;
        // A casca desloca pela normal da onda (no plano x-y), não só em y.
        posicoes.push(Math.min(largura, Math.max(0, p.x + sinal * p.nx * (esp / 2))), p.y + sinal * p.ny * (esp / 2), p.z);
      }
    }
  }
  // As duas faces seguem a topologia da grade (giro fixo): onde a dobra se vira em "S" a normal vira junto, sem inverter.
  for (let j = 0; j < NV; j++) {
    for (let i = 0; i < NU; i++) {
      const a = id(0, i, j), b = id(0, i + 1, j), c = id(0, i + 1, j + 1), d = id(0, i, j + 1);
      indices.push(a, b, c, a, c, d);
      const e = id(1, i, j), f = id(1, i + 1, j), g = id(1, i + 1, j + 1), h = id(1, i, j + 1);
      indices.push(e, g, f, e, h, g);
    }
  }
  const quad = (a: number, b: number, c: number, d: number, fora: [number, number, number]): void => {
    const pa = [posicoes[a * 3]!, posicoes[a * 3 + 1]!, posicoes[a * 3 + 2]!];
    const pb = [posicoes[b * 3]!, posicoes[b * 3 + 1]!, posicoes[b * 3 + 2]!];
    const pc = [posicoes[c * 3]!, posicoes[c * 3 + 1]!, posicoes[c * 3 + 2]!];
    const ux = pb[0]! - pa[0]!, uy = pb[1]! - pa[1]!, uz = pb[2]! - pa[2]!;
    const wx = pc[0]! - pa[0]!, wy = pc[1]! - pa[1]!, wz = pc[2]! - pa[2]!;
    const dot = (uy * wz - uz * wy) * fora[0] + (uz * wx - ux * wz) * fora[1] + (ux * wy - uy * wx) * fora[2];
    if (dot >= 0) indices.push(a, b, c, a, c, d);
    else indices.push(a, c, b, a, d, c);
  };
  // Fechamentos: topo, barra e as duas laterais.
  for (let i = 0; i < NU; i++) {
    quad(id(0, i, 0), id(1, i, 0), id(1, i + 1, 0), id(0, i + 1, 0), [0, 0, 1]);
    quad(id(0, i, NV), id(1, i, NV), id(1, i + 1, NV), id(0, i + 1, NV), [0, 0, -1]);
  }
  for (let j = 0; j < NV; j++) {
    quad(id(0, 0, j), id(1, 0, j), id(1, 0, j + 1), id(0, 0, j + 1), [-1, 0, 0]);
    quad(id(0, NU, j), id(1, NU, j), id(1, NU, j + 1), id(0, NU, j + 1), [1, 0, 0]);
  }
  return { posicoes, indices, dimensaoBase: [largura, profundidade, altura] };
}
