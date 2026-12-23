/** Cozinha com bancada contínua, banheiros e área de serviço. */

import type { Ret } from '../tipos.ts';
import { caixaDoMovel, cruza, movel, naFace, OPOSTA, type Espaco, type Face, type Movel } from './espaco.ts';

const PROF_BANCADA = 0.6;
const GELADEIRA = 0.76;
const BANCADA_CHEIA = 4.2;
const BANCADA_MINIMA = 2.4;

interface Trecho {
  readonly f: Face;
  readonly a: number;
  readonly b: number;
}

/** Módulo da bancada, medido a partir da ponta `a` do trecho. */
interface Modulo {
  readonly tipo: 'geladeira' | 'cuba' | 'gavetas' | 'fogao' | 'armario' | 'maquina';
  readonly L: number;
}

const perpendiculares = (a: Face, b: Face): boolean => (a.n === 'N' || a.n === 'S') !== (b.n === 'N' || b.n === 'S');

/** Módulos de um trecho reto: geladeira numa ponta, cuba e fogão com preparo entre eles. */
function modulosRetos(total: number, comMaquina: boolean): Modulo[] | null {
  let livre = total - GELADEIRA;
  if (livre < 1.9) return null;
  const m: Modulo[] = [{ tipo: 'geladeira', L: GELADEIRA }];
  const maquina = comMaquina && livre >= 3.0;
  if (maquina) livre -= 0.62;
  const ponta = livre >= 2.4 ? 0.3 : 0;
  const extra = Math.max(0, Math.min(livre, BANCADA_CHEIA) - (1.0 + 0.6 + 0.6 + ponta));
  m.push({ tipo: 'cuba', L: livre >= 2.2 ? 1.0 : 0.8 });
  m.push({ tipo: 'gavetas', L: Math.max(0.5, Math.min(livre, 2.2) - m[1]!.L - 0.6 + Math.min(extra, 0.6)) });
  m.push({ tipo: 'fogao', L: 0.6 });
  const resto = ponta + Math.max(0, extra - 0.6);
  if (resto >= 0.25) m.push({ tipo: 'armario', L: resto });
  if (maquina) m.push({ tipo: 'maquina', L: 0.62 });
  return m;
}

function pecasDaBancada(e: Espaco, t: Trecho, ms: readonly Modulo[], inverte: boolean): { chao: Movel[]; alto: Movel[]; bancada: number } {
  const chao: Movel[] = [];
  const alto: Movel[] = [];
  let bancada = 0;
  let s = inverte ? t.b : t.a;
  const passo = inverte ? -1 : 1;
  const { f } = t;
  for (const m of ms) {
    const c = s + (passo * m.L) / 2;
    const base = (P: number, L = m.L): Ret => naFace(f, c, L, P, 0.01);
    if (m.tipo === 'geladeira') chao.push(movel(e.chave, 'fam_geladeira', base(0.68, 0.7), f.n, { cega: true, valores: { portas: 'duas' } }));
    else if (m.tipo === 'maquina') chao.push(movel(e.chave, 'fam_maquina_lavar', base(0.58, 0.6), f.n));
    else {
      bancada += m.L;
      const familia = m.tipo === 'cuba' ? 'fam_base_pia' : m.tipo === 'fogao' ? 'fam_base_cooktop' : m.tipo === 'gavetas' ? 'fam_base_gavetas' : 'fam_armario_baixo';
      chao.push(movel(e.chave, familia, base(PROF_BANCADA), f.n, { valores: { A: 860, ...(m.tipo === 'armario' ? { nPortas: m.L >= 0.7 ? 2 : 1 } : {}) } }));
      if (m.tipo === 'fogao') {
        alto.push(movel(e.chave, 'fam_cooktop', naFace(f, c, 0.58, 0.51, 0.05), f.n, { z: 0.862, solto: true }));
        alto.push(movel(e.chave, 'fam_coifa', naFace(f, c, 0.6, 0.48, 0.01), f.n, { z: 1.62, solto: true, cega: true, valores: { A: 900 } }));
      } else if (m.tipo !== 'cuba' && m.L >= 0.45) alto.push(movel(e.chave, 'fam_aereo', base(0.34), f.n, { solto: true, cega: true, valores: { zFixacao: 1500, nPortas: m.L >= 0.7 ? 2 : 1 } }));
    }
    s += passo * m.L;
  }
  return { chao, alto, bancada };
}

