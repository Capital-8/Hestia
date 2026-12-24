/** Arranjos do setor social: estar em volta da TV, mesa de jantar solta no meio, varandas. */

import type { Ret } from '../tipos.ts';
import { caixaDoMovel, crescer, cruza, movel, naFace, OPOSTA, type Espaco, type Face, type Frente } from './espaco.ts';

const deitada = (n: Frente): boolean => n === 'N' || n === 'S';
const centroDe = (r: Ret): { x: number; y: number } => ({ x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 });

/** Passo das posições ao longo da parede (m). */
const PASSO = 0.15;
const PROF_RACK = 0.38;
/** Queda do pendente (mm): a cúpula fica acima da linha dos olhos e não tapa a sala. */
const ALTURA_DO_PENDENTE = 600;
const PROF_SOFA = 0.9;
/** Folga mínima entre a mesa posta e o sofá (m). */
const FOLGA_DO_SOFA = 0.25;
/** Mesa de jantar posta, solta ou de parede. */
export const MESAS: ReadonlySet<string> = new Set(['fam_mesa_cadeiras', 'fam_mesa_jantar']);

function* posicoes(f: Face, L: number): Generator<number> {
  const a = f.de + L / 2 + 0.07;
  const b = f.ate - L / 2 - 0.07;
  if (b < a - 1e-6) return;
  const n = Math.max(1, Math.round((b - a) / PASSO));
  for (let k = 0; k <= n; k++) yield a + ((b - a) * k) / n;
}

export interface OpcaoEstar {
  readonly pontos: number;
  /** Entre a TV e o sofá: a mesa de jantar não entra aqui. */
  readonly cone: Ret;
  aplicar(): boolean;
}

/** Posições de rack e sofá frente a frente, da melhor para a pior. */
export function opcoesDeEstar(e: Espaco, comJantar: boolean): OpcaoEstar[] {
  const out: (OpcaoEstar & { pontos: number })[] = [];
  const meio = centroDe(e.principal());
  for (const f of e.faces) {
    for (const Lr of [2.2, 1.8, 1.5]) {
      for (const s of posicoes(f, Lr)) {
        const rack = naFace(f, s, Lr, PROF_RACK, 0.01);
        if (!e.cabe(rack)) continue;
        const ate = e.fundoAte(f, s);
        for (const Ls of [2.4, 2.1, 1.8]) {
          const naParede = ate - PROF_RACK - PROF_SOFA - 0.03;
          const vaos = naParede > 3.4 ? [2.4, 2.7, 3.0] : naParede >= 1.75 ? [naParede, ...(naParede >= 3.05 ? [2.3] : [])] : [];
          for (const vao of vaos) {
            const encostado = Math.abs(vao - naParede) < 1e-6;
            const atras = ate - (PROF_RACK + vao + PROF_SOFA);
            // Atrás do sofá ou se passa, ou não há vão nenhum.
            if (!encostado && atras < 0.75) continue;
            const sofa = naFace(f, s, Ls, PROF_SOFA, PROF_RACK + vao);
            if (!e.cabe(sofa)) continue;
            const cone = naFace(f, s, Math.min(Lr, Ls), vao, PROF_RACK);
            if (!e.cabe(cone, { zonas: false })) continue;
            const oposta = e.faces.find((q) => q.n === OPOSTA[f.n] && encostado && cruza(naFace(q, s, 0.2, 0.2), { ...sofa, ...crescer(sofa, 0.1) }));
            const cruzado = e.zonas.filter((z) => cruza(z, cone)).length;
            const c = centroDe(cone);
            const pontos =
              10 -
              Math.abs(vao - 2.6) * 1.4 -
              (vao < 2.15 ? 1.5 : 0) +
              (Ls - 1.8) * 1.4 +
              (Lr - 1.5) * 0.6 +
              (f.externa ? (f.daRua ? -3 : -1.2) : 1.2) +
              (!encostado || !oposta ? 0.1 : oposta.externa ? (oposta.daRua ? -2.2 : -0.4) : 0.8) -
              cruzado * 0.8 -
              (comJantar ? 0 : Math.hypot(c.x - meio.x, c.y - meio.y) * 0.35) -
              Math.abs(s - (f.de + f.ate) / 2) * 0.12;
            out.push({
              pontos,
              cone,
              aplicar: () => {
                const antes = e.marca();
                e.por(movel(e.chave, 'fam_painel_ripado_rack', rack, f.n, { cega: true }), movel(e.chave, 'fam_tv', naFace(f, s, 1.22, 0.08, 0.09), f.n, { z: 0.95, solto: true, cega: true }));
                e.por(movel(e.chave, 'fam_sofa', sofa, OPOSTA[f.n], { cega: encostado, valores: { lugares: Ls >= 2 ? 3 : 2 } }));
                if (e.passa() && e.temOndeAbrir(comJantar ? 1.5 : 1.2)) return true;
                e.desfazer(antes);
                return false;
              },
            });
          }
        }
      }
    }
  }
  return out.sort((a, b) => b.pontos - a.pontos);
}

