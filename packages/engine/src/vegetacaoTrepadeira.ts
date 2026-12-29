import type { Vec2 } from '@hestia/geom';
import { isWall, wallBaseElevation, wallHeight, type Id, type Project, type Trepadeira } from '@hestia/model';
import { buildFrame, normalAt, pointAt, tangentAt, type WallFrame } from './frame.ts';
import { cruzaVao, dentroDoVao, recuoLateral, redeDeRamos, ruido, sorteio, topoIrregular, type TrechoRamo, type VaoDaFace } from './trepadeiraRede.ts';
import { aleatorio, mesmasReferencias } from './vegetacao.ts';

/**
 * Trepadeira numa face de parede: rede de ramos e folhas (cartões de folhagem) presas a eles por um cabinho curto.
 * A cobertura pedida é a fração da face útil (sem os vãos) tampada pelo recorte das folhas, vista de frente. As folhas
 * saem de uma fila fixa e entram até a cobertura ser atingida: pedir mais só acrescenta.
 */

/** Forma do cartão de folhagem de uma espécie: medida e recorte de cada variação (16 linhas de 16 bits, de cima para baixo). */
export interface EspecFolhaTrepadeira {
  chave: string;
  /** Altura do cartão (m). */
  lado: number;
  /** Largura em relação à altura. */
  proporcao: number;
  celulas: readonly (readonly number[])[];
}

const DISCO: readonly number[] = Array.from({ length: 16 }, (_, j) => {
  let bits = 0;
  for (let i = 0; i < 16; i++) if (Math.hypot(i - 7.5, j - 7.5) <= 5.4) bits |= 1 << i;
  return bits;
});

export const FOLHA_PADRAO: EspecFolhaTrepadeira = { chave: 'padrao', lado: 0.2, proporcao: 1, celulas: [DISCO] };

/** Comprimento máximo do cabinho: do ramo ao centro do cartão (m). */
export const CABINHO_MAXIMO = 0.13;

type P3 = [number, number, number];

/** Folha de trepadeira numa face de parede. */
export interface FolhaTrepadeira {
  /** Centro do cartão. */
  pos: P3;
  /** Normal da face da parede. */
  normal: Vec2;
  /** Vetores do cartão (já com a medida): largura e altura; o topo (+eixoY) aponta para o cabinho. */
  eixoX: P3;
  eixoY: P3;
  /** Ponto do ramo de onde sai o cabinho. */
  ancora: P3;
  /** Variação do recorte (índice em `celulas`). */
  celula: number;
  escala: number;
  giro: number;
  semente: number;
}

/** Trecho de ramo já no espaço do projeto. */
export interface RamoTrepadeira {
  a: P3;
  b: P3;
  ra: number;
  rb: number;
}

export interface Trepada {
  folhas: FolhaTrepadeira[];
  ramos: RamoTrepadeira[];
  /** Pé e altura da folhagem, para o peso do vento. */
  base: number;
  altura: number;
  /** Fração da face útil tampada, medida na geração. */
  cobertura: number;
}

const VAZIA: Trepada = { folhas: [], ramos: [], base: 0, altura: 0, cobertura: 0 };

const ABERTURAS_POR_PAREDE = new WeakMap<Project, Map<Id, object[]>>();
function aberturasDaParedeRefs(p: Project, hostId: Id): object[] {
  let mapa = ABERTURAS_POR_PAREDE.get(p);
  if (!mapa) {
    mapa = new Map();
    for (const e of Object.values(p.elements)) {
      if (e.kind !== 'door' && e.kind !== 'window') continue;
      const l = mapa.get(e.hostId);
      if (l) l.push(e);
      else mapa.set(e.hostId, [e]);
    }
    ABERTURAS_POR_PAREDE.set(p, mapa);
  }
  return mapa.get(hostId) ?? [];
}

