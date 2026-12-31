import { lerVeio } from '@hestia/model';
import * as THREE from 'three';

/** Dimensão (px) das texturas procedurais de marcenaria/pedra/metal (potência de 2 para mipmaps e repeat). */
export const TAMANHO_TEXTURA_ACABAMENTO = 128;
const TAMANHO_TEX = TAMANHO_TEXTURA_ACABAMENTO;
/** Madeira em 256 px (cerca de 3 mm por pixel no ladrilho de 0,74 m) para as linhas finas do veio; o resto em 128 px. */
const TAMANHO_MADEIRA = 256;
/** Couro (grão de 2 a 6 mm no ladrilho de 0,16 m) em 256 px, para os vincos e os poros caberem; metal em 512 px (1,5 mm por pixel), para o risco fino do escovado; o resto em 128 px. */
const tamanhoDoAcabamento = (spec: { kind: string; grao?: string }): number =>
  spec.kind === 'madeira' ? TAMANHO_MADEIRA : spec.kind === 'metal' ? 512 : spec.grao !== undefined ? 256 : TAMANHO_TEX;

/**
 * Versão do gerador das texturas de acabamento (B3.5): entra na chave do armazém de texturas do render. Mudar os pixels
 * (ou a ordem deles) invalida o cache; a versão sobe junto com qualquer mudança visual aqui.
 */
export const VERSAO_GERADOR_ACABAMENTO = 4;

/** RGBA dos pixels de um acabamento, pronto para virar PNG no render (sem `THREE`, sem canvas). */
export interface RgbaAcabamento {
  largura: number;
  altura: number;
  /** `largura × altura × 4` bytes, linha a linha, sem filtro. */
  rgba: Uint8Array;
}

export interface TexturasAcabamento {
  map?: THREE.DataTexture;
  bumpMap?: THREE.DataTexture;
  roughness: number;
  metalness: number;
  opacity?: number;
}

type Rgb = readonly [number, number, number];

type SpecAcabamento =
  | { kind: 'madeira'; base: Rgb; escuro: Rgb; claro: Rgb; roughness: number; bumpStrength: number; seed: number }
  | { kind: 'laca'; base: Rgb; roughness: number; metalness: number; seed: number }
  | { kind: 'marmore'; base: Rgb; veio: Rgb; ouro: Rgb; intensidadeVeio: number; roughness: number; seed: number }
  | { kind: 'granito'; base: Rgb; escuro: Rgb; claro: Rgb; brilho: Rgb; roughness: number; metalness: number; seed: number }
  | { kind: 'metal'; base: Rgb; escuro: Rgb; claro: Rgb; roughness: number; metalness: number; bumpStrength: number; seed: number }
  | { kind: 'vidro'; base: Rgb; brilho: Rgb; roughness: number; metalness: number; opacity: number; seed: number }
  /** Grão de couro natural ou sintético (0.2.9, rodada 9); ausente = trama + poros de tecido/camurça. */
  | { kind: 'tecido'; base: Rgb; escuro: Rgb; claro: Rgb; roughness: number; bumpStrength: number; seed: number; trama: number; poros: number; grao?: 'couro' | 'sintetico' }
  /** Terreno: grama, terra, brita e cascalho (0.2.9): grão próprio, determinístico e tileable. */
  | { kind: 'terreno'; terreno: 'grama' | 'terra' | 'brita' | 'cascalho'; base: Rgb; escuro: Rgb; claro: Rgb; roughness: number; bumpStrength: number; seed: number };

const hexRgb = (hex: string): Rgb => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];

