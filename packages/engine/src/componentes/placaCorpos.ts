import { triangulate } from '@hestia/geom';
import {
  CONTEUDOS_PLACA,
  CORES_PLACA,
  facePlaca,
  type ConteudoFace,
  type ConteudoPlaca,
  type Env,
  type Familia,
  type FaceDaPlaca,
  type FormaFace,
  type Lang,
  type ModoFace,
  type MontagemPlaca,
  type TecnologiaFace,
} from '@hestia/model';
import type { CorpoResolvido, FormaCorpoResolvida } from './corposTipos.ts';
import { acumulador, quad, tri, type Acumulador, type P3 } from './placaCorposMalha.ts';
import { paraPoligono, unirPorCorEDegrau } from './placaCorposRelevo.ts';

/*
 * Geometria 3D gerada da face das placas de sinalização (`facePlaca`). A chapa/caixa nominal continua sendo a peça da
 * família; aqui entram as faces coloridas (frente e, quando dupla, também o verso legível) e, na montagem suspensa, as
 * duas hastes até o teto. As formas são polígonos extrudados num relevo mínimo (0,4 mm) e a face fica 0,2 mm à frente da
 * peça, para não z-fightar. Tudo em metros no sistema local da família.
 */

const COR_PARA_MATERIAL: Readonly<Record<string, string>> = {
  [CORES_PLACA.verde]: 'comp_placa_verde',
  [CORES_PLACA.vermelho]: 'comp_placa_vermelho',
  [CORES_PLACA.branco]: 'comp_placa_branco',
  [CORES_PLACA.amarelo]: 'comp_placa_amarelo',
  [CORES_PLACA.preto]: 'comp_placa_preto',
  [CORES_PLACA.claroFotoluminescente]: 'comp_placa_claro_foto',
  [CORES_PLACA.claroIluminada]: 'comp_placa_claro_ilum',
};

const MATERIAL_FUNDO_PADRAO = 'comp_placa_preto';
const MATERIAL_HASTE = 'comp_aco_galv';

const m = (mm: number): number => Math.round(mm * 1000) / 1e6;
const REL_MM = 0.2; // 0,2 mm entre a peça e a face
const TOPO_FORMA_MM = 0.6; // relevo de 0,4 mm nas formas
const DEGRAU_MM = 0.5; // forma desenhada sobre outra de cor diferente sobe um degrau (sem z-fighting)

interface AlvoFace {
  /** Leva (u, v) da face em mm e a altura de relevo (mm) ao ponto local em metros. */
  ponto: (u: number, v: number, relevoMm: number) => P3;
  /** Leva uma direção 2D da face à direção 3D correspondente. */
  direcao: (nu: number, nv: number) => P3;
  normal: P3;
}

interface ContextoPlaca {
  L: number;
  A: number;
  P: number;
  /** Cota local da base da face (mm). */
  zBase: number;
  /** Plano Y local da frente da face (mm); a face fica em y = yFrente − relevo. */
  yFrente: number;
}

function alvoParede(ctx: ContextoPlaca, verso: boolean): AlvoFace {
  if (!verso) {
    return {
      ponto: (u, v, h) => [m(u), m(ctx.yFrente - h), m(ctx.zBase + v)],
      direcao: (nu, nv) => [nu, 0, nv],
      normal: [0, -1, 0],
    };
  }
  return {
    ponto: (u, v, h) => [m(ctx.L - u), m(ctx.P + h), m(ctx.zBase + v)],
    direcao: (nu, nv) => [-nu, 0, nv],
    normal: [0, 1, 0],
  };
}

function alvoBandeira(ctx: ContextoPlaca, verso: boolean): AlvoFace {
  if (!verso) {
    return {
      ponto: (u, v, h) => [-m(ctx.P) / 2 - m(h), -m(u), m(ctx.zBase + v)],
      direcao: (nu, nv) => [0, -nu, nv],
      normal: [-1, 0, 0],
    };
  }
  return {
    ponto: (u, v, h) => [m(ctx.P) / 2 + m(h), m(u - ctx.L), m(ctx.zBase + v)],
    direcao: (nu, nv) => [0, nu, nv],
    normal: [1, 0, 0],
  };
}