/** Vãos das portas e janelas da parede, em (u, z a partir da base), sem folga. */
export function vaosDaTrepadeira(p: Project, hostId: Id): VaoDaFace[] {
  const out: VaoDaFace[] = [];
  for (const o of aberturasDaParedeRefs(p, hostId) as Array<Project['elements'][string]>) {
    if (o.kind !== 'door' && o.kind !== 'window') continue;
    const ot = p.openingTypes[o.typeId];
    if (!ot) continue;
    const alt = o.heightOverride ?? ot.height;
    const sill = o.sillOverride ?? ot.sill;
    out.push({ u0: o.offset - ot.width / 2, u1: o.offset + ot.width / 2, z0: sill, z1: sill + alt });
  }
  return out;
}

const CACHE = new WeakMap<Trepadeira, { deps: readonly object[]; por: Map<string, Trepada> }>();

/** Teto de cartões por trepadeira: muro muito longo ganha cartões maiores (menos triângulos, mesma cobertura). */
const CARTOES_CHEIOS = 12000;

/**
 * Ramos e folhas da trepadeira. Memoizada por trepadeira + parede + aberturas + tipos + níveis + espécie de folha: editar outra
 * coisa no projeto não refaz nada.
 */
export function trepadaDaTrepadeira(p: Project, t: Trepadeira, folha: EspecFolhaTrepadeira = FOLHA_PADRAO): Trepada {
  const deps: object[] = [p.elements[t.hostId] ?? null, p.wallTypes, p.openingTypes, p.levels, ...aberturasDaParedeRefs(p, t.hostId)].filter(
    (o): o is object => o !== null,
  );
  let cache = CACHE.get(t);
  if (!cache || !mesmasReferencias(cache.deps, deps)) {
    cache = { deps, por: new Map() };
    CACHE.set(t, cache);
  }
  let r = cache.por.get(folha.chave);
  if (!r) {
    r = gerar(p, t, folha);
    cache.por.set(folha.chave, r);
  }
  return r;
}

export function folhasDaTrepadeira(p: Project, t: Trepadeira, folha?: EspecFolhaTrepadeira): FolhaTrepadeira[] {
  return trepadaDaTrepadeira(p, t, folha).folhas;
}

function opacidadeMedia(f: EspecFolhaTrepadeira): number {
  let n = 0;
  for (const c of f.celulas) for (let linha of c) for (; linha; linha &= linha - 1) n += 1;
  return Math.max(0.05, n / (256 * f.celulas.length));
}

/** Trechos indexados por quadrícula, para achar o ramo mais próximo de um ponto. */
function indiceDeRamos(trechos: readonly TrechoRamo[], lado: number): (u: number, z: number) => { u: number; z: number; d: number } | null {
  const celulas = new Map<number, TrechoRamo[]>();
  const chave = (i: number, j: number): number => i * 100003 + j;
  for (const s of trechos) {
    for (let i = Math.floor(Math.min(s.u0, s.u1) / lado); i <= Math.floor(Math.max(s.u0, s.u1) / lado); i++) {
      for (let j = Math.floor(Math.min(s.z0, s.z1) / lado); j <= Math.floor(Math.max(s.z0, s.z1) / lado); j++) {
        const l = celulas.get(chave(i, j));
        if (l) l.push(s);
        else celulas.set(chave(i, j), [s]);
      }
    }
  }
  return (u, z) => {
    let melhor: { u: number; z: number; d: number } | null = null;
    const ci = Math.floor(u / lado);
    const cj = Math.floor(z / lado);
    for (let alcance = 1; alcance <= 2 && !melhor; alcance++) {
      for (let i = ci - alcance; i <= ci + alcance; i++) {
        for (let j = cj - alcance; j <= cj + alcance; j++) {
          for (const s of celulas.get(chave(i, j)) ?? []) {
            const du = s.u1 - s.u0;
            const dz = s.z1 - s.z0;
            const k = Math.max(0, Math.min(1, ((u - s.u0) * du + (z - s.z0) * dz) / (du * du + dz * dz || 1)));
            const pu = s.u0 + du * k;
            const pz = s.z0 + dz * k;
            const d = Math.hypot(u - pu, z - pz);
            if (!melhor || d < melhor.d) melhor = { u: pu, z: pz, d };
          }
        }
      }
    }
    return melhor;
  };
}

interface Candidata {
  u: number;
  z: number;
  au: number;
  az: number;
  indice: number;
}