/** Cozinha linear, em L ou em duas linhas; devolve os metros de bancada (0 = não coube). */
export function arranjarCozinha(e: Espaco, comMaquina: boolean): number {
  const trechos: Trecho[] = e.faces.flatMap((f) => e.livres(f, PROF_BANCADA + 0.02, 0.6).map(([a, b]) => ({ f, a, b })));
  interface Opcao {
    pontos: number;
    montar(): { chao: Movel[]; alto: Movel[]; bancada: number };
  }
  const opcoes: Opcao[] = [];
  for (const t of trechos) {
    const total = Math.min(t.b - t.a, BANCADA_CHEIA + GELADEIRA + (comMaquina ? 0.62 : 0));
    const ms = modulosRetos(total, comMaquina);
    if (!ms) continue;
    const bancada = ms.filter((m) => m.tipo !== 'geladeira' && m.tipo !== 'maquina').reduce((s, m) => s + m.L, 0);
    for (const inverte of [false, true]) {
      const trecho = inverte ? { ...t, a: t.b - total } : { ...t, b: t.a + total };
      opcoes.push({ pontos: bancada + (t.f.externa ? 0.6 : 0) - (t.f.daRua ? 0.3 : 0), montar: () => pecasDaBancada(e, inverte ? { ...trecho, b: t.b } : trecho, ms, inverte) });
    }
  }
  // Em L: o primeiro braço vai até o canto; o segundo começa depois dele.
  for (const p of trechos) {
    for (const q of trechos) {
      if (p.f === q.f || !perpendiculares(p.f, q.f)) continue;
      const cantoP = q.f.fixo;
      const cantoQ = p.f.fixo;
      const pNoFim = Math.abs(p.b - cantoP) < 0.12;
      const pNoInicio = Math.abs(p.a - cantoP) < 0.12;
      const qNoFim = Math.abs(q.b - cantoQ) < 0.12;
      const qNoInicio = Math.abs(q.a - cantoQ) < 0.12;
      if (!(pNoFim || pNoInicio) || !(qNoFim || qNoInicio)) continue;
      const lp = Math.min(p.b - p.a, 3.6);
      const lq = Math.min(q.b - q.a, 3.2) - PROF_BANCADA - 0.03;
      if (lp < GELADEIRA + 1.4 || lq < 0.6) continue;
      const cuba = Math.min(1.0, lp - GELADEIRA - 0.6);
      // Do canto para fora no segundo braço: preparo e fogão.
      const preparo = lq >= 1.2 ? Math.min(0.8, lq - 0.6) : 0;
      const fogaoNoQ = lq >= 0.6;
      if (!fogaoNoQ || cuba < 0.8) continue;
      const sobraP = lp - GELADEIRA - cuba;
      const sobraQ = lq - preparo - 0.6;
      const mp: Modulo[] = [{ tipo: 'geladeira', L: GELADEIRA }, ...(sobraP >= 1.2 ? [{ tipo: 'gavetas', L: sobraP - 0.6 } as Modulo] : []), { tipo: 'cuba', L: cuba }, { tipo: 'armario', L: sobraP >= 1.2 ? 0.6 : sobraP }];
      const mq: Modulo[] = [...(preparo ? [{ tipo: 'gavetas', L: preparo } as Modulo] : []), { tipo: 'fogao', L: 0.6 }, ...(comMaquina && sobraQ >= 0.62 ? [{ tipo: 'maquina', L: 0.62 } as Modulo] : sobraQ >= 0.3 ? [{ tipo: 'armario', L: sobraQ } as Modulo] : [])];
      const bancada = lp - GELADEIRA + lq;
      opcoes.push({
        pontos: Math.min(bancada, 4.8) + 0.4 + (p.f.externa ? 0.6 : 0),
        montar: () => {
          const tp = pNoFim ? { ...p, a: p.b - lp } : { ...p, b: p.a + lp };
          const tq = qNoInicio ? { ...q, a: cantoQ + PROF_BANCADA + 0.03, b: cantoQ + PROF_BANCADA + 0.03 + lq } : { ...q, b: cantoQ - PROF_BANCADA - 0.03, a: cantoQ - PROF_BANCADA - 0.03 - lq };
          const x = pecasDaBancada(e, tp, mp, pNoInicio);
          const y = pecasDaBancada(e, tq, mq, qNoFim);
          return { chao: [...x.chao, ...y.chao], alto: [...x.alto, ...y.alto], bancada: x.bancada + y.bancada };
        },
      });
    }
  }
  // Duas linhas: geladeira e armários de um lado, cuba e fogão do outro.
  for (const p of trechos) {
    for (const q of trechos) {
      if (q.f.n !== OPOSTA[p.f.n] || Math.abs(p.f.fixo - q.f.fixo) < PROF_BANCADA * 2 + 0.9) continue;
      const lp = Math.min(p.b - p.a, 3.4);
      const lq = Math.min(q.b - q.a, 2.4);
      if (lp < 2.0 || lq < GELADEIRA + 0.6) continue;
      const mp: Modulo[] = [{ tipo: 'cuba', L: lp >= 2.4 ? 1.0 : 0.8 }, { tipo: 'gavetas', L: 0 }, { tipo: 'fogao', L: 0.6 }].map((m) => m as Modulo);
      const preparo = Math.min(1.0, lp - mp[0]!.L - 0.6);
      const sobra = lp - mp[0]!.L - 0.6 - preparo;
      const linha: Modulo[] = [mp[0]!, { tipo: 'gavetas', L: preparo }, mp[2]!, ...(sobra >= 0.3 ? [{ tipo: 'armario', L: sobra } as Modulo] : [])];
      const outra: Modulo[] = [{ tipo: 'geladeira', L: GELADEIRA }, ...(comMaquina && lq - GELADEIRA >= 1.22 ? [{ tipo: 'maquina', L: 0.62 } as Modulo] : []), { tipo: 'armario', L: 0 }];
      const usada = outra.reduce((s, m) => s + m.L, 0);
      outra[outra.length - 1] = { tipo: 'armario', L: lq - usada };
      opcoes.push({
        pontos: Math.min(lp + (lq - usada), 4.6) - 0.1 + (p.f.externa ? 0.6 : 0),
        montar: () => {
          const x = pecasDaBancada(e, p, linha, false);
          const y = pecasDaBancada(e, q, outra, false);
          return { chao: [...x.chao, ...y.chao], alto: [...x.alto, ...y.alto], bancada: x.bancada + y.bancada };
        },
      });
    }
  }
  opcoes.sort((a, b) => b.pontos - a.pontos);
  for (const minimo of [BANCADA_MINIMA, 1.8]) {
    for (const o of opcoes) {
      const { chao, alto, bancada } = o.montar();
      if (bancada < minimo - 1e-6) continue;
      const antes = e.marca();
      if (!e.tentar(...chao)) continue;
      // Diante da bancada, 85 cm para trabalhar.
      // O armário de canto se abre pelo lado: o outro braço na frente dele não atrapalha.
      const folga = chao.every((m) => m.familia === 'fam_armario_baixo' || frenteLivre(e, m, 0.8));
      if (!folga) {
        e.desfazer(antes);
        continue;
      }
      const semAlto = e.marca();
      e.por(...alto);
      if (e.temOndeAbrir(0.8)) return bancada;
      // Cozinha pequena: os aéreos saem para a janela ficar sobre a bancada.
      e.desfazer(semAlto);
      if (e.temOndeAbrir(0.6)) return bancada;
      e.desfazer(antes);
    }
  }
  return 0;
}