function alvoDaFace(montagem: MontagemPlaca, ctx: ContextoPlaca, verso: boolean): AlvoFace {
  return montagem === 'bandeira' ? alvoBandeira(ctx, verso) : alvoParede(ctx, verso);
}

function areaAssinada(pts: readonly [number, number][]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

function acumularForma(acc: Acumulador, forma: FormaFace, alvo: AlvoFace, degrau: number): void {
  const aneis = [forma.pontos, ...(forma.furos ?? [])];
  const { positions, indices } = triangulate(paraPoligono(forma));
  const base = REL_MM;
  const topo = TOPO_FORMA_MM + degrau * DEGRAU_MM;
  const naTela = (i: number, h: number): P3 => alvo.ponto(positions[i * 2] ?? 0, positions[i * 2 + 1] ?? 0, h);
  for (let t = 0; t + 2 < indices.length; t += 3) {
    tri(acc, naTela(indices[t]!, topo), naTela(indices[t + 1]!, topo), naTela(indices[t + 2]!, topo), alvo.normal);
  }
  // Paredes laterais do relevo: externas e dos furos.
  for (let anelIdx = 0; anelIdx < aneis.length; anelIdx++) {
    const anel = aneis[anelIdx]!;
    if (anel.length < 3) continue;
    const orientacao = (areaAssinada(anel) >= 0 ? 1 : -1) * (anelIdx === 0 ? 1 : -1);
    for (let i = 0; i < anel.length; i++) {
      const a = anel[i]!;
      const b = anel[(i + 1) % anel.length]!;
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      if (Math.hypot(dx, dy) < 1e-9) continue;
      const nu = dy * orientacao;
      const nv = -dx * orientacao;
      const normal = alvo.direcao(nu, nv);
      const a0 = alvo.ponto(a[0], a[1], base);
      const b0 = alvo.ponto(b[0], b[1], base);
      const b1 = alvo.ponto(b[0], b[1], topo);
      const a1 = alvo.ponto(a[0], a[1], topo);
      quad(acc, a0, b0, b1, a1, normal);
    }
  }
}

function paralelepipedo(acc: Acumulador, min: P3, max: P3): void {
  const [x0, y0, z0] = min;
  const [x1, y1, z1] = max;
  const p = (x: number, y: number, z: number): P3 => [x, y, z];
  quad(acc, p(x0, y0, z0), p(x1, y0, z0), p(x1, y1, z0), p(x0, y1, z0), [0, 0, -1]);
  quad(acc, p(x0, y0, z1), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1), [0, 0, 1]);
  quad(acc, p(x0, y0, z0), p(x1, y0, z0), p(x1, y0, z1), p(x0, y0, z1), [0, -1, 0]);
  quad(acc, p(x0, y1, z0), p(x1, y1, z0), p(x1, y1, z1), p(x0, y1, z1), [0, 1, 0]);
  quad(acc, p(x0, y0, z0), p(x0, y1, z0), p(x0, y1, z1), p(x0, y0, z1), [-1, 0, 0]);
  quad(acc, p(x1, y0, z0), p(x1, y1, z0), p(x1, y1, z1), p(x1, y0, z1), [1, 0, 0]);
}