function gerar(p: Project, t: Trepadeira, folha: EspecFolhaTrepadeira): Trepada {
  const w = p.elements[t.hostId];
  if (!isWall(w)) return VAZIA;
  const type = p.wallTypes[w.typeId];
  if (!type) return VAZIA;
  const f = buildFrame(w, type);
  if (!f) return VAZIA;
  const base = wallBaseElevation(p, w);
  const altura = Math.min(t.altura, wallHeight(p, w));
  const l0 = f.length * t.de;
  const l1 = f.length * t.ate;
  if (!(altura > 0.02) || !(l1 - l0 > 0.02) || !(t.cobertura > 0)) return VAZIA;
  const vaos = vaosDaTrepadeira(p, w.id);
  const folga = t.folgaAberturas;

  const grade = gradeDeCobertura(l0, l1, altura, vaos, folga);
  if (grade.uteis === 0) return VAZIA;
  const areaUtil = grade.uteis * grade.du * grade.dz;
  const opaco = opacidadeMedia(folha) * folha.proporcao * 0.82;
  const cartoes = areaUtil / (folha.lado * folha.lado * opaco);
  const escalaLod = Math.max(1, Math.sqrt(cartoes / CARTOES_CHEIOS));
  const lado = folha.lado * escalaLod;
  const passoLod = Math.min(1.8, escalaLod);

  const trechos = redeDeRamos({ l0, l1, altura, vaos, semente: t.semente, passo: 0.13 * passoLod, quadroDaPonta: 0.27 * passoLod }, folga);
  if (trechos.length === 0) return VAZIA;
  const perto = indiceDeRamos(trechos, 0.35 * passoLod);

  // Fila fixa de folhas: posições bem espalhadas (sequência de baixa discrepância), presas ao ramo mais próximo.
  const n = Math.ceil((cartoes / (escalaLod * escalaLod)) * 7);
  const o1 = sorteio(t.semente, 11, 1);
  const o2 = sorteio(t.semente, 11, 2);
  const cabinho = CABINHO_MAXIMO * passoLod;
  // Só a ordem de entrada é decidida para todas; a ligação ao ramo é feita quando a folha é de fato usada.
  const us = new Float64Array(n);
  const zs = new Float64Array(n);
  const chaves = new Float64Array(n);
  const fila = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const u = l0 + ((o1 + i * 0.7548776662466927) % 1) * (l1 - l0) + (sorteio(t.semente, i, 21) - 0.5) * lado * 0.5;
    const z = ((o2 + i * 0.5698402909980532) % 1) * altura + (sorteio(t.semente, i, 22) - 0.5) * lado * 0.5;
    us[i] = Math.max(l0, Math.min(l1, u));
    zs[i] = Math.max(Math.min(lado * 0.3, altura / 2), z);
    // Mais cheio embaixo; acima da borda irregular só entram folhas soltas.
    const frac = zs[i]! / altura;
    let peso = 1 - 0.62 * frac * frac;
    if (zs[i]! > topoIrregular(t.semente, us[i]!, altura)) peso *= 0.22;
    peso *= 0.55 + 0.9 * ruido(t.semente ^ 0x33, us[i]! * 2.2, zs[i]! * 2.2);
    chaves[i] = -Math.log(1 - sorteio(t.semente, i, 23)) / peso;
    fila[i] = i;
  }
  fila.sort((a, b) => chaves[a]! - chaves[b]! || a - b);

  const candidata = (i: number): Candidata | null => {
    let u = us[i]!;
    let z = zs[i]!;
    const r = perto(u, z);
    if (!r) return null;
    if (r.d > cabinho) {
      u = r.u + ((u - r.u) * cabinho) / r.d;
      z = r.z + ((z - r.z) * cabinho) / r.d;
    }
    // Perto das bordas laterais a folhagem recua de forma irregular (nada de borda cortada à régua).
    if (u - l0 < recuoLateral(t.semente, 0, z, l1 - l0) || l1 - u < recuoLateral(t.semente, 1, z, l1 - l0)) return null;
    if (vaos.some((v, k) => dentroDoVao([v], u, z, folga + 0.5 * recuoLateral(t.semente, u < (v.u0 + v.u1) / 2 ? 2 + 2 * k : 3 + 2 * k, z, l1 - l0)))) return null;
    if (cruzaVao(vaos, r.u, r.z, u, z, folga)) return null;
    return { u, z, au: r.u, az: r.z, indice: i };
  };

  const sFace = t.face === 'a' ? f.sHi : f.sLo;
  const sinal = t.face === 'a' ? 1 : -1;
  const mundo = (u: number, z: number, prof: number): P3 => {
    const q = pointAt(f, u, sFace + sinal * prof);
    return [q.x, q.y, base + z];
  };
  // Em 100% basta fechar a parede: perseguir os últimos furinhos custaria o dobro de folhas.
  const alvo = Math.min(0.955, t.cobertura) * grade.uteis;
  const folhas: FolhaTrepadeira[] = [];
  for (const i of fila) {
    if (grade.cobertos >= alvo) break;
    const c = candidata(i);
    if (!c) continue;
    const cartao = cartaoDaFolha(f, t, folha, lado, sinal, c);
    // O cartão inteiro fica na parede e fora do vão; a borda recortada da textura sobra pouco dentro dele.
    const meiaU = 0.47 * Math.hypot(cartao.plano.xu, cartao.plano.yu);
    const meiaZ = 0.47 * Math.hypot(cartao.plano.xz, cartao.plano.yz);
    if (c.u - meiaU < l0 || c.u + meiaU > l1 || c.z + meiaZ > altura) continue;
    if (vaos.some((v) => c.u + meiaU > v.u0 && c.u - meiaU < v.u1 && c.z + meiaZ > v.z0 && c.z - meiaZ < v.z1)) continue;
    grade.marcar(c.u, c.z, cartao.plano, folha.celulas[cartao.celula]!);
    folhas.push({
      pos: mundo(c.u, c.z, cartao.prof),
      normal: cartao.normalDaFace,
      eixoX: cartao.eixoX,
      eixoY: cartao.eixoY,
      ancora: mundo(c.au, c.az, Math.min(t.espessura, 0.012)),
      celula: cartao.celula,
      escala: cartao.escala,
      giro: cartao.giro,
      semente: Math.floor(sorteio(t.semente, c.indice, 31) * 1e9),
    });
  }

  const prof = (r: number): number => Math.min(Math.max(t.espessura, 0.01), 0.008 + r);
  const ramos = trechos.map((s) => ({ a: mundo(s.u0, s.z0, prof(s.r0)), b: mundo(s.u1, s.z1, prof(s.r1)), ra: s.r0, rb: s.r1 }));
  return { folhas, ramos, base, altura, cobertura: grade.cobertos / grade.uteis };
}