/** Espaço atrás de quem senta na banqueta (m). */
const ATRAS_DA_BANQUETA = 0.8;

/** Folga de 0,9 m nas duas pontas da ilha, ou ponta encostada de vez na parede/móvel (península). */
function pontasLivres(e: Espaco, caixa: Ret, aoLongoX: boolean): boolean {
  const FOLGA = 0.9;
  const TOCA = 0.02;
  for (const dir of [-1, 1] as const) {
    const folga: Ret = aoLongoX
      ? { x0: dir < 0 ? caixa.x0 - FOLGA : caixa.x1, x1: dir < 0 ? caixa.x0 : caixa.x1 + FOLGA, y0: caixa.y0, y1: caixa.y1 }
      : { x0: caixa.x0, x1: caixa.x1, y0: dir < 0 ? caixa.y0 - FOLGA : caixa.y1, y1: dir < 0 ? caixa.y0 : caixa.y1 + FOLGA };
    if (e.cabe(folga, { zonas: false })) continue;
    // Só parede serve de apoio à península: ilha encostada em geladeira tranca a porta dela.
    const toca: Ret = aoLongoX
      ? { x0: dir < 0 ? caixa.x0 - TOCA : caixa.x1, x1: dir < 0 ? caixa.x0 : caixa.x1 + TOCA, y0: caixa.y0, y1: caixa.y1 }
      : { x0: caixa.x0, x1: caixa.x1, y0: dir < 0 ? caixa.y0 - TOCA : caixa.y1, y1: dir < 0 ? caixa.y0 : caixa.y1 + TOCA };
    // Beirada aberta para o cômodo vizinho não é parede.
    if (e.cabe(toca, { zonas: false, moveis: false }) || e.desimpedido(toca)) return false;
  }
  return true;
}

