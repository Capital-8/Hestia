import { difference, intersection, offsetMulti, type MultiPolygon, type Ring } from '@hestia/geom';
import { LIMITES_CORPO, type FormaCorpo } from '@hestia/model';
import { circuloDoLaco, dentroDoLaco, resolverLaco, type Pt } from './corposLaco.ts';
import type { FormaCorpoResolvida, PerfilResolvido } from './corposTipos.ts';

/*
 * Grelha recortada por contorno: o padrão (rasgos, aletas, furos) é gerado em todo o retângulo do contorno, no quadro girado
 * por `angulo`, e recortado pela área interna à margem. Rasgos e furos viram uma EXTRUSÃO com furos (malha fechada única);
 * aletas viram moldura mais lâminas inclinadas. Fórmulas em mm, saída em m.
 */

type Forma = Extract<FormaCorpo, { tipo: 'grelha' }>;
type Avaliar = (expr: string) => number;
export type ResultadoGrelha = { ok: true; forma: FormaCorpoResolvida } | { ok: false; erro: string };

const falha = (erro: string): ResultadoGrelha => ({ ok: false, erro: `grelha: ${erro}` });
const paraAnel = (pts: Pt[]): Ring => pts.map(([x, y]) => ({ x, y }));
const dePontos = (r: Ring): Pt[] => r.map((p) => [p.x, p.y]);
const plano = (pts: Pt[]): number[] => pts.flatMap(([u, v]) => [u, v]);

function sentido(pts: Pt[], antiHorario: boolean): Pt[] {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s > 0 === antiHorario ? pts : [...pts].reverse();
}

/** Tira pontos quase repetidos ou quase alinhados (flecha até 10 µm) que o recorte deixa nas emendas. */
function limpar(pts: Pt[]): Pt[] {
  const saida = pts.filter((p, i) => {
    const q = pts[(i + pts.length - 1) % pts.length]!;
    return Math.hypot(p[0] - q[0], p[1] - q[1]) > 2e-5;
  });
  for (let i = 0; i < saida.length && saida.length > 3; i++) {
    const a = saida[(i + saida.length - 1) % saida.length]!, p = saida[i]!, b = saida[(i + 1) % saida.length]!;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l > 0 && Math.abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / l < 1e-5) saida.splice(i--, 1);
  }
  return saida;
}

function recortar(forma: Pt[], area: MultiPolygon, minima: number): Pt[][] {
  return intersection([[paraAnel(forma)]], area)
    .map((p) => limpar(dePontos(p[0]!)))
    .filter((p) => p.length >= 3 && areaAbs(p) >= minima);
}