const SPECS: Readonly<Record<string, SpecAcabamento>> = {
  comp_carvalho: { kind: 'madeira', base: hexRgb('#c9a176'), escuro: hexRgb('#a17548'), claro: hexRgb('#deb98e'), roughness: 0.62, bumpStrength: 1, seed: 101 },
  comp_madeira_clara: { kind: 'madeira', base: hexRgb('#e2c9a0'), escuro: hexRgb('#c4a778'), claro: hexRgb('#f0dcb8'), roughness: 0.6, bumpStrength: 1, seed: 105 },
  comp_freijo: { kind: 'madeira', base: hexRgb('#9e6b43'), escuro: hexRgb('#6e4424'), claro: hexRgb('#ba865b'), roughness: 0.58, bumpStrength: 1, seed: 202 },
  comp_nogueira: { kind: 'madeira', base: hexRgb('#5c3c28'), escuro: hexRgb('#392214'), claro: hexRgb('#7a533a'), roughness: 0.56, bumpStrength: 1, seed: 303 },
  comp_corpo: { kind: 'madeira', base: hexRgb('#c9a176'), escuro: hexRgb('#a17548'), claro: hexRgb('#deb98e'), roughness: 0.62, bumpStrength: 0.9, seed: 404 },
  comp_fundo: { kind: 'madeira', base: hexRgb('#c2b59f'), escuro: hexRgb('#aba08c'), claro: hexRgb('#d0c4b0'), roughness: 0.72, bumpStrength: 0.6, seed: 505 },

  comp_branco: { kind: 'laca', base: hexRgb('#f4f4f1'), roughness: 0.36, metalness: 0, seed: 601 },
  comp_offwhite: { kind: 'laca', base: hexRgb('#e6dfd3'), roughness: 0.38, metalness: 0, seed: 602 },
  comp_porta: { kind: 'laca', base: hexRgb('#ede7dc'), roughness: 0.38, metalness: 0, seed: 603 },
  comp_grafite: { kind: 'laca', base: hexRgb('#3c4046'), roughness: 0.48, metalness: 0.04, seed: 604 },
  comp_rodape: { kind: 'laca', base: hexRgb('#3c4046'), roughness: 0.5, metalness: 0.04, seed: 605 },
  comp_sage: { kind: 'laca', base: hexRgb('#7d8f82'), roughness: 0.42, metalness: 0, seed: 606 },

  comp_calacatta: { kind: 'marmore', base: hexRgb('#f2efe8'), veio: hexRgb('#8b8378'), ouro: hexRgb('#b89a6a'), intensidadeVeio: 1, roughness: 0.22, seed: 701 },
  comp_tampo: { kind: 'marmore', base: hexRgb('#e9e5dc'), veio: hexRgb('#b1a99c'), ouro: hexRgb('#cbb795'), intensidadeVeio: 0.65, roughness: 0.24, seed: 702 },
  comp_marmore_escuro: { kind: 'marmore', base: hexRgb('#2b2d31'), veio: hexRgb('#c9c6bd'), ouro: hexRgb('#b89a6a'), intensidadeVeio: 0.8, roughness: 0.2, seed: 704 },
  comp_preto_sg: { kind: 'granito', base: hexRgb('#25272b'), escuro: hexRgb('#17181b'), claro: hexRgb('#4c515a'), brilho: hexRgb('#8d94a0'), roughness: 0.2, metalness: 0.06, seed: 703 },

  comp_pvc_branco: { kind: 'laca', base: hexRgb('#f1f1ec'), roughness: 0.42, metalness: 0, seed: 911 },
  comp_pvc_bege: { kind: 'laca', base: hexRgb('#d9cdb1'), roughness: 0.44, metalness: 0, seed: 912 },
  comp_pvc_marrom: { kind: 'laca', base: hexRgb('#a8592e'), roughness: 0.44, metalness: 0, seed: 913 },
  comp_pvc_azul: { kind: 'laca', base: hexRgb('#2f6db0'), roughness: 0.42, metalness: 0, seed: 914 },
  comp_pvc_cinza: { kind: 'laca', base: hexRgb('#8d9399'), roughness: 0.46, metalness: 0, seed: 915 },
  comp_pvc_amarelo: { kind: 'laca', base: hexRgb('#e8c21c'), roughness: 0.44, metalness: 0, seed: 916 },
  comp_pvc_laranja: { kind: 'laca', base: hexRgb('#e07a1f'), roughness: 0.44, metalness: 0, seed: 917 },
  comp_aco_galv: { kind: 'metal', base: hexRgb('#aeb5bc'), escuro: hexRgb('#abb2b9'), claro: hexRgb('#b2b9c0'), roughness: 0.42, metalness: 0.35, bumpStrength: 0.3, seed: 921 },
  comp_aco: { kind: 'metal', base: hexRgb('#8a9098'), escuro: hexRgb('#7b8189'), claro: hexRgb('#989ea6'), roughness: 0.38, metalness: 0.72, bumpStrength: 0.7, seed: 922 },
  comp_aluminio: { kind: 'metal', base: hexRgb('#b9bec4'), escuro: hexRgb('#b3b8be'), claro: hexRgb('#bfc4ca'), roughness: 0.28, metalness: 0.72, bumpStrength: 0.2, seed: 801 },
  comp_aco_preto_fosco: { kind: 'metal', base: hexRgb('#2a2c2f'), escuro: hexRgb('#27292c'), claro: hexRgb('#2d2f33'), roughness: 0.55, metalness: 0.6, bumpStrength: 0.25, seed: 803 },
  comp_inox_escovado: { kind: 'metal', base: hexRgb('#c3c6c9'), escuro: hexRgb('#aeb2b6'), claro: hexRgb('#d5d8db'), roughness: 0.34, metalness: 0.8, bumpStrength: 1, seed: 804 },
  comp_laton: { kind: 'metal', base: hexRgb('#c2a04e'), escuro: hexRgb('#ba9848'), claro: hexRgb('#caa855'), roughness: 0.3, metalness: 0.8, bumpStrength: 0.25, seed: 805 },
  comp_cobre: { kind: 'metal', base: hexRgb('#b47a4c'), escuro: hexRgb('#ad7346'), claro: hexRgb('#bb8153'), roughness: 0.28, metalness: 0.72, bumpStrength: 0.25, seed: 802 },

  // Espelho sem relevo. O 3D da tela não tem ambiente para refletir (metal puro sai quase preto), por isso aqui o metal é
  // baixo e o espelho aparece prateado claro; o reflexo de verdade vem do render, com os valores do catálogo único.
  comp_espelho: { kind: 'vidro', base: hexRgb('#eef1f3'), brilho: hexRgb('#eef1f3'), roughness: 0.03, metalness: 0.35, opacity: 1, seed: 905 },
  comp_vidro_incolor: { kind: 'vidro', base: hexRgb('#cfe6ea'), brilho: hexRgb('#eaf6f8'), roughness: 0.06, metalness: 0.1, opacity: 0.3, seed: 902 },
  comp_vidro_bronze: { kind: 'vidro', base: hexRgb('#8a6a4a'), brilho: hexRgb('#b08d68'), roughness: 0.08, metalness: 0.15, opacity: 0.4, seed: 903 },
  comp_vidro_verde: { kind: 'vidro', base: hexRgb('#5f8f7f'), brilho: hexRgb('#86b5a4'), roughness: 0.08, metalness: 0.15, opacity: 0.4, seed: 904 },
  comp_vidro_fume: { kind: 'vidro', base: hexRgb('#49525c'), brilho: hexRgb('#65717e'), roughness: 0.08, metalness: 0.15, opacity: 0.42, seed: 901 },

  // Tecidos 0.2.9: trama simples + poros (couro/camurça) gerados aqui, os mesmos pixels que o render materializa.
  comp_tecido_couro: { kind: 'tecido', base: hexRgb('#6b4a35'), escuro: hexRgb('#4e3425'), claro: hexRgb('#866247'), roughness: 0.48, bumpStrength: 1.0, seed: 3101, trama: 12, poros: 0.9, grao: 'couro' },
  comp_tecido_couro_sintetico: { kind: 'tecido', base: hexRgb('#4a3a33'), escuro: hexRgb('#322621'), claro: hexRgb('#625047'), roughness: 0.42, bumpStrength: 0.4, seed: 3102, trama: 10, poros: 0.7, grao: 'sintetico' },
  comp_tecido_veludo: { kind: 'tecido', base: hexRgb('#3f2a4a'), escuro: hexRgb('#2a1a33'), claro: hexRgb('#574061'), roughness: 0.88, bumpStrength: 0.7, seed: 3103, trama: 40, poros: 0.1 },
  comp_tecido_camurca: { kind: 'tecido', base: hexRgb('#8a6a4f'), escuro: hexRgb('#6e523b'), claro: hexRgb('#a58466'), roughness: 0.82, bumpStrength: 0.8, seed: 3104, trama: 30, poros: 0.6 },
  comp_tecido_algodao: { kind: 'tecido', base: hexRgb('#e8e2d6'), escuro: hexRgb('#cfc7b8'), claro: hexRgb('#f5f1e9'), roughness: 0.8, bumpStrength: 0.5, seed: 3105, trama: 32, poros: 0.05 },
  comp_tecido_chenille: { kind: 'tecido', base: hexRgb('#b9a58f'), escuro: hexRgb('#9b8771'), claro: hexRgb('#d2bea8'), roughness: 0.85, bumpStrength: 1.1, seed: 3106, trama: 24, poros: 0.2 },
  comp_tecido_la: { kind: 'tecido', base: hexRgb('#9a8f7d'), escuro: hexRgb('#7f7463'), claro: hexRgb('#b3a894'), roughness: 0.88, bumpStrength: 0.9, seed: 3107, trama: 26, poros: 0.15 },
  comp_tecido_voil: { kind: 'tecido', base: hexRgb('#f0ece4'), escuro: hexRgb('#ded8cd'), claro: hexRgb('#fbf8f2'), roughness: 0.7, bumpStrength: 0.3, seed: 3108, trama: 36, poros: 0.02 },
  comp_tecido_blackout: { kind: 'tecido', base: hexRgb('#25262a'), escuro: hexRgb('#16171a'), claro: hexRgb('#3a3b40'), roughness: 0.92, bumpStrength: 0.4, seed: 3109, trama: 32, poros: 0.05 },

  // Terreno: grão de grama, terra, brita e cascalho (mesma receita no 3D, na prévia e no render).
  comp_grama: { kind: 'terreno', terreno: 'grama', base: hexRgb('#7f9f5c'), escuro: hexRgb('#5a7a40'), claro: hexRgb('#a4bf77'), roughness: 0.92, bumpStrength: 0.9, seed: 4101 },
  comp_terra: { kind: 'terreno', terreno: 'terra', base: hexRgb('#8b6b4a'), escuro: hexRgb('#654b34'), claro: hexRgb('#b0916f'), roughness: 0.96, bumpStrength: 0.8, seed: 4102 },
  comp_brita: { kind: 'terreno', terreno: 'brita', base: hexRgb('#9b9a96'), escuro: hexRgb('#6f6e6a'), claro: hexRgb('#c9c8c3'), roughness: 0.9, bumpStrength: 1.1, seed: 4103 },
  comp_cascalho: { kind: 'terreno', terreno: 'cascalho', base: hexRgb('#a8a094'), escuro: hexRgb('#777066'), claro: hexRgb('#d6cfc2'), roughness: 0.88, bumpStrength: 1.0, seed: 4104 },
};