function corpoDaMalha(id: string, nome: string, material: string, acc: Acumulador): CorpoResolvido | null {
  if (acc.positions.length < 9 || acc.indices.length < 3) return null;
  const min: P3 = [Infinity, Infinity, Infinity];
  const max: P3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 2 < acc.positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k]!, acc.positions[i + k]!);
      max[k] = Math.max(max[k]!, acc.positions[i + k]!);
    }
  }
  const dimensoes: [number, number, number] = [
    Math.max(max[0] - min[0], 1e-6),
    Math.max(max[1] - min[1], 1e-6),
    Math.max(max[2] - min[2], 1e-6),
  ];
  const forma: FormaCorpoResolvida = {
    tipo: 'malha',
    largura: dimensoes[0],
    profundidade: dimensoes[1],
    altura: dimensoes[2],
    posicoes: acc.positions,
    normais: acc.normals,
    indices: acc.indices,
    dimensaoBase: dimensoes,
    normaisProntas: true,
  };
  return {
    id,
    nome,
    indice: 1,
    papel: 'corpo',
    forma,
    origem: [0, 0, 0],
    rotacao: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    vazio: false,
    material,
    detalhe3d: null,
    vistas: null,
    grupo: null,
  };
}

function lerTexto(env: Env, id: string): string {
  const v = env[id];
  return typeof v === 'string' ? v : '';
}

function lerNumero(env: Env, id: string, padrao: number): number {
  const v = env[id];
  return typeof v === 'number' && Number.isFinite(v) ? v : padrao;
}

export interface OpcoesPlacaCorpos {
  lang?: Lang;
  /** Altura do teto (mm) para as hastes da montagem suspensa; padrão 2800 mm. */
  tetoMm?: number;
}

/** `true` quando a família recebe face de sinalização gerada (placas paramétricas e marcadores do plano de emergência). */
export function ehFamiliaPlacaCorpo(f: Familia): boolean {
  return (
    (f.id.startsWith('fam_inc_placa_') && f.parametros.some((p) => p.id === 'conteudo')) ||
    f.id === 'fam_inc_voce_aqui' ||
    f.id === 'fam_inc_ponto_encontro'
  );
}

/** Teto do cache de geometria 3D das placas (combinações de parâmetros), em entradas. */
export const TETO_CACHE_CORPOS_PLACA = 256;
const cacheCorposPlaca = new Map<string, CorpoResolvido[]>();
let estatisticasCorposPlaca = { hits: 0, misses: 0 };

/** Contadores do cache de geometria 3D das placas (testes e medição). */
export function placaCorposCacheStats(): { hits: number; misses: number; calculos: number; entradas: number; teto: number } {
  return { ...estatisticasCorposPlaca, calculos: estatisticasCorposPlaca.misses, entradas: cacheCorposPlaca.size, teto: TETO_CACHE_CORPOS_PLACA };
}

/** Esvazia o cache de geometria 3D das placas e zera os contadores. */
export function limparCacheCorposPlaca(): void {
  cacheCorposPlaca.clear();
  estatisticasCorposPlaca = { hits: 0, misses: 0 };
}

function buscarNoCachePlaca(chave: string): CorpoResolvido[] | undefined {
  const guardados = cacheCorposPlaca.get(chave);
  if (guardados === undefined) return undefined;
  estatisticasCorposPlaca.hits++;
  cacheCorposPlaca.delete(chave);
  cacheCorposPlaca.set(chave, guardados);
  return guardados;
}

function guardarNoCachePlaca(chave: string, corpos: CorpoResolvido[]): CorpoResolvido[] {
  cacheCorposPlaca.set(chave, corpos);
  if (cacheCorposPlaca.size > TETO_CACHE_CORPOS_PLACA) {
    const maisAntiga = cacheCorposPlaca.keys().next().value;
    if (maisAntiga !== undefined) cacheCorposPlaca.delete(maisAntiga);
  }
  return corpos;
}

interface DadosCorposDaFace {
  conteudo: ConteudoFace;
  modo: ModoFace;
  tecnologia: TecnologiaFace;
  face: FaceDaPlaca;
  montagem: MontagemPlaca;
  L: number;
  A: number;
  P: number;
  zBase: number;
  yFrente: number;
  texto: string;
  texto2: string;
  lang: Lang;
  teto: number;
}