/** Inclinação, profundidade e medida de um cartão; `plano` são os dois eixos vistos de frente, em (u, z). */
function cartaoDaFolha(f: WallFrame, t: Trepadeira, folha: EspecFolhaTrepadeira, lado: number, sinal: number, c: Candidata) {
  const rnd = aleatorio((Math.imul(t.semente | 0, 2654435761) ^ c.indice) | 0);
  const escala = 0.75 + rnd() * 0.5;
  const alto = lado * escala;
  const esp = Math.max(0.005, t.espessura);
  // Tufos: a camada engrossa e afina em manchas, sem sair da espessura pedida.
  const tufo = ruido(t.semente ^ 0x77, c.u * 3.5, c.z * 3.5);
  const prof = esp * Math.min(1, 0.15 + 0.6 * tufo + 0.3 * rnd());
  const limite = Math.min(0.8, Math.asin(Math.min(1, (2 * prof) / alto)) + 0.12);
  const dr = -sinal * (c.au - c.u);
  const dz = c.az - c.z;
  const giro = (Math.hypot(dr, dz) > 0.01 ? Math.atan2(dz, dr) : Math.PI / 2) + (rnd() - 0.5) * 1.6;
  const tg = tangentAt(f, c.u);
  const nr = normalAt(f, c.u);
  const N: P3 = [nr.x * sinal, nr.y * sinal, 0];
  const R: P3 = [-tg.x * sinal, -tg.y * sinal, 0];
  const cg = Math.cos(giro);
  const sg = Math.sin(giro);
  const beta = (0.3 + 0.7 * rnd()) * limite * (sg >= 0 ? 1 : -1);
  const gama = rnd() * 0.8 * limite * (cg >= 0 ? 1 : -1);
  const Y: P3 = [R[0] * cg, R[1] * cg, sg];
  const X: P3 = [R[0] * sg, R[1] * sg, -cg];
  const gira = (v: P3, ang: number, k: number): P3 => [
    (v[0] * Math.cos(ang) + N[0] * Math.sin(ang)) * k,
    (v[1] * Math.cos(ang) + N[1] * Math.sin(ang)) * k,
    v[2] * Math.cos(ang) * k,
  ];
  const eixoY = gira(Y, -beta, alto);
  const eixoX = gira(X, gama, alto * folha.proporcao);
  const ky = Math.cos(beta) * alto;
  const kx = Math.cos(gama) * alto * folha.proporcao;
  // No plano (u, z): "direita de quem olha" é -u na face 'a' e +u na face 'b'.
  const plano = { xu: -sinal * sg * kx, xz: -cg * kx, yu: -sinal * cg * ky, yz: sg * ky };
  return {
    escala,
    giro,
    prof,
    eixoX,
    eixoY,
    plano,
    normalDaFace: { x: N[0], y: N[1] },
    celula: Math.min(folha.celulas.length - 1, Math.floor(rnd() * folha.celulas.length)),
  };
}