/** O que completa o estar: tapete, mesa de centro, poltrona, luminária de piso. */
export function completarEstar(e: Espaco): void {
  const rack = e.moveis.find((m) => m.familia === 'fam_painel_ripado_rack');
  const sofa = e.moveis.find((m) => m.familia === 'fam_sofa');
  if (!rack || !sofa) return;
  const h = deitada(rack.frente);
  const s = h ? rack.x : rack.y;
  const rk = caixaDoMovel(rack);
  const sf = caixaDoMovel(sofa);
  const [a, b] = h ? [Math.min(rk.y1, sf.y1), Math.max(rk.y0, sf.y0)] : [Math.min(rk.x1, sf.x1), Math.max(rk.x0, sf.x0)];
  const vao = b - a;
  const sinal = (h ? sf.y0 > rk.y0 : sf.x0 > rk.x0) ? 1 : -1;
  const faixa = (de: number, ate: number, L: number, centro = s): Ret => {
    const [p, q] = sinal > 0 ? [b - ate, b - de] : [a + de, a + ate];
    return h ? { x0: centro - L / 2, x1: centro + L / 2, y0: p, y1: q } : { y0: centro - L / 2, y1: centro + L / 2, x0: p, x1: q };
  };
  // Tapete sob a frente do sofá e a mesa de centro.
  const fundoTapete = Math.min(1.9, vao - 0.35);
  for (const Lt of [Math.min(2.9, sofa.L + 0.5), sofa.L, sofa.L - 0.4]) {
    const tapete = faixa(-0.3, fundoTapete, Lt);
    if (!e.cabe(tapete, { zonas: false, moveis: false })) continue;
    e.por(movel(e.chave, 'fam_bloco_caixa', tapete, 'S', { solto: true, valores: { A: 12, material: 'comp_tecido_la' } }));
    break;
  }
  if (vao >= 1.7) e.tentar(movel(e.chave, 'fam_mesa_centro', faixa(0.45, 0.45 + Math.min(0.6, vao - 1.05), 1.0), sofa.frente));
  // Poltrona de lado para a TV, na lateral que tiver lugar e sem fechar passagem nem encostar na mesa.
  const moveisDePassagem = e.moveis.filter((m) => MESAS.has(m.familia) || m.familia === 'fam_cadeira' || m.familia === 'fam_cadeira_bracos');
  for (const lado of [1, -1]) {
    // Junto da mesa de centro, em L com o sofá: solta na lateral ela parece esquecida.
    const centro = s + lado * Math.max(sofa.L / 2, 1.12);
    const r = faixa(0.35, 1.15, 0.85, centro);
    if (moveisDePassagem.some((m) => cruza(crescer(r, 0.45), caixaDoMovel(m)))) continue;
    const frente: Frente = h ? (lado > 0 ? 'O' : 'L') : lado > 0 ? 'S' : 'N';
    if (e.tentar(movel(e.chave, 'fam_poltrona', r, frente))) break;
  }
  for (const lado of [-1, 1]) {
    const r = faixa(-0.55, -0.2, 0.35, s + lado * (sofa.L / 2 + 0.25));
    if (e.tentar(movel(e.chave, 'fam_luz_piso', r, sofa.frente))) break;
  }
}

