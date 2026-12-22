import { add3, cross3, mix3, norm3, scale3, sub3, type Vec3 } from './geradorBase.ts';
import { ConstrutorModelo, colonizar, desenharGalhos, engrossar, suavizar, type Lobo, type No } from './geradorModelo.ts';
import { dirDe, quadrante, type ConstrutorNovas } from './geradorNovasBase.ts';

/**
 * O método das árvores-modelo para árvores de porte pequeno e médio: copa feita de massas de tamanhos diferentes,
 * galhos por colonização de espaço (ou por um ou vários fustes), grossura pela soma dos galhos, muitos raminhos miúdos
 * presos aos galhos finos e escuro no interior da copa. O perfil diz o que muda de uma espécie para outra.
 */
export interface PerfilModelo {
  /** Menor altura das folhas e altura do garfo, em fração da altura. */
  base: number;
  garfo: number;
  /** Troncos saindo do chão. */
  fustes: number;
  /** Tortuosidade dos troncos e das pernadas (1 = muito retorcido). */
  torto: number;
  /** Pernadas principais por fuste. */
  pernadas: number;
  massas: number;
  /** Raio das massas em fração do raio da copa (menor e maior) e achatamento. */
  massa: readonly [number, number];
  achata: number;
  /** Altura da borda e do alto da cúpula, em fração da altura. */
  borda: number;
  cume: number;
  /** Quantos raminhos no nível de perto. */
  raminhos: number;
  /** Multiplica a grossura do tronco do catálogo. */
  grossura?: number;
  /** Comprimento e largura do raminho (m e proporção). */
  tam: number;
  largura: number;
  /** Elevação média do raminho (rad); negativa = folhas pendentes. */
  elevacao: number;
  flor?: {
    cachos: number;
    tam: number;
    largura: number;
    /** `true` = cacho em pé, com duas cartelas cruzadas; `false` = flores deitadas sobre a superfície da copa. */
    emPe: boolean;
    /** Só na parte de cima (fração mínima da altura da massa, -1 a 1). */
    desde: number;
  };
  frutos?: { quantos: number; raio: number; alongado: number };
  /** Frutos miúdos agarrados nos troncos (jabuticaba). */
  noTronco?: { quantos: number; raio: number };
}

const OURO = 2.399963229728653;

interface Esqueleto {
  nos: No[];
  lobos: Lobo[];
}

/** Guarda poucos esqueletos: a colonização é a parte cara e é igual nos três níveis de detalhe. */
const ESQUELETOS = new Map<string, Esqueleto>();