/** Na cozinha aberta, bancada alta solta com banquetas do lado da sala; devolve o comprimento. */
export function porBancadaDeRefeicao(e: Espaco, comBanquetas = true): number {
  const chao = e.moveis.filter((m) => !m.solto);
  const cx = chao.reduce((s, m) => s + m.x, 0) / Math.max(1, chao.length);
  const cy = chao.reduce((s, m) => s + m.y, 0) / Math.max(1, chao.length);
  for (const L of [1.8, 1.5, 1.2]) {
    let melhor: { d: number; pecas: Movel[] } | null = null;
    for (const r of e.rets) {
      // Além da malha, as posições com a ponta rente a uma parede (península).
      const rentes = (eixo: 'x' | 'y'): number[] =>
        e.faces.filter((f) => (eixo === 'x' ? f.n === 'L' || f.n === 'O' : f.n === 'N' || f.n === 'S')).map((f) => f.fixo + (f.n === 'L' || f.n === 'N' ? 0.005 + L / 2 : -0.005 - L / 2));
      const malha = (de: number, ate: number): number[] => Array.from({ length: Math.max(0, Math.floor((ate - de) / 0.15 + 1e-6) + 1) }, (_, k) => de + k * 0.15);
      for (const x of [...malha(r.x0 + 0.4, r.x1 - 0.3), ...rentes('x')]) {
        for (const y of [...malha(r.y0 + 0.4, r.y1 - 0.3), ...rentes('y')]) {
          for (const frente of ['N', 'S', 'L', 'O'] as const) {
            // `frente` é o lado das banquetas, oposto à bancada de trabalho.
            const [dx, dy] = frente === 'N' ? [0, 1] : frente === 'S' ? [0, -1] : frente === 'L' ? [1, 0] : [-1, 0];
            if ((cx - x) * dx + (cy - y) * dy > -0.7) continue;
            const [w, h] = dy !== 0 ? [L, 0.6] : [0.6, L];
            const caixa = { x0: x - w / 2, x1: x + w / 2, y0: y - h / 2, y1: y + h / 2 };
            const tras = { x0: caixa.x0 - (dx > 0 ? 0.9 : 0), x1: caixa.x1 + (dx < 0 ? 0.9 : 0), y0: caixa.y0 - (dy > 0 ? 0.9 : 0), y1: caixa.y1 + (dy < 0 ? 0.9 : 0) };
            // As banquetas olham para a cozinha de fora dela: do lado delas não há bancada por perto.
            const fora = { x0: caixa.x0 - (dx < 0 ? 1.6 : 0), x1: caixa.x1 + (dx > 0 ? 1.6 : 0), y0: caixa.y0 - (dy < 0 ? 1.6 : 0), y1: caixa.y1 + (dy > 0 ? 1.6 : 0) };
            if (chao.some((m) => cruza(caixaDoMovel(m), fora))) continue;
            // Atrás de quem senta na banqueta ainda há 0,75 m: nada de banqueta virada para a parede.
            const folga = comBanquetas ? ATRAS_DA_BANQUETA : 0.9;
            const assento = { x0: caixa.x0 - (dx < 0 ? folga : 0), x1: caixa.x1 + (dx > 0 ? folga : 0), y0: caixa.y0 - (dy < 0 ? folga : 0), y1: caixa.y1 + (dy > 0 ? folga : 0) };
            if (!e.cabe(caixa) || !e.cabe(tras, { zonas: false }) || !e.desimpedido(assento)) continue;
            if (!pontasLivres(e, caixa, dy !== 0)) continue;
            const d = Math.hypot(cx - x, cy - y);
            if (melhor && d >= melhor.d) continue;
            const bancos = (comBanquetas ? (L >= 1.5 ? [-0.45, 0.45] : [0]) : []).map((k): Movel => {
              const [bx, by] = [x + dx * 0.4 + (dy !== 0 ? k : 0), y + dy * 0.4 + (dx !== 0 ? k : 0)];
              return { familia: 'fam_banqueta', ambiente: e.chave, x: bx, y: by, frente: OPOSTA[frente], L: 0.38, P: 0.38, solto: true };
            });
            const pecas = [movel(e.chave, 'fam_bancada_alta', caixa, frente, { valores: { A: 920 } }), ...bancos];
            const antes = e.marca();
            if (e.tentar(...pecas)) melhor = { d, pecas };
            e.desfazer(antes);
          }
        }
      }
    }
    if (melhor) {
      e.por(...melhor.pecas);
      return L;
    }
  }
  return 0;
}

