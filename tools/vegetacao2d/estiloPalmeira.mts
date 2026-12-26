import type { Vec2 } from '@hestia/geom';
import { compor, fechar, type Camada, type Desenho } from './camadas.mts';
import { arco, simplificar } from './contorno.mts';
import { eixoDoTubo, type Planta3d, type V3 } from './malha.mts';
import type { Imagem } from './png.mts';
import type { Vista } from './vista.mts';

interface Fronde {
  espinha: V3[];
  lado: V3[];
}

const soma = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dist = (a: V3, b: V3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Fração da meia largura da textura que de fato aparece (o resto é transparente), ao longo da folha. */
function larguraVisivel(t: Imagem | undefined, corte: number, v: number): number {
  if (!t) return 1;
  let maior = 0;
  const y0 = Math.min(t.h - 1, Math.floor((1 - v) * t.h));
  for (let y = Math.max(0, y0 - 40); y <= Math.min(t.h - 1, y0 + 40); y += 4) {
    for (let x = 0; x < t.w; x += 4) {
      if (t.rgba[(y * t.w + x) * 4 + 3]! >= corte * 255) maior = Math.max(maior, Math.abs(x / t.w - 0.5) * 2);
    }
  }
  return maior;
}

/** As folhas da palmeira: lâminas de três colunas (borda, nervura, borda); a segunda camada da mesma nervura não conta. */
function frondes(p: Planta3d): Fronde[] {
  const out: Fronde[] = [];
  for (const q of p.pecas) {
    if (q.slot !== 'folha') continue;
    const espinha: V3[] = [];
    const lado: V3[] = [];
    const linhas = Math.floor((q.ate - q.de + 1) / 3);
    for (let i = 0; i < linhas; i++) {
      const [e, c, d] = [0, 1, 2].map((j) => p.ponto(q.de + i * 3 + j)) as [V3, V3, V3];
      const v = i / (linhas - 1);
      const f = Math.max(0.12, larguraVisivel(p.texturas.folha, p.sp.alphaCutoff, v));
      espinha.push(c);
      lado.push([((d[0] - e[0]) / 2) * f, ((d[1] - e[1]) / 2) * f, ((d[2] - e[2]) / 2) * f]);
    }
    if (out.some((o) => dist(o.espinha[o.espinha.length - 1]!, espinha[espinha.length - 1]!) < 0.05)) continue;
    out.push({ espinha, lado });
  }
  return out;
}

/** Escolhe as folhas mais espalhadas entre si (pela direção da ponta): o desenho fica cheio sem embolar. */
function espalhadas(todas: Fronde[], n: number): Fronde[] {
  const dir = (f: Fronde): V3 => {
    const a = f.espinha[0]!;
    const b = f.espinha[f.espinha.length - 1]!;
    const meio = f.espinha[Math.floor(f.espinha.length / 2)]!;
    const v = soma(soma(b, a, -1), soma(meio, a, -1));
    const l = Math.hypot(...v) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  };
  const escolhidas: Fronde[] = [todas[todas.length - 1]!];
  while (escolhidas.length < Math.min(n, todas.length)) {
    let melhor = todas[0]!;
    let longe = -1;
    for (const f of todas) {
      if (escolhidas.includes(f)) continue;
      const d = Math.min(...escolhidas.map((e) => dist(dir(e), dir(f))));
      if (d > longe) {
        longe = d;
        melhor = f;
      }
    }
    escolhidas.push(melhor);
  }
  return escolhidas;
}

function em(pts: V3[], t: number): V3 {
  const x = Math.max(0, Math.min(1, t)) * (pts.length - 1);
  const i = Math.min(pts.length - 2, Math.floor(x));
  const a = pts[i]!;
  const b = pts[i + 1]!;
  return soma(a, soma(b, a, -1), x - i);
}

/** Palmeira: estipe com anéis, palmito liso e folhas arqueadas recortadas, com a nervura. */
export function desenharPalmeira(p: Planta3d, v: Vista, reduzido: boolean): Desenho {
  const D = p.g.boundsMax[0] - p.g.boundsMin[0];
  const proj = (q: V3): Vec2 => {
    const r = v.projetar(q);
    return { x: r.x, y: r.y };
  };
  const todas = frondes(p);
  const camadas: Camada[] = [];
  const usar = espalhadas(todas, reduzido ? 6 : v.topo ? 10 : 11);
  for (const f of usar) {
    const n = reduzido ? 1 : 6;
    const bordas: Vec2[][] = [[], []];
    for (const [s, sinal] of [[0, 1], [1, -1]] as const) {
      for (let i = 0; i < n; i++) {
        // entalhe junto à nervura e ponta do folíolo mais adiante
        const t = 0.1 + (0.82 * i) / n;
        const meia = (u: number, k: number): V3 => soma(em(f.espinha, u), em(f.lado, u), sinal * k);
        if (reduzido) bordas[s]!.push(proj(meia(0.2, 0.55)), proj(meia(0.45, 0.85)), proj(meia(0.72, 0.62)));
        else bordas[s]!.push(proj(meia(t, 0.3)), proj(meia(t + 0.6 / n + 0.04, 0.98)), proj(meia(t + 0.8 / n + 0.05, 0.9)));
      }
    }
    const base = proj(f.espinha[0]!);
    const apice = proj(f.espinha[f.espinha.length - 1]!);
    const anel = [base, ...bordas[0]!, apice, ...bordas[1]!.reverse()];
    const passos = reduzido ? 2 : 5;
    const nervura = Array.from({ length: passos + 1 }, (_, i) => proj(em(f.espinha, (i / passos) * 0.86)));
    const d = f.espinha.reduce((s, q) => s + v.projetar(q).d / f.espinha.length, 0);
    camadas.push({ d, mascaras: [anel], linhas: [fechar(anel), nervura] });
  }

  const tubo = (slot: 'casca' | 'capitel') => {
    const q = p.pecas.find((x) => x.slot === slot);
    return q ? eixoDoTubo(p, q) : null;
  };
  const estipe = tubo('casca');
  const palmito = tubo('capitel');
  if (v.topo) {
    const r = p.sp.troncoDiametroM * 0.55;
    const miolo = Array.from({ length: 10 }, (_, i) => ({ x: Math.cos((i / 10) * Math.PI * 2) * r, y: Math.sin((i / 10) * Math.PI * 2) * r }));
    camadas.push({ d: -1e3, mascaras: [miolo], linhas: [fechar(miolo)] });
    return compor(camadas);
  }
  for (const [t, aneis] of [[estipe, reduzido ? 0 : 12], [palmito, 0]] as const) {
    if (!t) continue;
    const borda = (s: number): Vec2[] => t.pts.map((q, i) => {
      const c = proj(q);
      return { x: c.x + s * t.raios[i]!, y: c.y };
    });
    const a = simplificar(borda(-1), D * 0.003);
    const b = simplificar(borda(1), D * 0.003);
    const linhas = [a, b, [a[a.length - 1]!, b[b.length - 1]!]];
    for (let i = 1; i <= aneis; i++) {
      // cicatrizes das folhas: arcos espaçados no estipe
      const q = em(t.pts, i / (aneis + 1));
      const r = t.raios[Math.round((i / (aneis + 1)) * (t.raios.length - 1))]!;
      const c = proj(q);
      linhas.push(arco({ x: c.x - r, y: c.y }, { x: c.x + r, y: c.y }, -r * 0.3, 3));
    }
    // o tronco esconde as folhas de trás e é escondido pelas da frente
    camadas.push({ d: v.projetar(t.pts[t.pts.length - 1]!).d, mascaras: [[...a, ...[...b].reverse()]], linhas });
  }
  return compor(camadas);
}