function montar(p: PerfilModelo, H: number, D: number, raio: number, rngDe: (chave: number) => () => number): Esqueleto {
  const chave = `${p.massas}|${p.raminhos}|${H}|${D}|${raio}|${rngDe(1)()}`;
  const guardado = ESQUELETOS.get(chave);
  if (guardado) return guardado;
  const R = D * 0.5;
  const rng = rngDe(1);
  const lobos: Lobo[] = [];
  const giro = rng() * 6.283;
  for (let i = 0; i < p.massas; i++) {
    const q = Math.sqrt((i + 0.6) / p.massas);
    const az = giro + i * OURO + (rng() - 0.5) * 0.45;
    const perfil = 1 + 0.14 * Math.sin(az * 2 + giro) + 0.1 * Math.sin(az * 3 + 1.7);
    const r = R * (p.massa[0] + (p.massa[1] - p.massa[0]) * rng() * rng());
    const rad = Math.max(0, R - r * 0.7) * q * perfil * (0.9 + 0.2 * rng());
    const cupula = Math.sqrt(Math.max(0, 1 - (0.94 * q) ** 2));
    const topo = p.borda + (p.cume - p.borda) * cupula + 0.06 * (rng() - 0.5);
    const meio = p.borda + (topo - p.borda) * (0.1 + 0.4 * rng());
    const baixa = i % 5 < 2 && q > 0.3;
    const z = H * (baixa ? meio : topo);
    const fora = baixa ? rad * 0.82 : rad;
    lobos.push({ c: [Math.cos(az) * fora, Math.sin(az) * fora, z], r: [r, r, r * p.achata] });
  }

  // nenhuma massa fica destacada do resto: a que sobra longe das outras encosta na vizinha
  for (const l of lobos) {
    let perto: Lobo | undefined;
    let folga = Infinity;
    for (const o of lobos) {
      if (o === l) continue;
      const g = Math.hypot(l.c[0] - o.c[0], l.c[1] - o.c[1], l.c[2] - o.c[2]) - (l.r[0] + o.r[0]) * 0.7;
      if (g < folga) {
        folga = g;
        perto = o;
      }
    }
    if (perto && folga > 0) {
      const d = norm3(sub3(perto.c, l.c));
      l.c = [l.c[0] + d[0] * folga, l.c[1] + d[1] * folga, l.c[2] + d[2] * folga];
    }
  }

  const pontos: Vec3[] = [];
  const porMassa = 2100 / lobos.reduce((s, l) => s + l.r[0] ** 2, 0);
  for (const l of lobos) {
    const n = Math.round(porMassa * l.r[0] ** 2);
    for (let i = 0; i < n; i++) {
      const d = dirDe(rng() * 6.283, Math.asin(2 * rng() - 1));
      const q = Math.pow(rng(), 0.4);
      const z = l.c[2] + d[2] * l.r[2] * q;
      if (z > H * p.base) pontos.push([l.c[0] + d[0] * l.r[0] * q, l.c[1] + d[1] * l.r[1] * q, z]);
    }
  }

  const passo = D * 0.036;
  const rp = rngDe(5);
  const nos: No[] = [{ p: [0, 0, -0.1], pai: -1, filhos: [], r: 0 }];
  /** Estende uma cadeia de nós a partir de `de`, mudando de direção a cada trecho (cotovelos). */
  const cadeia = (de: number, az: number, elev: number, n: number, variacao: number): number[] => {
    const ids: number[] = [];
    let pai = de;
    let desvio = 0;
    let queda = 0;
    for (let k = 0; k < n; k++) {
      if (k % 2 === 0) {
        desvio = (rp() - 0.5) * 2.4 * variacao;
        queda = (rp() - 0.5) * 1.3 * variacao;
      }
      nos[pai]!.filhos.push(nos.length);
      nos.push({ p: add3(nos[pai]!.p, scale3(dirDe(az + desvio, Math.min(1.5, elev + queda)), passo)), pai, filhos: [], r: 0 });
      pai = nos.length - 1;
      ids.push(pai);
    }
    return ids;
  };
  /** Cadeia torta de um nó até perto de um ponto. */
  const rumoA = (de: number, alvo: Vec3, variacao: number): number[] => {
    const ids: number[] = [];
    let pai = de;
    let jit: Vec3 = [0, 0, 0];
    for (let k = 0; k < 40; k++) {
      const falta = sub3(alvo, nos[pai]!.p);
      if (Math.hypot(falta[0], falta[1], falta[2]) < passo * 1.2) break;
      // a direção muda aos poucos: torto sem virar zigue-zague
      if (k % 3 === 0) jit = [jit[0] * 0.3 + (rp() - 0.5) * variacao, jit[1] * 0.3 + (rp() - 0.5) * variacao, jit[2] * 0.3 + (rp() - 0.4) * 0.7 * variacao];
      const dir = norm3(add3(add3(norm3(falta), jit), [0, 0, k < 3 ? 0.35 : 0]));
      nos[pai]!.filhos.push(nos.length);
      nos.push({ p: add3(nos[pai]!.p, scale3(dir, passo)), pai, filhos: [], r: 0 });
      pai = nos.length - 1;
      ids.push(pai);
    }
    return ids;
  };
  const porAzimute = [...lobos].sort((a, c) => Math.atan2(a.c[1], a.c[0]) - Math.atan2(c.c[1], c.c[0]));
  const passosFuste = Math.max(3, Math.round((H * p.garfo) / passo));
  const fustes: number[][] = [];
  const pernadas: { nos: number[]; r: number }[] = [];
  const grosso = raio * (p.grossura ?? 1);
  const raioFuste = grosso / Math.pow(p.fustes, 0.45);
  for (let f = 0; f < p.fustes; f++) {
    const az = giro + (f / p.fustes) * 6.283 + (rp() - 0.5) * 0.6;
    const elev = p.fustes > 1 ? 1.2 - rp() * 0.15 : 1.5;
    const fuste = cadeia(0, az, elev, passosFuste, p.torto * 0.22);
    fustes.push(fuste);
    // cada pernada procura uma massa da copa: não sobra galho nu apontando para o vazio
    const meus = p.fustes > 1 ? porAzimute.filter((l) => Math.cos(Math.atan2(l.c[1], l.c[0]) - az) >= Math.cos(Math.PI / p.fustes) - 0.05) : porAzimute;
    const alvos = meus.length > 0 ? meus : porAzimute;
    for (let i = 0; i < p.pernadas; i++) {
      const de = fuste[Math.max(0, fuste.length - 1 - (i % 2))]!;
      const alvo = alvos[Math.floor(((i + 0.3 + 0.4 * rp()) / p.pernadas) * alvos.length)]!;
      const ramo = rumoA(de, alvo.c, p.torto);
      pernadas.push({ nos: ramo, r: raioFuste * (0.62 - 0.06 * (i % 3)) });
    }
  }
  // um ramo que engrossa e afina de verdade chega a cada massa: nenhum tufo fica solto
  const ramais: { nos: number[]; r: number }[] = [];
  const madeira = [...fustes.flat(), ...pernadas.flatMap((g) => g.nos)];
  const raioDe = new Map<number, number>();
  for (const f of fustes) f.forEach((k, j) => raioDe.set(k, raioFuste * (1 - 0.3 * (j / f.length))));
  for (const g of pernadas) g.nos.forEach((k, j) => raioDe.set(k, g.r * (1 - 0.6 * (j / g.nos.length))));
  const distancia = (k: number, q: Vec3): number => Math.hypot(nos[k]!.p[0] - q[0], nos[k]!.p[1] - q[1], nos[k]!.p[2] - q[2]);
  const longe = lobos
    .map((l) => ({ l, d: Math.min(...madeira.map((k) => distancia(k, l.c))) }))
    .sort((a, c) => a.d - c.d);
  for (const { l } of longe) {
    const de = madeira.reduce((a, k) => (distancia(k, l.c) + Math.max(0, nos[k]!.p[2] - l.c[2]) < distancia(a, l.c) + Math.max(0, nos[a]!.p[2] - l.c[2]) ? k : a), madeira[0]!);
    const r0 = Math.max(0.022, (raioDe.get(de) ?? raioFuste * 0.4) * 0.6);
    const ramal = rumoA(de, l.c, p.torto * 0.7);
    ramal.forEach((k, j) => raioDe.set(k, Math.max(0.016, r0 * (1 - 0.7 * (j / ramal.length)))));
    ramais.push({ nos: ramal, r: r0 });
    madeira.push(...ramal);
    // forquilhas finas até a superfície da massa
    const ponta = ramal[ramal.length - 1] ?? de;
    const meio = ramal[Math.floor(ramal.length / 2)] ?? de;
    for (let t = 0; t < 3; t++) {
      const fora = dirDe(rp() * 6.283, -0.1 + 1.2 * rp());
      const alvo: Vec3 = [l.c[0] + fora[0] * l.r[0] * 0.8, l.c[1] + fora[1] * l.r[1] * 0.8, l.c[2] + fora[2] * l.r[2] * 0.8];
      const raminho = rumoA(t === 2 ? meio : ponta, alvo, p.torto * 0.5);
      raminho.forEach((k) => raioDe.set(k, 0.013));
    }
  }
  colonizar(nos, pontos, passo, Math.max(D * 0.22, H * 0.22), passo * 1.25, 0.02, rngDe(2));
  engrossar(nos, 0.006, grosso, 2.4);
  const piso = (k: number, r: number): void => {
    nos[k]!.r = Math.max(nos[k]!.r, r);
  };
  for (const [k, r] of raioDe) piso(k, r);
  // casca viva: nós e reentrâncias no tronco das espécies retorcidas
  if (p.torto > 0.6) for (const f of fustes) f.forEach((k, j) => (nos[k]!.r *= 1 + 0.16 * Math.sin(j * 2.3) + 0.08 * Math.sin(j * 4.1 + 1)));
  piso(0, grosso * 1.1);
  suavizar(nos, 1, p.torto > 0.6 ? 0 : 1);

  const e: Esqueleto = { nos, lobos };
  if (ESQUELETOS.size >= 12) ESQUELETOS.clear();
  ESQUELETOS.set(chave, e);
  return e;
}