/** Área livre de outros móveis e paredes diante da peça. */
export function frenteLivre(e: Espaco, m: Movel, fundo: number): boolean {
  const d = m.P / 2;
  const w = m.L / 2 - 0.03;
  const r: Ret =
    m.frente === 'S'
      ? { x0: m.x - w, x1: m.x + w, y0: m.y - d - fundo, y1: m.y - d - 0.005 }
      : m.frente === 'N'
        ? { x0: m.x - w, x1: m.x + w, y0: m.y + d + 0.005, y1: m.y + d + fundo }
        : m.frente === 'L'
          ? { x0: m.x + d + 0.005, x1: m.x + d + fundo, y0: m.y - w, y1: m.y + w }
          : { x0: m.x - d - fundo, x1: m.x - d - 0.005, y0: m.y - w, y1: m.y + w };
  return e.cabe(r, { zonas: false });
}

/** Banheiro: chuveiro no fundo, vaso e bancada com espelho; devolve quantas das três peças couberam. */
export function arranjarBanho(e: Espaco, comChuveiro: boolean): number {
  const r = e.principal();
  const w = r.x1 - r.x0;
  const h = r.y1 - r.y0;
  const antes = e.marca();
  let melhor: { pontos: number; pecas: Movel[]; n: number } | null = null;
  const porta = e.zonas[0];
  // No lavabo as louças são as compactas.
  const largVaso = comChuveiro ? 0.66 : 0.58;
  const profBancada = comChuveiro ? 0.48 : 0.4;
  const diante = comChuveiro ? 0.5 : 0.4;
  const boxes: { caixa: Ret; vidro: Movel[] }[] = [];
  if (comChuveiro) {
    for (const f of e.faces) {
      const lateral = f.n === 'N' || f.n === 'S';
      const [lado, fundo] = lateral ? [w, h] : [h, w];
      if (fundo < 1.9 || lado > 2.0) continue;
      const vao = (f.n === 'N' || f.n === 'S' ? r.x1 - r.x0 : r.y1 - r.y0) - 0.14;
      const s = lateral ? (r.x0 + r.x1) / 2 : (r.y0 + r.y1) / 2;
      for (const P of [1.1, 0.95, 0.8]) {
        const caixa = naFace(f, s, vao - 0.06, P, 0.005);
        if (e.cabe(caixa)) boxes.push({ caixa, vidro: [movel(e.chave, 'fam_box_reto', naFace(f, s, vao, 0.04, P + 0.005), f.n, { solto: true })] });
      }
    }
    if (boxes.length === 0 || Math.min(w, h) > 1.95) {
      for (const x of [r.x0, r.x1]) {
        for (const y of [r.y0, r.y1]) {
          const caixa = { x0: x === r.x0 ? x + 0.1 : x - 1.0, x1: x === r.x0 ? x + 1.0 : x - 0.1, y0: y === r.y0 ? y + 0.1 : y - 1.0, y1: y === r.y0 ? y + 1.0 : y - 0.1 };
          if (e.cabe(caixa)) boxes.push({ caixa, vidro: [movel(e.chave, 'fam_box_canto', caixa, x === r.x0 ? (y === r.y0 ? 'N' : 'L') : y === r.y0 ? 'O' : 'S', { solto: true })] });
        }
      }
    }
  } else boxes.push({ caixa: { x0: -99, y0: -99, x1: -98, y1: -98 }, vidro: [] });
  const longe = (c: Ret): number => (porta ? Math.hypot((c.x0 + c.x1 - porta.x0 - porta.x1) / 2, (c.y0 + c.y1 - porta.y0 - porta.y1) / 2) : 0);
  for (const b of boxes) {
    for (const L of comChuveiro ? [1.2, 1.0, 0.8, 0.6] : [0.9, 0.7, 0.55, 0.45]) {
      if (melhor && melhor.pontos > L * 3 + 9) continue;
      for (const f of e.faces) {
        for (const [a0, b0] of e.livres(f, profBancada + 0.02, L)) {
          for (const s of new Set([a0 + L / 2 + 0.01, b0 - L / 2 - 0.01])) {
            const caixa = naFace(f, s, L, profBancada, 0.01);
            if (cruza(caixa, b.caixa, -0.02) || !e.cabe(caixa)) continue;
            const bancada = movel(e.chave, 'fam_bancada_banheiro', caixa, f.n, { valores: { nFr: L >= 0.8 ? 2 : 1 } });
            for (const g of e.faces) {
              for (const [a1, b1] of e.livres(g, 0.7, largVaso)) {
                const passos = Math.max(1, Math.round((b1 - a1 - largVaso) / 0.1));
                const aoLado = f === g ? [-1, 1].map((d) => s + d * (L / 2 + largVaso / 2 + 0.01)).filter((q) => q >= a1 + largVaso / 2 && q <= b1 - largVaso / 2) : [];
                for (const q of [...aoLado, ...Array.from({ length: passos + 1 }, (_, k) => a1 + largVaso / 2 + ((b1 - a1 - largVaso) * k) / passos)]) {
                  const espaco = naFace(g, q, largVaso, 0.69, 0.005);
                  if (cruza(espaco, b.caixa, -0.01) || cruza(espaco, caixa, 0) || !e.cabe(espaco)) continue;
                  const vaso = movel(e.chave, 'fam_vaso_sanitario', naFace(g, q, 0.37, 0.68, 0.01), g.n);
                  // Uso diante de cada peça, sem box nem outra louça na frente.
                  const uso = [naFace(g, q, 0.46, diante, 0.7), naFace(f, s, Math.min(L, 0.6), diante, profBancada + 0.02)];
                  if (uso.some((u) => cruza(u, b.caixa, 0.03) || !e.cabe(u, { zonas: false }))) continue;
                  if (cruza(uso[0]!, caixa, 0.03) || cruza(uso[1]!, naFace(g, q, 0.37, 0.68, 0.01), 0.03)) continue;
                  const pontos = L * 3 + (f === g ? 1.4 : 0) + longe(b.caixa.x0 > -90 ? b.caixa : espaco) * 0.8 + (longe(espaco) > longe(caixa) ? 0.5 : 0) + (comChuveiro ? 3 + (b.caixa.x1 - b.caixa.x0) * (b.caixa.y1 - b.caixa.y0) * 0.4 : 0);
                  if (melhor && pontos <= melhor.pontos) continue;
                  const pecas = [bancada, vaso, ...b.vidro, movel(e.chave, 'fam_espelho_moldura', naFace(f, s, Math.max(0.5, L - 0.1), 0.04, 0.005), f.n, { z: 1.05, solto: true, cega: true, valores: { A: 900 } })];
                  e.por(...pecas);
                  if (e.passa()) melhor = { pontos, pecas, n: comChuveiro ? 3 : 2 };
                  e.desfazer(antes);
                }
              }
            }
          }
        }
      }
    }
  }
  if (!melhor) return 0;
  e.por(...melhor.pecas);
  return melhor.n;
}