/** Gera a geometria 3D da face (e das hastes da montagem suspensa) já normalizada. */
function montarCorposDaFace(d: DadosCorposDaFace): CorpoResolvido[] {
  const dados = facePlaca({
    conteudo: d.conteudo,
    modo: d.modo,
    ...(d.texto.trim() === '' ? {} : { texto: d.texto }),
    ...(d.texto2.trim() === '' ? {} : { texto2: d.texto2 }),
    lang: d.lang,
    largura: d.L,
    altura: d.A,
    tecnologia: d.tecnologia,
  });

  const ctx: ContextoPlaca = { L: d.L, A: d.A, P: d.P, zBase: d.zBase, yFrente: d.yFrente };
  const acumuladores = new Map<string, Acumulador>();
  const pegar = (material: string): Acumulador => {
    let a = acumuladores.get(material);
    if (!a) {
      a = acumulador();
      acumuladores.set(material, a);
    }
    return a;
  };

  const relevo = unirPorCorEDegrau(dados.formas);
  const lados: Array<{ verso: boolean; id: string }> = [{ verso: false, id: 'frente' }];
  if (d.face === 'dupla') lados.push({ verso: true, id: 'verso' });
  for (const lado of lados) {
    const alvo = alvoDaFace(d.montagem, ctx, lado.verso);
    const materialFundo = COR_PARA_MATERIAL[dados.corFundo] ?? MATERIAL_FUNDO_PADRAO;
    const accFundo = pegar(materialFundo);
    // Fundo da face: quadrilátero inteiro L × A.
    const [p00, p10, p11, p01] = [
      alvo.ponto(0, 0, REL_MM),
      alvo.ponto(d.L, 0, REL_MM),
      alvo.ponto(d.L, d.A, REL_MM),
      alvo.ponto(0, d.A, REL_MM),
    ];
    quad(accFundo, p00, p10, p11, p01, alvo.normal);
    for (const { forma, degrau } of relevo) {
      const material = COR_PARA_MATERIAL[forma.cor] ?? MATERIAL_FUNDO_PADRAO;
      acumularForma(pegar(material), forma, alvo, degrau);
    }
  }

  if (d.montagem === 'suspensa') {
    const topoPlaca = d.zBase + d.A;
    if (d.teto > topoPlaca + 1) {
      const acc = pegar(MATERIAL_HASTE);
      const secoes = [0.22, 0.78];
      const raio = 6; // haste de 12 mm
      const y0 = d.P / 2 - raio;
      const y1 = d.P / 2 + raio;
      for (const fracao of secoes) {
        const cx = d.L * fracao;
        paralelepipedo(acc, [m(cx - raio), m(y0), m(topoPlaca)], [m(cx + raio), m(y1), m(d.teto)]);
      }
    }
  }

  const corpos: CorpoResolvido[] = [];
  for (const [material, acc] of acumuladores) {
    const corpo = corpoDaMalha(`placa_face_${material}`, 'Face da placa', material, acc);
    if (corpo) corpos.push(corpo);
  }
  return corpos;
}