/** Grade da face vista de frente: quantas células úteis o recorte das folhas já tampou. */
function gradeDeCobertura(l0: number, l1: number, altura: number, vaos: readonly VaoDaFace[], folga: number) {
  const passo = Math.max(0.02, Math.sqrt(((l1 - l0) * altura) / 500000));
  const nu = Math.max(1, Math.round((l1 - l0) / passo));
  const nz = Math.max(1, Math.round(altura / passo));
  const du = (l1 - l0) / nu;
  const dz = altura / nz;
  // 0 = útil e descoberta; 1 = coberta ou fora da face útil.
  const g = new Uint8Array(nu * nz);
  let uteis = 0;
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nu; i++) {
      if (dentroDoVao(vaos, l0 + (i + 0.5) * du, (j + 0.5) * dz, folga)) g[j * nu + i] = 1;
      else uteis += 1;
    }
  }
  return {
    du,
    dz,
    uteis,
    cobertos: 0,
    marcar(cu: number, cz: number, a: { xu: number; xz: number; yu: number; yz: number }, recorte: readonly number[]): void {
      const det = a.xu * a.yz - a.yu * a.xz;
      if (Math.abs(det) < 1e-9) return;
      const mu = (Math.abs(a.xu) + Math.abs(a.yu)) / 2;
      const mz = (Math.abs(a.xz) + Math.abs(a.yz)) / 2;
      const i1 = Math.min(nu - 1, Math.floor((cu + mu - l0) / du));
      const j1 = Math.min(nz - 1, Math.floor((cz + mz) / dz));
      for (let j = Math.max(0, Math.floor((cz - mz) / dz)); j <= j1; j++) {
        const pz = (j + 0.5) * dz - cz;
        for (let i = Math.max(0, Math.floor((cu - mu - l0) / du)); i <= i1; i++) {
          if (g[j * nu + i]) continue;
          const pu = l0 + (i + 0.5) * du - cu;
          const x = (pu * a.yz - a.yu * pz) / det;
          const y = (a.xu * pz - pu * a.xz) / det;
          if (x < -0.5 || x >= 0.5 || y <= -0.5 || y > 0.5) continue;
          if (recorte[Math.floor((0.5 - y) * 16)]! & (1 << Math.floor((x + 0.5) * 16))) {
            g[j * nu + i] = 1;
            this.cobertos += 1;
          }
        }
      }
    },
  };
}

export function trepadeirasDoNivel(p: Project, levelId: Id): Trepadeira[] {
  return Object.values(p.elements)
    .filter((e): e is Trepadeira => e.kind === 'trepadeira')
    .filter((t) => t.levelId === levelId);
}