/** Mesa de jantar solta, com passagem à volta das cadeiras; devolve os lugares. */
export function arranjarJantar(e: Espaco, perto?: { x: number; y: number }): number {
  const alvo = perto ?? centroDe(e.principal());
  // Largura da mesa, lugares e folga à volta das cadeiras.
  const mesas: [number, number, number][] = [
    [2.0, 6, 0.6],
    [1.8, 6, 0.55],
    [1.6, 6, 0.5],
    [1.6, 6, 0.35],
    [1.2, 4, 0.5],
    [1.2, 4, 0.3],
    [1.2, 4, 0.18],
  ];
  for (const [L, lugares, folga] of mesas) {
    const sofas = e.moveis.filter((m) => m.familia === 'fam_sofa').map((m) => crescer(caixaDoMovel(m), FOLGA_DO_SOFA));
    type Opcao = { r: Ret; frente: Frente; d: number; ordem: number };
    const top: Opcao[] = [];
    let pior = Number.POSITIVE_INFINITY;
    const contar = (o: Opcao): void => {
      if (top.length < 30) {
        top.push(o);
        if (top.length === 30) pior = Math.max(...top.map((x) => x.d));
      } else if (o.d < pior) {
        let k = 0;
        for (let i = 1; i < top.length; i++) {
          if (top[i]!.d > top[k]!.d || (top[i]!.d === top[k]!.d && top[i]!.ordem > top[k]!.ordem)) k = i;
        }
        top[k] = o;
        pior = Math.max(...top.map((x) => x.d));
      }
    };
    for (const q of e.posicoesDeMesa(L, folga)) {
      const d = Math.hypot(q.x - alvo.x, q.y - alvo.y);
      if (d > pior) continue;
      if (sofas.some((z) => cruza(z, q.r))) continue;
      if (!(e.cabe(q.r, { base: false }) && e.cabe(crescer(q.r, folga), { zonas: false, base: false }))) continue;
      contar({ r: q.r, frente: q.frente, d, ordem: q.ordem });
    }
    // Sala pequena: a cabeceira da mesa encosta na parede.
    if (top.length === 0 && L <= 1.6) {
      let ordem = 0;
      for (const f of e.faces) {
        for (const s of posicoes(f, 1.92)) {
          const r = naFace(f, s, 1.92, L, 0.01);
          if (sofas.some((z) => cruza(z, r))) continue;
          if (e.cabe(r) && e.cabe(naFace(f, s, 1.92 + folga * 2, L + folga, 0.01), { zonas: false })) {
            contar({ r, frente: deitada(f.n) ? 'L' : 'S', d: Math.hypot((r.x0 + r.x1) / 2 - alvo.x, (r.y0 + r.y1) / 2 - alvo.y), ordem: ordem++ });
          }
        }
      }
    }
    const opcoes = top.sort((a, b) => a.d - b.d || a.ordem - b.ordem);
    for (const o of opcoes) {
      if (!e.tentar(movel(e.chave, 'fam_mesa_cadeiras', o.r, o.frente, { valores: { P: 900, cadeiras: lugares } }))) continue;
      const c = centroDe(o.r);
      const n = 2;
      for (let k = 0; k < n; k++) {
        const d = (k - (n - 1) / 2) * (L / (n + 0.4));
        const [x, y] = o.frente === 'S' ? [c.x + d, c.y] : [c.x, c.y + d];
        e.por(movel(e.chave, 'fam_luz_pendente', { x0: x - 0.15, x1: x + 0.15, y0: y - 0.15, y1: y + 0.15 }, 'S', { solto: true, doTeto: 0, valores: { A: ALTURA_DO_PENDENTE } }));
      }
      return lugares;
    }
  }
  return mesaDeParede(e, alvo);
}

