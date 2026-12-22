import { add3, cross3, len3, mix3, norm3, scale3, sub3, type Vec3 } from './geradorBase.ts';
import { ConstrutorNovas, dirDe, type Lod } from './geradorNovasBase.ts';

/**
 * Árvores-modelo: o esqueleto nasce por colonização de espaço (os galhos crescem para os pontos livres da copa), a
 * grossura vem da soma dos galhos que cada trecho sustenta e as folhas são raminhos densos presos aos galhos finos.
 * O esqueleto é o mesmo nos três níveis de detalhe.
 */
export interface No {
  p: Vec3;
  pai: number;
  filhos: number[];
  r: number;
}

export interface Lobo {
  c: Vec3;
  r: Vec3;
}

const OURO = 2.399963229728653;
const REPETE_CASCA_M = 0.95;

export class ConstrutorModelo {
  readonly b: ConstrutorNovas;

  constructor(b: ConstrutorNovas) {
    this.b = b;
  }

  /** Tubo com casca em metros reais (sem esticar) e pé alargado em contrafortes. */
  tubo(pts: readonly Vec3[], rads: readonly number[], lados: number, pe = 0, fase = 0): void {
    const b = this.b;
    if (pts.length < 2) return;
    const reps = Math.max(1, Math.round((Math.PI * 2 * rads[0]!) / REPETE_CASCA_M));
    let tan = norm3(sub3(pts[1]!, pts[0]!));
    let u = norm3(cross3(tan, Math.abs(tan[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
    let arco = fase;
    let antes: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i]!;
      if (i > 0) arco += len3(sub3(p, pts[i - 1]!));
      tan = norm3(sub3(pts[Math.min(pts.length - 1, i + 1)]!, pts[Math.max(0, i - 1)]!));
      u = norm3(sub3(u, scale3(tan, u[0] * tan[0] + u[1] * tan[1] + u[2] * tan[2])));
      const v = norm3(cross3(tan, u));
      const alarga = pe > 0 ? pe * Math.pow(Math.max(0, 1 - p[2] / 1.5), 2.2) : 0;
      const anel: number[] = [];
      for (let s = 0; s <= lados; s++) {
        const a = (s / lados) * Math.PI * 2;
        const onda = rads[i]! > 0.16 ? 1 + 0.05 * Math.sin(a * 3 + arco * 0.9) + 0.03 * Math.sin(a * 5 - arco * 1.7) : 1;
        const r = rads[i]! * onda * (1 + alarga * (0.55 + 0.45 * Math.cos(a * 5 + 0.6)));
        const n = norm3(add3(scale3(u, Math.cos(a)), scale3(v, Math.sin(a))));
        anel.push(b.vertice(add3(p, scale3(n, r)), n, (s / lados) * reps, arco / REPETE_CASCA_M, rads[i]! < 0.085 ? 0.5 : 0, 0));
      }
      for (let s = 0; i > 0 && s < lados; s++) {
        b.triangulo('casca', antes[s]!, antes[s + 1]!, anel[s + 1]!);
        b.triangulo('casca', antes[s]!, anel[s + 1]!, anel[s]!);
      }
      antes = anel;
    }
  }
}

export function colonizar(nos: No[], pontos: Vec3[], passo: number, alcance: number, corte: number, peso: number, rng: () => number): void {
  const perto = pontos.map(() => -1);
  const dist = pontos.map(() => Infinity);
  const vivo = pontos.map(() => true);
  const olhar = (de: number): void => {
    for (let i = 0; i < pontos.length; i++) {
      if (!vivo[i]) continue;
      const q = pontos[i]!;
      for (let k = de; k < nos.length; k++) {
        const n = nos[k]!.p;
        const d = Math.hypot(q[0] - n[0], q[1] - n[1], q[2] - n[2]);
        if (d < dist[i]!) {
          dist[i] = d;
          perto[i] = k;
        }
      }
      if (dist[i]! < corte) vivo[i] = false;
    }
  };
  olhar(0);
  for (let it = 0; it < 110 && nos.length < 5200; it++) {
    const puxa = new Map<number, Vec3>();
    for (let i = 0; i < pontos.length; i++) {
      if (!vivo[i] || dist[i]! > alcance) continue;
      const k = perto[i]!;
      const d = norm3(sub3(pontos[i]!, nos[k]!.p));
      puxa.set(k, add3(puxa.get(k) ?? [0, 0, 0], d));
    }
    if (puxa.size === 0) break;
    const de = nos.length;
    for (const [k, soma] of puxa) {
      const no = nos[k]!;
      if (no.filhos.length >= 3) continue;
      const antes = no.pai >= 0 ? norm3(sub3(no.p, nos[no.pai]!.p)) : ([0, 0, 1] as Vec3);
      const acaso: Vec3 = [(rng() - 0.5) * 0.55, (rng() - 0.5) * 0.55, (rng() - 0.5) * 0.45 - peso];
      const dir = norm3(add3(add3(norm3(soma), scale3(antes, 0.45)), acaso));
      no.filhos.push(nos.length);
      nos.push({ p: add3(no.p, scale3(dir, passo)), pai: k, filhos: [], r: 0 });
    }
    if (nos.length === de) break;
    olhar(de);
  }
}

/** Grossura pela soma dos galhos sustentados, ajustada para o tronco ter o raio pedido. */
export function engrossar(nos: No[], ponta: number, raioTronco: number, expoente: number): void {
  for (let i = nos.length - 1; i >= 0; i--) {
    const n = nos[i]!;
    n.r = n.filhos.length === 0 ? 1 : Math.pow(n.filhos.reduce((s, f) => s + Math.pow(nos[f]!.r, expoente), 0), 1 / expoente) * 1.002;
  }
  const g = Math.log(raioTronco / ponta) / Math.log(nos[0]!.r);
  for (const n of nos) n.r = ponta * Math.pow(n.r, g);
}

export function suavizar(nos: No[], fixos: number, vezes: number): void {
  for (let v = 0; v < vezes; v++) {
    const novo = nos.map((n, i): Vec3 => {
      if (i < fixos || n.filhos.length === 0) return n.p;
      const f = nos[n.filhos.reduce((a, c) => (nos[c]!.r > nos[a]!.r ? c : a), n.filhos[0]!)]!.p;
      return mix3(n.p, mix3(nos[n.pai]!.p, f, 0.5), 0.5);
    });
    nos.forEach((n, i) => (n.p = novo[i]!));
  }
}

export function desenharGalhos(m: ConstrutorModelo, nos: No[], pe: number, fino = 1): void {
  const lod = m.b.lod;
  // as pontas mais finas ficam escondidas dentro das cartelas: não gastam triângulos
  const minimo = (lod === 0 ? 0.015 : lod === 1 ? 0.025 : 0.015) * fino;
  const inicios: [number, number][] = [[-1, 0]];
  while (inicios.length > 0) {
    const [pai, ini] = inicios.pop()!;
    const pts: Vec3[] = [];
    const rads: number[] = [];
    if (pai >= 0) {
      // nasce dentro do galho maior, já com a grossura dele próprio: não deixa boca aberta
      pts.push(nos[pai]!.p);
      rads.push(Math.min(nos[pai]!.r * 0.9, nos[ini]!.r * 1.35));
    }
    let k = ini;
    let conta = 0;
    for (;;) {
      const n = nos[k]!;
      const fim = n.filhos.length === 0;
      const salto = lod === 0 ? (n.r > 0.05 ? 1 : 3) : lod === 1 ? (n.r > 0.05 ? 2 : 4) : 12;
      if (conta % salto === 0 || fim || n.filhos.length > 1) {
        pts.push(n.p);
        rads.push(n.r);
      }
      conta++;
      if (fim) break;
      const maior = n.filhos.reduce((a, c) => (nos[c]!.r > nos[a]!.r ? c : a), n.filhos[0]!);
      for (const f of n.filhos) if (f !== maior && nos[f]!.r >= minimo) inicios.push([k, f]);
      k = maior;
    }
    const r0 = rads[0]!;
    const cheio = r0 > 0.3 ? 14 : r0 > 0.12 ? 8 : r0 > 0.05 ? 5 : 3;
    m.tubo(pts, rads, lod === 0 ? cheio : Math.max(3, Math.round(cheio * (lod === 1 ? 0.65 : 0.4))), pai < 0 ? pe : 0, ini * 0.37);
  }
}

const QUADROS: readonly (readonly [number, number, number, number])[] = [
  [0.004, 0.004, 0.496, 0.496],
  [0.504, 0.004, 0.996, 0.496],
  [0.004, 0.504, 0.496, 0.996],
  [0.504, 0.504, 0.996, 0.996],
];

interface Esqueleto {
  nos: No[];
  lobos: Lobo[];
}

/** O esqueleto é o mesmo nos três níveis de detalhe e a colonização é a parte cara: o último fica guardado. */
let ultimoCarvalho: { chave: string; e: Esqueleto } | undefined;

function esqueletoCarvalho(H: number, D: number, raio: number, rngDe: (chave: number) => () => number): Esqueleto {
  const chave = `${H}|${D}|${raio}|${rngDe(1)()}`;
  if (ultimoCarvalho?.chave === chave) return ultimoCarvalho.e;
  const R = D * 0.5;
  const rng = rngDe(1);
  // massas da copa: anel baixo e largo, anel do meio e coroa, todas de tamanho e altura diferentes
  const lobos: Lobo[] = [];
  const massa = (az: number, rad: number, z: number, r: number, achata: number): void => {
    lobos.push({ c: [Math.cos(az) * rad, Math.sin(az) * rad, z], r: [r, r, r * achata] });
  };
  const giro = rng() * 6.28;
  // massas de tamanhos bem diferentes sob uma cúpula baixa; o raio varia com a direção (contorno irregular, com vãos)
  const n0 = 40;
  for (let i = 0; i < n0; i++) {
    const q = Math.sqrt((i + 0.6) / n0);
    const az = giro + i * OURO + (rng() - 0.5) * 0.45;
    const perfil = 1 + 0.16 * Math.sin(az * 2 + giro) + 0.11 * Math.sin(az * 3 + 1.7);
    const rad = R * 0.9 * q * perfil * (0.85 + 0.28 * rng());
    const cupula = Math.sqrt(Math.max(0, 1 - (0.92 * q) ** 2));
    const topo = 0.3 + 0.56 * cupula + 0.07 * (rng() - 0.5);
    const meio = 0.27 + (topo - 0.27) * (0.15 + 0.4 * rng());
    const z = H * (i % 5 < 2 && q > 0.3 ? meio : topo);
    massa(az, rad, z, R * (0.13 + 0.15 * rng() * rng() + 0.03 * (1 - q)), 0.6);
  }

  const pontos: Vec3[] = [];
  for (const l of lobos) {
    const n = Math.round(150 * (l.r[0] / (R * 0.21)) ** 2);
    for (let i = 0; i < n; i++) {
      const d = dirDe(rng() * 6.283, Math.asin(2 * rng() - 1));
      const q = Math.pow(rng(), 0.42);
      if (d[2] < -0.35 && q > 0.7) continue; // por baixo a copa é mais aberta
      const z = l.c[2] + d[2] * l.r[2] * q;
      if (z > H * 0.23) pontos.push([l.c[0] + d[0] * l.r[0] * q, l.c[1] + d[1] * l.r[1] * q, z]);
    }
  }

  const passo = D * 0.021;
  const nos: No[] = [];
  const alturaFuste = H * 0.13;
  const nf = Math.max(3, Math.round(alturaFuste / passo));
  for (let i = 0; i <= nf; i++) {
    const t = i / nf;
    nos.push({ p: [Math.sin(t * 2.4) * raio * 0.2, Math.sin(t * 1.7 + 1) * raio * 0.25 - raio * 0.21, alturaFuste * t - (i === 0 ? 0.12 : 0)], pai: i - 1, filhos: i < nf ? [i + 1] : [], r: 0 });
  }
  // sete pernadas pesadas, longas e tortas abrem cedo do fuste, com cotovelos; a colonização continua a partir delas
  const rp = rngDe(5);
  const pernadas: { nos: number[]; r: number }[] = [];
  for (let i = 0; i < 7; i++) {
    let pai = nf - (i % 3);
    const az = giro + i * OURO + (rp() - 0.5) * 0.4;
    const deitada = i < 5;
    const n = (deitada ? 14 : 8) + Math.floor(rp() * 4);
    const ramo: number[] = [];
    let desvio = 0;
    let queda = 0;
    for (let k = 0; k < n; k++) {
      // cotovelo a cada três passos: a direção muda de vez, não em curva regular
      if (k % 3 === 0) {
        desvio = (rp() - 0.5) * 1.5;
        queda = (rp() - 0.5) * (k < 3 ? 0.2 : 0.6);
      }
      const elev = Math.max(-0.08, (deitada ? (k < 4 ? 0.55 : 0.18) : 1.0) + queda);
      nos[pai]!.filhos.push(nos.length);
      nos.push({ p: add3(nos[pai]!.p, scale3(dirDe(az + desvio, elev), passo)), pai, filhos: [], r: 0 });
      pai = nos.length - 1;
      ramo.push(pai);
    }
    pernadas.push({ nos: ramo, r: raio * (deitada ? 0.5 - 0.04 * (i % 3) : 0.36) });
  }
  colonizar(nos, pontos, passo, D * 0.16, passo * 1.35, 0.03, rngDe(2));
  engrossar(nos, 0.008, raio, 2.45);
  for (const p of pernadas) p.nos.forEach((k, j) => (nos[k]!.r = Math.max(nos[k]!.r, p.r * Math.pow(1 - j / p.nos.length, 0.85) + 0.03)));
  suavizar(nos, nf, 1);
  const e: Esqueleto = { nos, lobos };
  ultimoCarvalho = { chave, e };
  return e;
}

/** Carvalho adulto: tronco curto e grosso, pernadas pesadas e tortas e copa larga, baixa e irregular. */
export function construirCarvalhoModelo(b: ConstrutorNovas, H: number, D: number, raio: number, rngDe: (chave: number) => () => number): void {
  const { nos, lobos } = esqueletoCarvalho(H, D, raio, rngDe);

  const m = new ConstrutorModelo(b);
  desenharGalhos(m, nos, 0.75);
  const rr = rngDe(3);
  for (let i = 0; i < 7; i++) {
    const az = (i / 7) * 6.283 + (rr() - 0.5) * 0.5;
    const comp = raio * (2.3 + 2.2 * rr());
    const pts: Vec3[] = [];
    const rads: number[] = [];
    for (let k = 0; k <= 5; k++) {
      const t = k / 5;
      const a = az + Math.sin(t * 3 + i) * 0.22 * t;
      pts.push([Math.cos(a) * (raio * 0.55 + comp * t), Math.sin(a) * (raio * 0.55 + comp * t), raio * 0.42 * Math.pow(1 - t, 2.2) - 0.12 * t]);
      rads.push(raio * (0.36 * (1 - t) + 0.07));
    }
    m.tubo(pts, rads, b.lod === 0 ? 8 : b.lod === 1 ? 5 : 3);
  }

  folhagem(b, nos, lobos, D * 0.043, 6.1, H * 0.19, rngDe);
}

/** Raminhos presos aos galhos finos; a normal segue a massa e o quadrante segue a profundidade (oclusão própria). */
function folhagem(b: ConstrutorNovas, nos: No[], lobos: Lobo[], tam: number, porNo: number, base: number, rngDe: (chave: number) => () => number): void {
  const rng = rngDe(4);
  const lod: Lod = b.lod;
  const fracao = lod === 0 ? 1 : lod === 1 ? 0.42 : 0.15;
  const escala = lod === 0 ? 1 : lod === 1 ? 1.45 : 2.25;
  nos.forEach((no, i) => {
    if (no.r > 0.03 || no.pai < 0 || no.p[2] < base) return;
    const eixo = norm3(sub3(no.p, nos[no.pai]!.p));
    let melhor = lobos[0]!;
    let q = Infinity;
    for (const l of lobos) {
      const d = Math.hypot((no.p[0] - l.c[0]) / l.r[0], (no.p[1] - l.c[1]) / l.r[1], (no.p[2] - l.c[2]) / l.r[2]);
      if (d < q) {
        q = d;
        melhor = l;
      }
    }
    if (q > 1.3) return; // galho de passagem, fora das massas: fica nu
    const baixo = (melhor.c[2] - no.p[2]) / melhor.r[2];
    const luz = q - 0.45 * Math.max(0, baixo) + 0.1;
    for (let k = 0; k < Math.floor(porNo) + (i % 5 < (porNo % 1) * 5 ? 1 : 0); k++) {
      // todos os sorteios acontecem em todos os níveis: o raminho que fica é o mesmo
      const [s1, s2, s3, s4, s5, s6] = [rng(), rng(), rng(), rng(), rng(), rng()];
      if (s6 > fracao) continue;
      const az = i * OURO + k * 2.1 + s1;
      const lado = dirDe(az, (s2 - 0.38) * 2.2);
      const dir = norm3(add3(scale3(eixo, 0.55), lado));
      const comp = tam * (0.8 + 0.45 * s3);
      const rola = (s4 - 0.5) * 2.4;
      const l0 = norm3(cross3(dir, [0.01, 0, 1]));
      const l1 = norm3(add3(scale3(l0, Math.cos(rola)), scale3(cross3(dir, l0), Math.sin(rola))));
      const sombra = luz + (s5 - 0.5) * 0.35;
      b.cartao(
        {
          slot: 'folha',
          c: add3(no.p, scale3(dir, comp * 0.42)),
          dir,
          lado: l1,
          comp,
          larg: comp * 1.05,
          uv: QUADROS[sombra > 0.78 ? (s5 > 0.5 ? 0 : 1) : sombra > 0.5 ? 2 : 3]!,
          centro: [melhor.c[0], melhor.c[1], melhor.c[2] - melhor.r[2] * 0.5],
          volume: 0.42,
          diagonal: true,
        },
        escala,
      );
    }
  });
}

/** Araucária adulta: fuste reto e limpo, verticilos que sobem nas pontas e tufos compactos só na extremidade dos ramos. */
export function construirAraucariaModelo(b: ConstrutorNovas, H: number, D: number, raio: number, rngDe: (chave: number) => () => number): void {
  const m = new ConstrutorModelo(b);
  const R = D * 0.5;
  const rng = rngDe(1);
  const lod = b.lod;
  const eixo = (z: number): Vec3 => [Math.sin(z * 0.21) * 0.1, Math.cos(z * 0.17) * 0.1 - 0.1, z];
  const nT = lod === 0 ? 26 : lod === 1 ? 14 : 7;
  const zs = Array.from({ length: nT + 1 }, (_, i) => -0.12 + (H * 0.94 + 0.12) * Math.pow(i / nT, 1.25));
  m.tubo(zs.map(eixo), zs.map((z) => raio * (1 - 0.7 * Math.pow(Math.max(0, z) / H, 1.5))), lod === 0 ? 18 : lod === 1 ? 11 : 6, 0.35);

  const tufo = (c: Vec3, eixoRamo: Vec3, r: number, luz: number, semente: number): void => {
    const q = rngDe(1000 + semente);
    const total = 36;
    const fracao = lod === 0 ? 1 : lod === 1 ? 0.4 : 0.16;
    for (let k = 0; k < total; k++) {
      const [a, e, s, g, u] = [q(), q(), q(), q(), q()];
      if (((k * 11) % total) / total >= fracao) continue;
      const fora = dirDe(k * OURO + a, Math.asin(1 - (2 * (k + 0.5)) / total));
      const dir = norm3(add3(add3(fora, scale3(eixoRamo, 0.35)), [0, 0, 0.15 + e * 0.2]));
      const comp = r * (0.92 + 0.22 * s);
      const l0 = norm3(cross3(dir, [0.01, 0, 1]));
      const rola = g * 3.1;
      const claro = luz + fora[2] * 0.35 + (u - 0.5) * 0.25;
      b.cartao(
        {
          slot: 'folha',
          c: add3(c, scale3(dir, comp * 0.46)),
          dir,
          lado: norm3(add3(scale3(l0, Math.cos(rola)), scale3(cross3(dir, l0), Math.sin(rola)))),
          comp,
          larg: comp * 0.95,
          uv: QUADROS[claro > 0.72 ? (u > 0.5 ? 0 : 1) : claro > 0.4 ? 2 : 3]!,
          centro: [c[0], c[1], c[2] - r * 0.5],
          volume: 0.78,
          diagonal: true,
        },
        lod === 0 ? 1 : lod === 1 ? 1.35 : 1.9,
      );
    }
  };

  const niveis = 6;
  let semente = 0;
  for (let w = 0; w < niveis; w++) {
    const t = w / (niveis - 1);
    // copa em taça achatada: os ramos de baixo são longos e sobem na ponta até quase a altura do topo
    const z0 = H * (0.71 + 0.2 * t);
    const ramos = 5 + (w % 2);
    const giro = rng() * 6.283;
    for (let i = 0; i < ramos; i++) {
      const az = giro + (i / ramos) * 6.283 + (rng() - 0.5) * 0.35;
      const comp = R * (0.92 - 0.36 * t * t) * (0.86 + 0.2 * rng());
      const sobe = H * (0.1 - 0.07 * t) * (0.7 + 0.55 * rng());
      const reto = comp * (0.02 + 0.1 * t);
      const o = eixo(z0 + (rng() - 0.5) * 0.3);
      const no = (s: number): Vec3 => {
        const a = az + Math.sin(s * 2.6 + i) * 0.08;
        return [o[0] + Math.cos(a) * comp * s, o[1] + Math.sin(a) * comp * s, o[2] + reto * s + sobe * Math.pow(s, 3.2)];
      };
      const rb = raio * (0.26 - 0.08 * t);
      const nP = lod === 0 ? 9 : lod === 1 ? 5 : 3;
      m.tubo(Array.from({ length: nP + 1 }, (_, k) => no(k / nP)), Array.from({ length: nP + 1 }, (_, k) => rb * (1 - 0.55 * (k / nP))), lod === 0 ? 8 : lod === 1 ? 5 : 3, 0, i);
      const n = 3;
      for (let k = 0; k < n; k++) {
        const s = 0.7 + 0.3 * (k / (n - 1));
        const p = no(s);
        const lado = k === n - 1 ? 0 : k % 2 === 0 ? 1 : -1;
        const c0 = R * (0.17 + 0.07 * rng());
        const d = norm3([Math.cos(az + lado * 1.0), Math.sin(az + lado * 1.0), 0.45 + 0.35 * rng()]);
        const fim = add3(p, scale3(d, lado === 0 ? c0 * 0.35 : c0));
        if (lod < 2) m.tubo([p, add3(mix3(p, fim, 0.55), [0, 0, -c0 * 0.07]), fim], [rb * 0.45, rb * 0.38, rb * 0.28], lod === 0 ? 5 : 3);
        tufo(fim, d, R * (0.122 + 0.032 * rng()), 0.5 + 0.15 * t, semente++);
      }
    }
  }
  for (let k = 0; k < 6; k++) tufo(add3(eixo(H * 0.93), scale3(dirDe(k * 1.05, 0.2), R * 0.2)), [0, 0, 1], R * 0.15, 0.65, semente++);
}
