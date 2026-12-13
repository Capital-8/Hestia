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