function areaAbs(pts: Pt[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    s += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(s / 2);
}

export function resolverGrelha(forma: Forma, avaliar: Avaliar): ResultadoGrelha {
  const mm = (e: string | undefined, padrao = 0): number => (e === undefined ? padrao : Math.round(avaliar(e) * 1000) / 1e6);
  const num = (e: string | undefined, padrao = 0): number => (e === undefined ? padrao : avaliar(e));
  const contorno = resolverLaco(forma.contorno, avaliar, 'grelha: contorno');
  if (!contorno.ok) return { ok: false, erro: contorno.erro };
  const espessura = mm(forma.espessura);
  const margem = mm(forma.margem);
  const passo = mm(forma.passo);
  const abertura = mm(forma.abertura);
  if (!(espessura > 0)) return falha('a espessura precisa ser maior que zero');
  if (!(margem > 0)) return falha('a margem precisa ser maior que zero');
  if (!(abertura > 0)) return falha('a abertura precisa ser maior que zero');
  if (!(passo > abertura)) return falha('o passo precisa ser maior que a abertura (senão as aberturas se juntam)');
  const interno = offsetMulti([[paraAnel(contorno.pts)]], -margem);
  if (interno.length === 0) return falha('a margem não deixa área útil dentro do contorno');

  const ang = (num(forma.angulo) * Math.PI) / 180;
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const girar = (x: number, y: number): Pt => [x * c - y * s, x * s + y * c];
  // Extensão do contorno no quadro do padrão (x ao longo das aberturas, y na direção da repetição).
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [u, v] of contorno.pts) {
    const x = u * c + v * s;
    const y = -u * s + v * c;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const caixa = (a: number, b: number, d: number, e: number): Pt[] => [girar(a, d), girar(b, d), girar(b, e), girar(a, e)];
  const aberturas: Pt[][] = [];
  const excesso = (): boolean => aberturas.length > LIMITES_CORPO.aberturasGrelha;
  const muitas = `passa de ${LIMITES_CORPO.aberturasGrelha} aberturas; aumente o passo`;

  if (forma.padrao === 'furos' || forma.padrao === 'furosAlongados') {
    const fileira = mm(forma.passoFileira, forma.alternado ? (passo * Math.sqrt(3)) / 2 : passo);
    const comprido = forma.padrao === 'furosAlongados' ? mm(forma.comprimentoFuro, abertura * 3) : abertura;
    const passoX = forma.padrao === 'furosAlongados' ? passo + comprido - abertura : passo;
    if (!(comprido >= abertura)) return falha('o comprimento do furo não pode ser menor que a abertura');
    if (!(fileira > 0) || (!forma.alternado && fileira <= abertura)) return falha('o passo entre fileiras precisa ser maior que a abertura');
    if (forma.alternado && Math.hypot(passoX / 2, fileira) <= abertura) return falha('as fileiras alternadas se encostam; aumente o passo');
    const nx = Math.ceil((x1 - x0) / 2 / passoX) + 1;
    const ny = Math.ceil((y1 - y0) / 2 / fileira) + 1;
    if ((2 * nx + 1) * (2 * ny + 1) > LIMITES_CORPO.aberturasGrelha * 3) return falha(muitas);
    const r = abertura / 2;
    const lados = r < 0.004 ? 12 : r < 0.015 ? 20 : 32;
    const meio = (comprido - abertura) / 2;
    for (let j = -ny; j <= ny; j++) {
      for (let i = -nx; i <= nx; i++) {
        const x = cx + i * passoX + (forma.alternado && j % 2 !== 0 ? passoX / 2 : 0);
        const y = cy + j * fileira;
        const base = circuloDoLaco(0, 0, r, lados).map(([px, py]): Pt => [px, py]);
        // Oblongo: as duas metades do círculo afastadas ao longo do eixo do rasgo.
        const furo = meio > 0
          ? [...circuloDoLaco(0, 0, r, lados * 2)].flatMap(([px, py], k, todos): Pt[] => {
              const q = todos.length / 4;
              const direita: Pt = [px + meio, py];
              const esquerda: Pt = [px - meio, py];
              if (k === q) return [direita, esquerda];
              if (k === 3 * q) return [esquerda, direita];
              return [k < q || k > 3 * q ? direita : esquerda];
            })
          : base;
        const pts = furo.map(([px, py]) => girar(x + px, y + py));
        const dentro = pts.every((p) => interno.some((poli) => dentroDoLaco(p, dePontos(poli[0]!))));
        if (dentro) aberturas.push(pts);
        else if (forma.bordas === 'cortados') aberturas.push(...recortar(pts, interno, areaAbs(pts) * 0.15));
        if (excesso()) return falha(muitas);
      }
    }
  } else {
    const travessas = Math.max(0, Math.round(num(forma.travessas)));
    const larguraT = mm(forma.larguraTravessa, passo - abertura);
    const n = Math.ceil((y1 - y0) / 2 / passo) + 1;
    if (2 * n + 1 > LIMITES_CORPO.aberturasGrelha) return falha(muitas);
    const faixas: Pt[][] = [];
    for (let t = 1; t <= travessas; t++) {
      const x = x0 + ((x1 - x0) * t) / (travessas + 1);
      faixas.push(caixa(x - larguraT / 2, x + larguraT / 2, y0 - 1, y1 + 1));
    }
    const area = faixas.length ? difference(interno, ...faixas.map((f): MultiPolygon => [[paraAnel(f)]])) : interno;
    if (forma.padrao === 'rasgos') {
      // Rasgos centrados: um no meio e os demais a cada passo.
      for (let j = -n; j <= n; j++) {
        const y = cy + j * passo;
        aberturas.push(...recortar(caixa(x0 - 1, x1 + 1, y - abertura / 2, y + abertura / 2), area, abertura * abertura * 0.5));
        if (excesso()) return falha(muitas);
      }
    } else {
      const inclinacao = num(forma.inclinacao, 35);
      if (!(inclinacao >= 0 && inclinacao <= 70)) return falha('a inclinação das aletas precisa estar entre 0 e 70 graus');
      const chapa = passo - abertura;
      const recuo = espessura * Math.tan((inclinacao * Math.PI) / 180);
      // Lâminas contínuas, recortadas depois pelo contorno (um pouco dentro da moldura); travessa vira montante real.
      const limite = offsetMulti(interno, Math.min(0.002, margem / 2));
      const laminas: number[][] = [];
      for (let j = -n; j <= n; j++) {
        const y = cy + j * passo - recuo / 2;
        const alcanca = recortar(caixa(x0 - 1, x1 + 1, y - chapa / 2 + recuo / 2, y + chapa / 2 + recuo / 2), interno, chapa * chapa);
        if (alcanca.length > 0) laminas.push(plano(sentido(caixa(x0 - 0.05, x1 + 0.05, y - chapa / 2, y + chapa / 2), true)));
      }
      if (laminas.length === 0) return falha('nenhuma aleta cabe dentro da margem');
      const montantes = faixas.flatMap((f) => recortar(f, limite, larguraT * larguraT)).map((p) => plano(sentido(p, true)));
      const furos = interno.map((p) => plano(sentido(limpar(dePontos(p[0]!)), false)));
      return {
        ok: true,
        forma: {
          tipo: 'aletas',
          moldura: { externo: plano(contorno.pts), furos },
          laminas,
          limite: limite.map((p) => plano(sentido(limpar(dePontos(p[0]!)), true))),
          montantes,
          espessura,
          deslocamento: girar(0, recuo),
        },
      };
    }
  }
  if (aberturas.length === 0) return falha('nenhuma abertura cabe dentro da margem; reduza a abertura ou a margem');
  const arr = mm(forma.arredondarArestas);
  const perfil: PerfilResolvido = {
    externo: plano(contorno.pts),
    furos: aberturas.map((p) => plano(sentido(p, false))),
    furosArredondados: true,
  };
  return { ok: true, forma: { tipo: 'extrusao', perfil, comprimento: espessura, ...(arr > 0 ? { arredondarArestas: arr } : {}) } };
}