export function construirModelo(
  b: ConstrutorNovas,
  p: PerfilModelo,
  H: number,
  D: number,
  raio: number,
  floracao: number,
  rngDe: (chave: number) => () => number,
): void {
  const { nos, lobos } = montar(p, H, D, raio, rngDe);
  const m = new ConstrutorModelo(b);
  desenharGalhos(m, nos, 0.45, 0.66);
  // raízes aparentes curtas
  const rr = rngDe(3);
  for (let i = 0; i < 5; i++) {
    const az = (i / 5) * 6.283 + (rr() - 0.5) * 0.6;
    const comp = raio * (p.grossura ?? 1) * (1.2 + 1.3 * rr());
    const pts: Vec3[] = [];
    const rads: number[] = [];
    for (let k = 0; k <= 3; k++) {
      const t = k / 3;
      pts.push([Math.cos(az) * (raio * 0.4 + comp * t), Math.sin(az) * (raio * 0.4 + comp * t), raio * 0.5 * (1 - t) ** 2 - 0.08 * t]);
      rads.push(raio * (0.36 * (1 - t) + 0.05));
    }
    m.tubo(pts, rads, b.lod === 0 ? 6 : b.lod === 1 ? 4 : 3);
  }

  /** Massa que contém o ponto e a distância normalizada ao centro dela. */
  const massaDe = (q: Vec3): [Lobo, number] => {
    let melhor = lobos[0]!;
    let d = Infinity;
    for (const l of lobos) {
      const k = Math.hypot((q[0] - l.c[0]) / l.r[0], (q[1] - l.c[1]) / l.r[1], (q[2] - l.c[2]) / l.r[2]);
      if (k < d) {
        d = k;
        melhor = l;
      }
    }
    return [melhor, d];
  };

  // raminhos: a mesma quantidade é repartida pelos galhos finos, qualquer que seja o esqueleto
  const finos: number[] = [];
  nos.forEach((no, i) => {
    if (no.pai >= 0 && no.r <= 0.03 && no.p[2] >= H * p.base && massaDe(no.p)[1] <= 1.35) finos.push(i);
  });
  const rng = rngDe(4);
  const lod = b.lod;
  const fracao = lod === 0 ? 1 : lod === 1 ? 0.4 : 0.14;
  const escala = lod === 0 ? 1 : lod === 1 ? 1.4 : 2.0;
  const porNo = p.raminhos / Math.max(1, finos.length);
  let soma = 0;
  for (const i of finos) {
    const no = nos[i]!;
    const eixo = norm3(sub3(no.p, nos[no.pai]!.p));
    const [massa, q] = massaDe(no.p);
    const baixo = Math.max(0, (massa.c[2] - no.p[2]) / massa.r[2]);
    const fundo = (no.p[2] - H * p.base) / (H * (1 - p.base));
    const luz = q - 0.4 * baixo + 0.35 * (fundo - 0.45);
    soma += porNo;
    for (let k = 0; soma >= 1; k++, soma--) {
      const [s1, s2, s3, s4, s5, s6] = [rng(), rng(), rng(), rng(), rng(), rng()];
      if (s6 > fracao) continue;
      const fora = dirDe(i * OURO + k * 2.1 + s1 * 1.5, (s2 - 0.45) * 2.0);
      let dir = norm3(add3(scale3(eixo, 0.4), fora));
      dir = norm3([dir[0], dir[1], dir[2] * 0.5 + p.elevacao]);
      const comp = p.tam * (0.82 + 0.4 * s3);
      const rola = (s4 - 0.5) * 2.2;
      const l0 = norm3(cross3(dir, [0.01, 0, 1]));
      const lado = norm3(add3(scale3(l0, Math.cos(rola)), scale3(cross3(dir, l0), Math.sin(rola))));
      const sombra = luz + (s5 - 0.5) * 0.3;
      b.cartao(
        {
          slot: 'folha',
          c: add3(no.p, scale3(dir, comp * 0.36)),
          dir,
          lado,
          comp,
          larg: comp * p.largura,
          uv: quadrante(sombra > 0.55 ? (s5 > 0.5 ? 0.1 : 0.4) : sombra > 0.12 ? 0.7 : 0.99),
          centro: [massa.c[0], massa.c[1], massa.c[2] - massa.r[2] * 0.5],
          volume: 0.5,
          diagonal: true,
        },
        escala,
      );
    }
  }

  if (p.flor && floracao > 0) {
    const f = p.flor;
    const fr = rngDe(5000);
    // pontas por fora da copa: as flores ficam na superfície, presas a um galho
    const fora = finos
      .map((i) => ({ i, m: massaDe(nos[i]!.p) }))
      .filter(({ i, m: [l, q] }) => q > 0.6 && (nos[i]!.p[2] - l.c[2]) / l.r[2] > f.desde);
    const quantos = Math.round(f.cachos * Math.min(1, floracao));
    const n = lod === 0 ? quantos : Math.round(quantos * (lod === 1 ? 0.45 : 0.18));
    const esc = lod === 0 ? 1 : lod === 1 ? 1.4 : 2.1;
    for (let k = 0; k < quantos; k++) {
      const [s1, s2, s3, s4, s5] = [fr(), fr(), fr(), fr(), fr()];
      if (k >= n || fora.length === 0) continue;
      const alvo = fora[Math.floor(((k * 0.618034 + s1 * 0.04) % 1) * fora.length)]!;
      const no = nos[alvo.i]!;
      const [massa] = alvo.m;
      const sai = norm3(sub3(no.p, [massa.c[0], massa.c[1], massa.c[2] - massa.r[2] * 0.4]));
      const comp = f.tam * (0.8 + 0.45 * s2);
      const centro: Vec3 = [massa.c[0], massa.c[1], massa.c[2] - massa.r[2] * 0.6];
      const solto = f.emPe ? 0.15 : 0.75;
      const onde = add3(add3(no.p, scale3(sai, p.tam * (0.35 + 0.3 * s3))), scale3([s5 - 0.5, s1 - 0.5, s2 - 0.5], p.tam * solto));
      if (f.emPe) {
        const dir = norm3(add3(scale3(sai, 0.45), [(s4 - 0.5) * 0.4, (s5 - 0.5) * 0.4, 0.9]));
        const l0 = norm3(cross3(dir, [Math.cos(s4 * 6.283), Math.sin(s4 * 6.283), 0.1]));
        for (const lado of lod === 2 ? [l0] : [l0, norm3(cross3(dir, l0))]) {
          b.cartao({ slot: 'flor', c: add3(onde, scale3(dir, comp * 0.3)), dir, lado, comp, larg: comp * f.largura, uv: quadrante(s1), centro, volume: 0.75, diagonal: true, paraFora: true }, esc);
        }
      } else {
        const t0 = norm3(cross3(sai, [0.01, 0, 1]));
        const giroF = s4 * 6.283;
        const dir = norm3(add3(add3(scale3(t0, Math.cos(giroF)), scale3(cross3(sai, t0), Math.sin(giroF))), scale3(sai, (s5 - 0.5) * 0.5)));
        b.cartao({ slot: 'flor', c: onde, dir, lado: norm3(cross3(sai, dir)), comp, larg: comp * f.largura, uv: quadrante(s1), centro, volume: 0.8, diagonal: true, paraFora: true }, esc);
      }
    }
  }

  if (p.frutos) {
    const fr = rngDe(9000);
    const n = lod === 2 ? Math.ceil(p.frutos.quantos / 2) : p.frutos.quantos;
    for (let i = 0; i < n && finos.length > 0; i++) {
      const no = nos[finos[Math.floor(fr() * finos.length)]!]!;
      const [massa] = massaDe(no.p);
      const sai = norm3([no.p[0] - massa.c[0], no.p[1] - massa.c[1], 0]);
      const c = add3(no.p, [sai[0] * p.tam * 0.5, sai[1] * p.tam * 0.5, -p.tam * 0.45]);
      b.fruto(c, p.frutos.raio, p.frutos.alongado);
      if (lod < 2) b.galho([no.p, mix3(no.p, c, 0.6), add3(c, [0, 0, p.frutos.raio * p.frutos.alongado])], [0.008, 0.007, 0.006], 3, 1);
    }
  }
  if (p.noTronco && lod < 2) {
    const fr = rngDe(9500);
    const lenho = nos.filter((no) => no.r > 0.025 && no.p[2] > 0.1 && no.p[2] < H * 0.45);
    const n = lod === 0 ? p.noTronco.quantos : Math.round(p.noTronco.quantos * 0.4);
    for (let i = 0; i < n && lenho.length > 0; i++) {
      const no = lenho[Math.floor(fr() * lenho.length)]!;
      const sai = dirDe(fr() * 6.283, (fr() - 0.5) * 0.8);
      const solto: Vec3 = [(fr() - 0.5) * 0.08, (fr() - 0.5) * 0.08, (fr() - 0.5) * 0.12];
      b.addIcoSphereDot('fruto', add3(add3(no.p, scale3(sai, no.r + p.noTronco.raio * 0.5)), solto), p.noTronco.raio * (lod === 0 ? 1 : 1.4));
    }
  }
}