/** Casa pequena: mesa encostada na parede, com uma cadeira em cada ponta. */
function mesaDeParede(e: Espaco, alvo: { x: number; y: number }): number {
  const CADEIRA = 0.46;
  const PROF = 0.7;
  for (const L of [1.1, 0.9]) {
    const total = L + 2 * CADEIRA;
    const vagas = e.faces
      .flatMap((f) => [...posicoes(f, total)].map((s) => ({ f, s, r: naFace(f, s, total, PROF, 0.01) })))
      .filter(({ r }) => e.cabe(r) && !e.moveis.some((m) => m.familia === 'fam_sofa' && cruza(crescer(caixaDoMovel(m), FOLGA_DO_SOFA), r)))
      .sort((p, q) => Number(q.f.externa) - Number(p.f.externa) || Math.hypot(centroDe(p.r).x - alvo.x, centroDe(p.r).y - alvo.y) - Math.hypot(centroDe(q.r).x - alvo.x, centroDe(q.r).y - alvo.y));
    for (const { f, s } of vagas) {
      const pontas = deitada(f.n) ? (['L', 'O'] as const) : (['N', 'S'] as const);
      const mesa = movel(e.chave, 'fam_mesa_jantar', naFace(f, s, L, PROF, 0.01), f.n);
      const cadeiras = [-1, 1].map((d, k) => movel(e.chave, 'fam_cadeira', naFace(f, s + d * (L / 2 + CADEIRA / 2 - 0.06), CADEIRA, 0.45, 0.13), pontas[k]!));
      if (!e.tentar(mesa, ...cadeiras.map((c) => ({ ...c, solto: true })))) continue;
      const c = centroDe(naFace(f, s, L, PROF, 0.01));
      e.por(movel(e.chave, 'fam_luz_pendente', { x0: c.x - 0.15, x1: c.x + 0.15, y0: c.y - 0.15, y1: c.y + 0.15 }, 'S', { solto: true, doTeto: 0, valores: { A: ALTURA_DO_PENDENTE } }));
      return 2;
    }
  }
  return 0;
}

/** Aparador na parede mais livre do cômodo. */
export function porAparador(e: Espaco, larguras: readonly number[], prof = 0.42): boolean {
  for (const L of larguras) {
    for (const f of [...e.faces].sort((a, b) => Number(a.externa) - Number(b.externa))) {
      for (const [a, b] of e.livres(f, prof + 0.02, L)) {
        const s = (a + b) / 2;
        if (e.tentar(movel(e.chave, 'fam_aparador', naFace(f, s, L, prof, 0.01), f.n))) return true;
      }
    }
  }
  return false;
}

/** Varanda: poltronas de costas para a casa; a gourmet leva mesa e bancada de churrasqueira. */
export function arranjarVaranda(e: Espaco, gourmet: boolean): void {
  if (gourmet) {
    const faces = [...e.faces].sort((a, b) => b.ate - b.de - (a.ate - a.de));
    busca: for (const f of faces) {
      for (const [a, b] of e.livres(f, 0.64, 1.3)) {
        // No canto, longe do meio da varanda.
        for (const s of [a + 0.65, b - 0.65]) if (e.tentar(movel(e.chave, 'fam_ilha_gourmet', naFace(f, s, 1.2, 0.62, 0.01), f.n))) break busca;
      }
    }
    arranjarJantar(e);
    return;
  }
  const opcoes = e.faces.flatMap((f) => e.livres(f, 0.62, 1.75).map(([a, b]) => ({ f, s: (a + b) / 2 })));
  for (const { f, s } of opcoes) {
    const antes = e.marca();
    const p = [-0.62, 0.62].map((d) => movel(e.chave, 'fam_cadeira_bracos', naFace(f, s + d, 0.58, 0.54, 0.08), f.n));
    if (e.tentar(...p, movel(e.chave, 'fam_mesa_lateral', naFace(f, s, 0.45, 0.45, 0.08), f.n))) return;
    e.desfazer(antes);
  }
}