const cache = new Map<string, TexturasAcabamento>();
const cacheVeio = new Map<string, TexturasAcabamento | null>();
const CACHE_MAX = 128;
const descartarMapas = (t: TexturasAcabamento | null | undefined): void => { t?.map?.dispose(); t?.bumpMap?.dispose(); };
function buscarComTeto<T extends TexturasAcabamento | null>(mapa: Map<string, T>, chave: string, criar: () => T): T {
  if (mapa.has(chave)) { const hit = mapa.get(chave)!; mapa.delete(chave); mapa.set(chave, hit); return hit; }
  const feito = criar();
  if (mapa.size >= CACHE_MAX) { const velha = mapa.keys().next().value; if (velha !== undefined) { descartarMapas(mapa.get(velha)); mapa.delete(velha); } }
  mapa.set(chave, feito);
  return feito;
}

const clampByte = (v: number): number => (v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v));
const clamp01 = (v: number): number => (v <= 0 ? 0 : v >= 1 ? 1 : v);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const smoothstep = (t: number): number => t * t * (3 - 2 * t);

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const k = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
}

/** Hash 2D determinístico em [0, 1) com período inteiro (garante ladrilho sem emenda). */
function hashPeriodico(ix: number, iy: number, px: number, py: number, seed: number): number {
  const wx = ((ix % px) + px) % px;
  const wy = ((iy % py) + py) % py;
  let h = Math.imul(wx + 374761393, 668265263) ^ Math.imul(wy + 1274126177, 2246822519) ^ Math.imul(seed, 3266489917);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

/** Ruído bilinear periódico em [0, 1). */
function ruidoPeriodico(u: number, v: number, px: number, py: number, seed: number): number {
  const x = u * px;
  const y = v * py;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smoothstep(x - ix);
  const fy = smoothstep(y - iy);
  const a = hashPeriodico(ix, iy, px, py, seed);
  const b = hashPeriodico(ix + 1, iy, px, py, seed);
  const c = hashPeriodico(ix, iy + 1, px, py, seed);
  const d = hashPeriodico(ix + 1, iy + 1, px, py, seed);
  return lerp(lerp(a, b, fx), lerp(c, d, fx), fy);
}

/** FBM periódico multi-oitava em [0, 1). */
function fbmPeriodico(u: number, v: number, px: number, py: number, oitavas: number, seed: number): number {
  let soma = 0;
  let amp = 0.5;
  let norm = 0;
  for (let i = 0; i < oitavas; i++) {
    const mult = 1 << i;
    soma += amp * ruidoPeriodico(u, v, px * mult, py * mult, seed + i * 31);
    norm += amp;
    amp *= 0.5;
  }
  return soma / norm;
}

function criarTextura(dados: Uint8Array, colorSpace: THREE.ColorSpace, tam: number = TAMANHO_TEX): THREE.DataTexture {
  const tex = new THREE.DataTexture(dados, tam, tam, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = colorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Madeira maciça: linhas finas retas ao longo da tábua (u), ondulação suave, estrias de fibra e poucos nós pequenos. */
function gerarPixelMadeira(u: number, v: number, s: Extract<SpecAcabamento, { kind: 'madeira' }>): [Rgb, number] {
  // Nós ocasionais (2 por ladrilho de 0,74 m, cerca de 1 cm de raio): as linhas se curvam em volta deles.
  let no = 0;
  let curva = 0;
  for (let k = 0; k < 2; k++) {
    const ku = hashPeriodico(k, 0, 7, 7, s.seed + 71);
    const kv = hashPeriodico(k, 1, 7, 7, s.seed + 83);
    let du = u - ku;
    let dv = v - kv;
    du -= Math.round(du);
    dv -= Math.round(dv);
    const raio = 0.016 + 0.008 * hashPeriodico(k, 2, 7, 7, s.seed + 97);
    const d2 = (du / 2.4) * (du / 2.4) + dv * dv;
    const g = Math.exp(-d2 / (raio * raio));
    no = Math.max(no, g);
    curva += (dv >= 0 ? 1 : -1) * g * 0.7;
  }
  const ondula = fbmPeriodico(u, v, 2, 3, 2, s.seed) - 0.5;
  const fase = (v * 70 + ondula * 1.4 + curva) * Math.PI * 2;
  const linhas = Math.pow(0.5 + 0.5 * Math.sin(fase), 3);
  const estrias = ruidoPeriodico(u, v, 5, 150, s.seed + 17);
  const finas = ruidoPeriodico(u, v, 14, 300, s.seed + 29);
  const macro = fbmPeriodico(u, v, 2, 2, 2, s.seed + 43);
  const t = clamp01(0.5 + 0.3 * (linhas - 0.4) + 0.3 * (estrias - 0.5) + 0.1 * (finas - 0.5) + 0.12 * (macro - 0.5) - 0.4 * no);
  const rgb = t < 0.5 ? mixRgb(s.escuro, s.base, t * 2) : mixRgb(s.base, s.claro, (t - 0.5) * 2);
  const relevo = 128 - (linhas - 0.4) * 14 * s.bumpStrength + (estrias - 0.5) * 16 * s.bumpStrength - no * 22 * s.bumpStrength;
  return [rgb, relevo];
}

function gerarPixelLaca(u: number, v: number, s: Extract<SpecAcabamento, { kind: 'laca' }>): [Rgb, number] {
  const micro = ruidoPeriodico(u, v, 48, 48, s.seed);
  const nuvem = fbmPeriodico(u, v, 4, 4, 2, s.seed + 11);
  // Micro-variação sutil acetinada sem lavar o tom base.
  const delta = (micro - 0.5) * 6 + (nuvem - 0.5) * 5;
  const rgb: Rgb = [s.base[0] + delta, s.base[1] + delta, s.base[2] + delta];
  const relevo = 128 + (micro - 0.5) * 14;
  return [rgb, relevo];
}

function gerarPixelMarmore(u: number, v: number, s: Extract<SpecAcabamento, { kind: 'marmore' }>): [Rgb, number] {
  const nuvem = fbmPeriodico(u, v, 4, 4, 3, s.seed);
  const distorcao = fbmPeriodico(u, v, 4, 4, 4, s.seed + 19);
  const campo = Math.abs(Math.sin((u * 2 + v + distorcao * 2.4) * Math.PI));
  const veioPrincipal = Math.pow(1 - campo, 7) * s.intensidadeVeio;
  const campoSec = Math.abs(Math.sin((u * 3 - v * 2 + distorcao * 1.9 + 0.4) * Math.PI));
  const veioDourado = Math.pow(1 - campoSec, 11) * 0.55 * s.intensidadeVeio;
  let rgb = mixRgb(s.base, s.veio, (nuvem - 0.5) * 0.08 + veioPrincipal * 0.72);
  rgb = mixRgb(rgb, s.ouro, veioDourado * 0.65);
  const relevo = 130 - veioPrincipal * 12;
  return [rgb, relevo];
}

function gerarPixelGranito(u: number, v: number, s: Extract<SpecAcabamento, { kind: 'granito' }>): [Rgb, number] {
  const medio = ruidoPeriodico(u, v, 24, 24, s.seed);
  const fino = ruidoPeriodico(u, v, 64, 64, s.seed + 13);
  const cristal = ruidoPeriodico(u, v, 48, 48, s.seed + 29);
  let rgb = mixRgb(s.escuro, s.base, smoothstep(medio));
  if (fino > 0.55) rgb = mixRgb(rgb, s.claro, (fino - 0.55) * 1.4);
  if (cristal > 0.84) rgb = mixRgb(rgb, s.brilho, (cristal - 0.84) * 5.2);
  const relevo = 124 + (fino - 0.5) * 26 + (cristal > 0.84 ? 10 : 0);
  return [rgb, relevo];
}

/** Metal: riscos finos e longos ao longo de u (escovado), sem mancha larga. `escuro`/`claro` dão o contraste e `bumpStrength` a força (perto de 0 = acetinado). */
function gerarPixelMetal(u: number, v: number, s: Extract<SpecAcabamento, { kind: 'metal' }>): [Rgb, number] {
  const riscoA = ruidoPeriodico(u, v, 2, 192, s.seed);
  const riscoB = ruidoPeriodico(u, v, 5, 512, s.seed + 23);
  const brilho = fbmPeriodico(u, v, 2, 4, 2, s.seed + 41);
  const t = 0.4 * riscoA + 0.55 * riscoB + 0.05 * brilho;
  const rgb = t < 0.5 ? mixRgb(s.escuro, s.base, t * 2) : mixRgb(s.base, s.claro, (t - 0.5) * 2);
  return [rgb, 128 + ((riscoA - 0.5) * 10 + (riscoB - 0.5) * 16) * s.bumpStrength];
}

function gerarPixelVidro(u: number, v: number, s: Extract<SpecAcabamento, { kind: 'vidro' }>): Rgb {
  const reflexo = 0.5 + 0.5 * Math.sin((u + v * 0.5) * Math.PI * 2);
  const suave = fbmPeriodico(u, v, 2, 2, 2, s.seed);
  return mixRgb(s.base, s.brilho, 0.25 * reflexo + 0.15 * suave);
}

/**
 * Rede celular periódica (Worley): distância entre os dois pontos mais próximos (F2 - F1). Vale 0 nas arestas de célula,
 * que viram os vincos do couro. Cada célula tem um ponto sorteado (com hash, sem emenda no ladrilho).
 */
function redeCelularPeriodica(u: number, v: number, n: number, seed: number): number {
  const x = u * n;
  const y = v * n;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let f1 = Infinity;
  let f2 = Infinity;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const cx = ix + dx;
      const cy = iy + dy;
      const px = cx + hashPeriodico(cx, cy, n, n, seed);
      const py = cy + hashPeriodico(cx, cy, n, n, seed + 17);
      const d = Math.hypot(x - px, y - py);
      if (d < f1) {
        f2 = f1;
        f1 = d;
      } else if (d < f2) {
        f2 = d;
      }
    }
  }
  return f2 - f1;
}

/** Poro esparso: cada célula de `n` por ladrilho tem um poro com probabilidade `prob`; raio em fração da célula. Vale 0..1. */
function poroEsparso(u: number, v: number, n: number, seed: number, prob: number, raio: number): number {
  const x = u * n;
  const y = v * n;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  if (hashPeriodico(ix, iy, n, n, seed) > prob) return 0;
  const cx = ix + 0.2 + 0.6 * hashPeriodico(ix, iy, n, n, seed + 3);
  const cy = iy + 0.2 + 0.6 * hashPeriodico(ix, iy, n, n, seed + 5);
  const d = Math.hypot(x - cx, y - cy) / raio;
  return d >= 1 ? 0 : 1 - smoothstep(d);
}

/**
 * Couro (natural ou sintético) em 0.2.9 (rodada 9): grão fino e esparso (poros de cerca de 1 mm), rede de vincos suave
 * (células de 5 a 6 cm no couro natural; sintético quase liso e mais uniforme), tom com variação baixa e larga (sem
 * manchas) e brilho suave pelo relevo e pela rugosidade do catálogo.
 */
function gerarPixelCouro(u: number, v: number, s: Extract<SpecAcabamento, { kind: 'tecido' }>): [Rgb, number] {
  const sintetico = s.grao === 'sintetico';
  const tom = fbmPeriodico(u, v, 2, 2, 2, s.seed + 31);
  const fino = fbmPeriodico(u, v, 24, 24, 2, s.seed + 9);
  // Grão de pele: cada célula é um calombo arredondado (sobe suave da borda ao centro) e as bordas formam vales rasos e
  // largos, sem linha fina e sem cor fria. Uma segunda rede de células menores quebra a regularidade.
  const caroco = smoothstep(Math.min(1, redeCelularPeriodica(u, v, sintetico ? 30 : 40, s.seed + 53) / 0.55));
  const caroco2 = smoothstep(Math.min(1, redeCelularPeriodica(u, v, sintetico ? 62 : 86, s.seed + 61) / 0.5));
  const vinco = 1 - (0.72 * caroco + 0.28 * caroco2);
  const poro = poroEsparso(u, v, 80, s.seed + 71, sintetico ? 0.02 : 0.12, 0.3);
  const t = clamp01(
    0.5 + (sintetico ? 0.04 : 0.1) * (tom - 0.5) + (sintetico ? 0.02 : 0.05) * (fino - 0.5)
      - (sintetico ? 0.02 : 0.2) * vinco - (sintetico ? 0.02 : 0.45) * poro,
  );
  const rgb = t < 0.5 ? mixRgb(s.escuro, s.base, t * 2) : mixRgb(s.base, s.claro, (t - 0.5) * 2);
  const relevo = 128 + (-vinco * (sintetico ? 12 : 44) - poro * (sintetico ? 6 : 46) + (fino - 0.5) * 8) * s.bumpStrength;
  return [rgb, relevo];
}

/** Tecido: trama periódica (frequência `s.trama`) + poros (couro/camurça) + macro-variação; o relevo acompanha a trama. */
function gerarPixelTecido(u: number, v: number, s: Extract<SpecAcabamento, { kind: 'tecido' }>): [Rgb, number] {
  if (s.grao !== undefined) return gerarPixelCouro(u, v, s);
  if (s.poros >= 0.5) {
    // Couro e camurça: grão de poros em rede de sulcos finos (sem trama em grade) com manchas quase nulas e vincos leves.
    // O ladrilho tem 0,16 m: o grão tem cerca de 3 mm; os vincos têm um período de 5 a 8 cm.
    const grao = fbmPeriodico(u, v, 44, 44, 2, s.seed + 5);
    const fino = fbmPeriodico(u, v, 96, 96, 1, s.seed + 9);
    const lento = fbmPeriodico(u, v, 3, 3, 2, s.seed + 31);
    const dobra = fbmPeriodico(u, v, 2, 2, 3, s.seed + 53);
    const sulco = 1 - smoothstep(Math.min(1, Math.abs(grao - 0.5) / 0.13));
    const vinco = 1 - smoothstep(Math.min(1, Math.abs(dobra - 0.5) / 0.035));
    const fosco = s.poros >= 0.8 ? 1 : 0.7;
    const t = clamp01(0.5 + 0.1 * (fino - 0.5) + 0.05 * (lento - 0.5) - 0.34 * sulco * fosco - 0.08 * vinco);
    const rgb = t < 0.5 ? mixRgb(s.escuro, s.base, t * 2) : mixRgb(s.base, s.claro, (t - 0.5) * 2);
    const relevo = 128 + (-sulco * 36 * fosco - vinco * 22 + (fino - 0.5) * 12) * s.bumpStrength;
    return [rgb, relevo];
  }
  const ondaU = 0.5 + 0.5 * Math.sin(u * s.trama * Math.PI * 2);
  const ondaV = 0.5 + 0.5 * Math.sin(v * s.trama * Math.PI * 2);
  const trama = 0.5 * ondaU + 0.5 * ondaV;
  const poros = fbmPeriodico(u, v, 16, 16, 2, s.seed + 7);
  const macro = fbmPeriodico(u, v, 3, 3, 2, s.seed + 31);
  // Centrado em 0,5: a média do pano é a cor base do catálogo (antes a média caía entre o escuro e o base e o pano saía escuro).
  const t = clamp01(0.5 + 0.7 * (trama - 0.5) + s.poros * 0.5 * (poros - 0.5) + 0.12 * (macro - 0.5));
  const rgb = t < 0.5 ? mixRgb(s.escuro, s.base, t * 2) : mixRgb(s.base, s.claro, (t - 0.5) * 2);
  const relevo = 128 + (trama - 0.5) * 52 * s.bumpStrength + (poros - 0.5) * 38 * s.poros * s.bumpStrength;
  return [rgb, relevo];
}

/** Terreno: grama (tufos finos), terra (torrões), brita (fragmentos angulosos) e cascalho (pedras arredondadas). */
function gerarPixelTerreno(u: number, v: number, s: Extract<SpecAcabamento, { kind: 'terreno' }>): [Rgb, number] {
  if (s.terreno === 'grama') {
    const tufo = fbmPeriodico(u, v, 12, 12, 3, s.seed);
    const folha = ruidoPeriodico(u, v, 96, 96, s.seed + 11);
    const macro = fbmPeriodico(u, v, 3, 3, 2, s.seed + 23);
    const t = clamp01(0.5 + 0.34 * (tufo - 0.5) + 0.3 * (folha - 0.5) + 0.16 * (macro - 0.5));
    const rgb = t < 0.5 ? mixRgb(s.escuro, s.base, t * 2) : mixRgb(s.base, s.claro, (t - 0.5) * 2);
    const relevo = 128 + ((tufo - 0.5) * 40 + (folha - 0.5) * 26 + (macro - 0.5) * 16) * s.bumpStrength;
    return [rgb, relevo];
  }
  if (s.terreno === 'terra') {
    const torrao = fbmPeriodico(u, v, 8, 8, 3, s.seed);
    const fino = ruidoPeriodico(u, v, 64, 64, s.seed + 17);
    const macro = fbmPeriodico(u, v, 3, 3, 2, s.seed + 29);
    const t = clamp01(0.5 + 0.36 * (torrao - 0.5) + 0.22 * (fino - 0.5) + 0.18 * (macro - 0.5));
    const rgb = t < 0.5 ? mixRgb(s.escuro, s.base, t * 2) : mixRgb(s.base, s.claro, (t - 0.5) * 2);
    const relevo = 128 + ((torrao - 0.5) * 36 + (fino - 0.5) * 28 + (macro - 0.5) * 12) * s.bumpStrength;
    return [rgb, relevo];
  }
  const celulas = s.terreno === 'brita' ? 18 : 10;
  const borda = redeCelularPeriodica(u, v, celulas, s.seed);
  const grao = fbmPeriodico(u, v, celulas, celulas, 2, s.seed + 13);
  const fino = ruidoPeriodico(u, v, 80, 80, s.seed + 31);
  const aresta = 1 - smoothstep(Math.min(1, borda / 0.18));
  const t = clamp01(0.5 + 0.42 * (grao - 0.5) + 0.2 * (fino - 0.5) - 0.26 * aresta);
  const rgb = t < 0.5 ? mixRgb(s.escuro, s.base, t * 2) : mixRgb(s.base, s.claro, (t - 0.5) * 2);
  const relevo = 128 + ((grao - 0.5) * 44 + (fino - 0.5) * 18 - aresta * 36) * s.bumpStrength;
  return [rgb, relevo];
}

/**
 * Pixels puros de um acabamento (cor e, quando houver, relevo). É a ÚNICA geração: o `DataTexture` do 3D e o PNG do
 * render (B3.5) saem daqui, então os dois mostram exatamente a mesma madeira/mármore.
 */
function gerarPixelsAcabamento(spec: SpecAcabamento): { cor: Uint8Array; bump: Uint8Array | null } {
  const T = tamanhoDoAcabamento(spec);
  const n = T * T;
  const cor = new Uint8Array(n * 4);
  const precisaBump = spec.kind !== 'vidro';
  const bump = precisaBump ? new Uint8Array(n * 4) : null;

  for (let y = 0; y < T; y++) {
    const v = y / T;
    for (let x = 0; x < T; x++) {
      const u = x / T;
      let rgb: Rgb;
      let altura = 128;
      if (spec.kind === 'madeira') [rgb, altura] = gerarPixelMadeira(u, v, spec);
      else if (spec.kind === 'laca') [rgb, altura] = gerarPixelLaca(u, v, spec);
      else if (spec.kind === 'marmore') [rgb, altura] = gerarPixelMarmore(u, v, spec);
      else if (spec.kind === 'granito') [rgb, altura] = gerarPixelGranito(u, v, spec);
      else if (spec.kind === 'metal') [rgb, altura] = gerarPixelMetal(u, v, spec);
      else if (spec.kind === 'tecido') [rgb, altura] = gerarPixelTecido(u, v, spec);
      else if (spec.kind === 'terreno') [rgb, altura] = gerarPixelTerreno(u, v, spec);
      else rgb = gerarPixelVidro(u, v, spec);

      const idx = (y * T + x) * 4;
      cor[idx] = clampByte(rgb[0]);
      cor[idx + 1] = clampByte(rgb[1]);
      cor[idx + 2] = clampByte(rgb[2]);
      cor[idx + 3] = 255;

      if (bump) {
        const b = clampByte(altura);
        bump[idx] = b;
        bump[idx + 1] = b;
        bump[idx + 2] = b;
        bump[idx + 3] = 255;
      }
    }
  }

  return { cor, bump };
}

function construirTextura(spec: SpecAcabamento): TexturasAcabamento {
  const { cor, bump } = gerarPixelsAcabamento(spec);
  const tam = tamanhoDoAcabamento(spec);
  const map = criarTextura(cor, THREE.SRGBColorSpace, tam);
  const bumpMap = bump ? criarTextura(bump, THREE.NoColorSpace, tam) : undefined;
  return {
    map,
    ...(bumpMap ? { bumpMap } : {}),
    roughness: spec.roughness,
    metalness: spec.kind === 'laca' || spec.kind === 'granito' || spec.kind === 'metal' || spec.kind === 'vidro' ? spec.metalness : 0,
    ...(spec.kind === 'vidro' ? { opacity: spec.opacity } : {}),
  };
}

/** Acabamentos com geração procedural (as chaves de `SPECS`); o render os materializa em PNG (B3.5). */
export const ACABAMENTOS_PROCEDURAIS: ReadonlySet<string> = new Set(Object.keys(SPECS));

/** O acabamento tem gerador procedural? (sem construir a textura: só a tabela) */
export function temAcabamentoProcedural(materialId: string): boolean {
  return Object.hasOwn(SPECS, materialId);
}

/**
 * Pixels RGBA do acabamento, sem `THREE` e sem canvas: a MESMA geração que o 3D usa (`gerarPixelsAcabamento`).
 * `null` para um id sem receita (o render mantém a cor chapada do material).
 */
export function gerarRgbaAcabamento(materialId: string): RgbaAcabamento | null {
  const spec = SPECS[materialId];
  if (!spec) return null;
  const tam = tamanhoDoAcabamento(spec);
  return { largura: tam, altura: tam, rgba: gerarPixelsAcabamento(spec).cor };
}

/**
 * Texturas procedurais determinísticas em cache por `materialId` de acabamento de mobiliário.
 * Retorna `null` para materiais que não pertencem ao catálogo de componentes/acabamentos.
 */
export function obterTexturasAcabamento(materialId: string): TexturasAcabamento | null {
  const veio = lerVeio(materialId);
  if (veio !== null) return texturasComVeio(materialId, veio.base, veio.tipo, veio.variante);
  const spec = SPECS[materialId];
  if (!spec) return null;
  return buscarComTeto(cache, materialId, () => construirTextura(spec));
}

/**
 * Variante de veio de um acabamento (`<material>~veio<t|x><n>`): as mesmas imagens, com a textura deslocada por variante
 * (`tabuas`, cada tábua com um trecho diferente) ou girada 90° (`cruzado`, veio atravessando a peça). As cópias dividem a
 * imagem com a textura base; só a matriz de transformação muda.
 */
function texturasComVeio(id: string, base: string, tipo: 'tabuas' | 'cruzado', variante: number): TexturasAcabamento | null {
  return buscarComTeto(cacheVeio, id, () => {
    const original = obterTexturasAcabamento(base);
    if (original === null) return null;
    const frac = (x: number): number => x - Math.floor(x);
    const ajusta = <T extends THREE.Texture>(t: T | undefined): T | undefined => {
      if (t === undefined) return undefined;
      const c = t.clone();
      c.center.set(0.5, 0.5);
      c.rotation = tipo === 'cruzado' ? Math.PI / 2 : 0;
      c.offset.set(frac(variante * 0.61803398875), frac(variante * 0.41421356237 + 0.3));
      c.needsUpdate = true;
      return c;
    };
    const map = ajusta(original.map);
    const bumpMap = ajusta(original.bumpMap);
    return { ...original, ...(map ? { map } : {}), ...(bumpMap ? { bumpMap } : {}) };
  });
}

/** Libera da GPU/memória todas as texturas procedurais em cache. */
export function descartarTexturasMobiliario(): void {
  for (const t of cacheVeio.values()) {
    t?.map?.dispose();
    t?.bumpMap?.dispose();
  }
  cacheVeio.clear();
  for (const t of cache.values()) {
    t.map?.dispose();
    t.bumpMap?.dispose();
  }
  cache.clear();
}