/** Corpos gerados da face para as placas paramétricas e os marcadores do plano de emergência; outras famílias: lista vazia. */
export function corposDaPlaca(f: Familia, env: Env, opcoes: OpcoesPlacaCorpos = {}): CorpoResolvido[] {
  if (!ehFamiliaPlacaCorpo(f)) return [];
  const lang = opcoes.lang ?? 'pt';
  const teto = opcoes.tetoMm ?? 2800;

  if (f.id === 'fam_inc_voce_aqui') {
    const L = Math.max(lerNumero(env, 'L', 600), 1);
    const A = Math.max(lerNumero(env, 'A', 450), 1);
    const P = Math.max(lerNumero(env, 'P', 20), 1);
    const hInst = lerNumero(env, 'hInst', 1300);
    const chave = JSON.stringify(['voce_aqui', L, A, P, hInst, lang]);
    const guardados = buscarNoCachePlaca(chave);
    if (guardados !== undefined) return guardados;
    estatisticasCorposPlaca.misses++;
    // O mapa/ponto da família ficam em y = −2 e −4 mm: a face fica logo à frente deles, na mesma frente da placa.
    const corpos = montarCorposDaFace({
      conteudo: 'voce_aqui',
      modo: 'figura_texto',
      tecnologia: 'fotoluminescente',
      face: 'simples',
      montagem: 'parede',
      L,
      A,
      P,
      zBase: hInst,
      yFrente: -4,
      texto: '',
      texto2: '',
      lang,
      teto,
    });
    return guardarNoCachePlaca(chave, corpos);
  }

  if (f.id === 'fam_inc_ponto_encontro') {
    const L = Math.max(lerNumero(env, 'L', 600), 1);
    const A = Math.max(lerNumero(env, 'A', 600), 1);
    const H = Math.max(lerNumero(env, 'H', 2400), 1);
    const P = Math.max(lerNumero(env, 'P', 20), 1);
    // `yPlaca` é a frente da placa na família atual (na frente do poste); sem ele, a placa antiga, no eixo do poste.
    const yFrente = lerNumero(env, 'yPlaca', L / 2 - P / 2);
    const modo: ModoFace = env.modo === 'figura' ? 'figura' : 'figura_texto';
    const chave = JSON.stringify(['ponto_encontro', L, A, H, P, yFrente, modo, lang]);
    const guardados = buscarNoCachePlaca(chave);
    if (guardados !== undefined) return guardados;
    estatisticasCorposPlaca.misses++;
    // Placa no alto do poste (base em H − A), com a face na frente.
    const corpos = montarCorposDaFace({
      conteudo: 'ponto_encontro',
      modo,
      tecnologia: 'fotoluminescente',
      face: 'simples',
      montagem: 'parede',
      L,
      A,
      P,
      zBase: H - A,
      yFrente,
      texto: '',
      texto2: '',
      lang,
      teto,
    });
    return guardarNoCachePlaca(chave, corpos);
  }

  const conteudoBruto = String(env.conteudo ?? 'saida_direita');
  const conteudo: ConteudoPlaca = (CONTEUDOS_PLACA as readonly string[]).includes(conteudoBruto)
    ? (conteudoBruto as ConteudoPlaca)
    : 'saida_direita';
  const modoBruto = String(env.modo ?? 'figura');
  const modo: ModoFace = modoBruto === 'texto' || modoBruto === 'figura_texto' ? modoBruto : 'figura';
  const tecnologia: TecnologiaFace = env.tecnologia === 'iluminada' ? 'iluminada' : 'fotoluminescente';
  const face: FaceDaPlaca = env.face === 'dupla' ? 'dupla' : 'simples';
  const montagemBruta = String(env.montagem ?? 'parede');
  const montagem: MontagemPlaca = montagemBruta === 'sobre_porta' || montagemBruta === 'bandeira' || montagemBruta === 'suspensa' ? montagemBruta : 'parede';
  const L = Math.max(lerNumero(env, 'L', 300), 1);
  const A = Math.max(lerNumero(env, 'A', 150), 1);
  const P = tecnologia === 'iluminada' ? 60 : 3;
  const hInst = lerNumero(env, 'hInst', 0);
  const texto = lerTexto(env, 'texto');
  const texto2 = lerTexto(env, 'texto2');
  const chave = JSON.stringify([
    conteudo, modo, tecnologia, face, montagem, L, A, P, hInst,
    texto.trim() === '' ? null : texto,
    texto2.trim() === '' ? null : texto2,
    lang, teto,
  ]);
  const guardados = buscarNoCachePlaca(chave);
  if (guardados !== undefined) return guardados;
  estatisticasCorposPlaca.misses++;
  const corpos = montarCorposDaFace({
    conteudo,
    modo,
    tecnologia,
    face,
    montagem,
    L,
    A,
    P,
    zBase: hInst,
    yFrente: 0,
    texto,
    texto2,
    lang,
    teto,
  });
  return guardarNoCachePlaca(chave, corpos);
}