/** Área de serviço: máquina, tanque e armário na mesma parede quando cabem. */
export function arranjarServico(e: Espaco): boolean {
  for (const [comArmario, L] of [
    [true, 0.8],
    [false, 0.8],
    [false, 0.6],
  ] as const) {
    const total = 0.62 + L + (comArmario ? 0.6 : 0);
    for (const f of [...e.faces].sort((a, b) => Number(b.externa) - Number(a.externa))) {
      for (const [a] of e.livres(f, 0.62, total + 0.02)) {
        const s = a + 0.01;
        const pecas = [movel(e.chave, 'fam_maquina_lavar', naFace(f, s + 0.31, 0.6, 0.58, 0.01), f.n), movel(e.chave, 'fam_base_pia', naFace(f, s + 0.62 + L / 2, L, 0.56, 0.01), f.n, { valores: { A: 860 } })];
        if (comArmario) pecas.push(movel(e.chave, 'fam_armario_lavanderia', naFace(f, s + 0.62 + L + 0.3, 0.58, 0.4, 0.01), f.n, { cega: true }));
        const antes = e.marca();
        if (!e.tentar(...pecas)) continue;
        if (!comArmario || e.temOndeAbrir(0.6)) return true;
        e.desfazer(antes);
      }
    }
  }
  // Uma peça em cada parede.
  const ok = (['fam_maquina_lavar', 'fam_base_pia'] as const).map((familia) => {
    for (const f of e.faces) {
      for (const [a, b] of e.livres(f, 0.62, 0.62)) {
        for (const s of [a + 0.31, b - 0.31]) if (e.tentar(movel(e.chave, familia, naFace(f, s, 0.6, 0.57, 0.01), f.n, familia === 'fam_base_pia' ? { valores: { A: 860 } } : {}))) return true;
      }
    }
    // Serviço apertado: tanque estreito.
    for (const f of familia === 'fam_base_pia' ? e.faces : []) {
      for (const [a, b] of e.livres(f, 0.47, 0.47)) {
        for (const s of [a + 0.235, b - 0.235]) if (e.tentar(movel(e.chave, familia, naFace(f, s, 0.45, 0.45, 0.01), f.n, { valores: { A: 860 } }))) return true;
      }
    }
    return false;
  });
  return ok.every(Boolean);
}
