import type { Corpo, GeracaoEstofado } from './tiposCorpo.ts';
import type { Familia, Valor } from './tipos.ts';
import { tentar } from './expressao.ts';

/*
 * Estofado congelado (0.2.9): a malha de uma almofada/colchão é gerada aqui, por uma superelipsoide com expoente de
 * "fofo", e guardada em `Corpo.forma` (tipo `malha`). O editor mostra L/P/A esticáveis; o botão "Refazer estofado"
 * chama `refazerEstofado`, que reconstrói a malha com os parâmetros atuais (fofo, costura e segmentos). Nada é
 * recalculado ao vivo: a malha fica congelada no corpo até o botão ser usado.
 */

export interface MalhaEstofada {
  /** Metros, no espaço [0, largura] × [0, profundidade] × [0, altura]. */
  posicoes: number[];
  indices: number[];
  dimensaoBase: [number, number, number];
}

export interface OpcoesEstofado {
  /** Medidas em metros (saída do resolvedor). */
  larguraM: number;
  profundidadeM: number;
  alturaM: number;
  /** 0 = mais reto/quadrado, 1 = mais fofo/redondo. */
  fofo: number;
  segmentos?: number;
  /** Groove de costura no equador (a "costura" do vivo). */
  costura?: boolean;
  /** Planta: 0 = elipse, 1 = retângulo de quinas vivas (padrão 0,8: retângulo de quinas arredondadas). */
  quadrado?: number;
  /** Abaulamento do topo (0 = chato, 1 = muito estufado no centro); padrão cresce com a fofura. */
  coroa?: number;
  /** Travesseiro/almofada de enchimento: retângulo achatado nas bordas, centro estufado, costura fina no perímetro. */
  travesseiro?: boolean;
  /** Pano caído sobre o móvel (lençol): topo levemente abaulado, quina e queda com dobras; `altura` = topo + queda. */
  pano?: boolean;
}

export const MIN_ESTOFADO_M = 0.001;

const limiar = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));

/** `sign(v) · |v|^p` (0 para 0), usado pela superelipsoide. */
function potencia(v: number, p: number): number {
  if (v === 0) return 0;
  return Math.sign(v) * Math.pow(Math.abs(v), p);
}

/**
 * Gera a malha fechada de uma almofada. Determinística, sem aleatoriedade: mesmos valores geram os mesmos arrays.
 * As medidas são congeladas na base (`dimensaoBase`); o motor estica a malha ao mudar L/P/A.
 */
function gerarMalhaTravesseiro(largura: number, profundidade: number, altura: number, fofo: number, n: number): MalhaEstofada {
  const a = 2.6;
  const b = 0.7 - 0.3 * fofo;
  const nx = 2 * Math.max(5, Math.round(n * 0.75));
  const ny = 2 * Math.max(4, Math.round(n * 0.55));
  const hx = (u: number): number => Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u), a)), b);
  const posicoes: number[] = [];
  const indices: number[] = [];
  const id = (i: number, j: number, lado: 0 | 1): number => {
    const borda = i === 0 || j === 0 || i === nx || j === ny;
    // Borda compartilhada entre a face de cima e a de baixo (a costura).
    return lado === 0 || borda ? i * (ny + 1) + j : (nx + 1) * (ny + 1) + (i - 1) * (ny - 1) + (j - 1);
  };
  const topo: number[] = [];
  for (let i = 0; i <= nx; i++) {
    for (let j = 0; j <= ny; j++) {
      const u = (2 * i) / nx - 1;
      const v = (2 * j) / ny - 1;
      // Cantos levemente "puxados" para fora: os pontinhos típicos de um travesseiro.
      const puxa = 1 + 0.035 * Math.pow(Math.abs(u) * Math.abs(v), 3);
      const x = Math.max(-1, Math.min(1, u * puxa));
      const y = Math.max(-1, Math.min(1, v * puxa));
      topo.push(largura / 2 + (largura / 2) * x, profundidade / 2 + (profundidade / 2) * y, altura / 2 + (altura / 2) * (0.16 + 0.84 * hx(u) * hx(v)));
    }
  }
  posicoes.push(...topo);
  for (let i = 1; i < nx; i++) {
    for (let j = 1; j < ny; j++) {
      const k = (i * (ny + 1) + j) * 3;
      posicoes.push(topo[k]!, topo[k + 1]!, altura - topo[k + 2]!);
    }
  }
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      const a0 = id(i, j, 0), a1 = id(i + 1, j, 0), a2 = id(i + 1, j + 1, 0), a3 = id(i, j + 1, 0);
      indices.push(a0, a1, a2, a0, a2, a3);
      const b0 = id(i, j, 1), b1 = id(i + 1, j, 1), b2 = id(i + 1, j + 1, 1), b3 = id(i, j + 1, 1);
      indices.push(b0, b2, b1, b0, b3, b2);
    }
  }
  return { posicoes, indices, dimensaoBase: [largura, profundidade, altura] };
}


/**
 * Pano caído (lençol/cobertura): superfície com espessura de 3 mm que cobre o topo, faz a quina com um raio pequeno e cai
 * pelos lados com dobras (ondas que crescem com a queda), cantos que soltam para fora e barra ondulada. Determinístico.
 * A planta da quina é uma superelipse quase retangular; as medidas do contêiner já incluem a folga das dobras (15 mm).
 */
function gerarMalhaPano(largura: number, profundidade: number, altura: number, fofo: number): MalhaEstofada {
  const folga = 0.015;
  const esp = 0.003;
  const rf = 0.022;
  const a = largura / 2 - folga - rf;
  const b = profundidade / 2 - folga - rf;
  const cx = largura / 2;
  const cy = profundidade / 2;
  const n = 14;
  const N = 288;
  const MT = 14;
  const MF = 6;
  const MW = 30;
  const topo = altura - esp;
  const queda = Math.max(0.01, topo - rf - 0.004);
  const coroa = 0.008 + 0.012 * fofo;
  const amp = 0.006 + 0.008 * fofo;
  // Superelipse amostrada em comprimento de arco uniforme (denso primeiro, depois reamostrado).
  const densos: Array<{ x: number; y: number; t: number }> = [];
  const ND = 4000;
  for (let i = 0; i < ND; i++) {
    const t = (2 * Math.PI * i) / ND;
    const c = Math.cos(t), sn = Math.sin(t);
    densos.push({ x: a * Math.sign(c) * Math.pow(Math.abs(c), 2 / n), y: b * Math.sign(sn) * Math.pow(Math.abs(sn), 2 / n), t });
  }
  const cum: number[] = [0];
  for (let i = 1; i <= ND; i++) {
    const p0 = densos[i - 1]!, p1 = densos[i % ND]!;
    cum.push(cum[i - 1]! + Math.hypot(p1.x - p0.x, p1.y - p0.y));
  }
  const total = cum[ND]!;
  const pe: Array<{ x: number; y: number; nx: number; ny: number; s: number; canto: number }> = [];
  let acum = 0;
  let k = 0;
  for (let i = 0; i < N; i++) {
    const alvo = (total * i) / N;
    while (k + 1 < ND && cum[k + 1]! < alvo) k++;
    const f = (alvo - cum[k]!) / Math.max(1e-12, cum[k + 1]! - cum[k]!);
    const p0 = densos[k]!, p1 = densos[(k + 1) % ND]!;
    const x = p0.x + (p1.x - p0.x) * f;
    const y = p0.y + (p1.y - p0.y) * f;
    const gx = Math.pow(Math.abs(x / a), n - 1) * Math.sign(x) / a;
    const gy = Math.pow(Math.abs(y / b), n - 1) * Math.sign(y) / b;
    const g = Math.hypot(gx, gy) || 1;
    acum = alvo;
    // Peso de canto: 1 na quina, cai rápido ao longo do lado.
    const canto = Math.pow(Math.abs(x / a), 10) * Math.pow(Math.abs(y / b), 10);
    pe.push({ x, y, nx: gx / g, ny: gy / g, s: acum, canto: Math.min(1, canto * 1.6) });
  }
  const perim = total;
  const lambda1 = Math.max(0.05, Math.min(0.15, perim / 24));
  const posicoes: number[] = [];
  const indices: number[] = [];
  // Superfície `lado` (0 = externa, 1 = interna, recuada pela espessura).
  const perfil: Array<{ r: number; fase: number; w: number }> = [];
  for (let j = 0; j <= MT; j++) perfil.push({ r: j / MT, fase: 0, w: -1 });
  for (let j = 1; j <= MF; j++) perfil.push({ r: 1, fase: j / MF, w: -2 });
  for (let j = 1; j <= MW; j++) perfil.push({ r: 1, fase: 1, w: j / MW });
  const linhas = perfil.length;
  const ponto = (i: number, j: number, lado: number): [number, number, number] => {
    const p = pe[i]!;
    const q = perfil[j]!;
    const e = lado === 0 ? 0 : esp;
    const s = p.s;
    if (q.w === -1) {
      const r = q.r;
      const ondaTopo = 0.0012 * Math.sin((2 * Math.PI * s) / (lambda1 * 1.7) + 1.3) * r * r;
      return [cx + p.x * r, cy + p.y * r, topo - coroa * Math.pow(r, 3) + ondaTopo - e];
    }
    if (q.w === -2) {
      const ang = (Math.PI / 2) * q.fase;
      const out = rf * Math.sin(ang) - (lado === 0 ? 0 : e * Math.sin(ang));
      const dz = rf * (1 - Math.cos(ang));
      return [cx + p.x + p.nx * out, cy + p.y + p.ny * out, topo - coroa - dz - (lado === 0 ? 0 : e * Math.cos(ang))];
    }
    const w = q.w;
    const onda = amp * Math.pow(w, 1.15) * (0.65 * Math.sin((2 * Math.PI * s) / lambda1) + 0.35 * Math.sin((2 * Math.PI * s) / (lambda1 * 0.47) + 2.1));
    const flare = 0.011 * p.canto * Math.pow(w, 1.4);
    const out = rf + onda + flare - (lado === 0 ? 0 : e);
    const barra = 0.007 * w * w * (0.5 + 0.5 * Math.sin((2 * Math.PI * s) / (lambda1 * 1.3) + 0.6)) + 0.010 * p.canto * w * w;
    return [cx + p.x + p.nx * out, cy + p.y + p.ny * out, topo - coroa - rf - queda * w + barra];
  };
  // Duas cascas: externa e interna.
  const idx = (lado: number, i: number, j: number): number => lado * N * linhas + i * linhas + j;
  for (let lado = 0; lado < 2; lado++) {
    for (let i = 0; i < N; i++) for (let j = 0; j < linhas; j++) posicoes.push(...ponto(i, j, lado));
  }
  for (let lado = 0; lado < 2; lado++) {
    for (let i = 0; i < N; i++) {
      const k = (i + 1) % N;
      for (let j = 0; j + 1 < linhas; j++) {
        const a0 = idx(lado, i, j), a1 = idx(lado, k, j), a2 = idx(lado, k, j + 1), a3 = idx(lado, i, j + 1);
        if (lado === 0) indices.push(a0, a1, a2, a0, a2, a3);
        else indices.push(a0, a2, a1, a0, a3, a2);
      }
    }
  }
  // Barra: fecha a espessura entre as duas cascas.
  const u = linhas - 1;
  for (let i = 0; i < N; i++) {
    const k = (i + 1) % N;
    const o0 = idx(0, i, u), o1 = idx(0, k, u), n0 = idx(1, i, u), n1 = idx(1, k, u);
    indices.push(o0, n1, o1, o0, n0, n1);
  }
  return { posicoes, indices, dimensaoBase: [largura, profundidade, altura] };
}

export function gerarMalhaEstofado(o: OpcoesEstofado): MalhaEstofada {
  const largura = Math.max(MIN_ESTOFADO_M, Number.isFinite(o.larguraM) ? o.larguraM : 0.5);
  const profundidade = Math.max(MIN_ESTOFADO_M, Number.isFinite(o.profundidadeM) ? o.profundidadeM : 0.5);
  const altura = Math.max(MIN_ESTOFADO_M, Number.isFinite(o.alturaM) ? o.alturaM : 0.1);
  const fofo = limiar(Number.isFinite(o.fofo) ? o.fofo : 0.6, 0, 1);
  const segmentos = Math.round(limiar(Number.isFinite(o.segmentos ?? 16) ? (o.segmentos ?? 16) : 16, 6, 32));
  if (o.pano === true) return gerarMalhaPano(largura, profundidade, altura, fofo);
  if (o.travesseiro === true) return gerarMalhaTravesseiro(largura, profundidade, altura, fofo, segmentos);
  const nLat = segmentos;
  const nLon = Math.min(80, Math.max(8, Math.round(segmentos * 2.5)));
  // `p` arredonda o perfil vertical (almofada de borda reta → travesseiro inflado); `q` é o quanto a planta é retangular.
  const p = 0.24 + 0.56 * fofo;
  const q = 0.12 + 0.88 * (1 - limiar(Number.isFinite(o.quadrado ?? 0.3) ? (o.quadrado ?? 0.8) : 0.8, 0, 1));
  const coroa = limiar(Number.isFinite(o.coroa ?? NaN) ? (o.coroa ?? 0) : 0.06 + 0.3 * fofo, 0, 0.9);
  const a = largura / 2;
  const b = profundidade / 2;
  const c = altura / 2;
  const posicoes: number[] = [];
  const indices: number[] = [];
  const vertice = (lat: number, lon: number): number => {
    const cl = Math.cos(lat);
    const sl = Math.sin(lat);
    let x = potencia(cl, p) * potencia(Math.cos(lon), q);
    let y = potencia(cl, p) * potencia(Math.sin(lon), q);
    let z = potencia(sl, p);
    // Topo abaulado: a face de cima desce de leve rumo às bordas; o fundo fica chato para assentar no móvel.
    if (z > 0) z *= 1 - coroa * Math.min(1, (x * x + y * y) / 2);
    // Costura: uma cava estreita no equador (z = 0), sem fechar a malha.
    if (o.costura === true) {
      const k = 1 - 0.035 * Math.exp(-((z / 0.12) ** 2));
      x *= k;
      y *= k;
    }
    posicoes.push(a + a * x, b + b * y, c + c * z);
    return posicoes.length / 3 - 1;
  };

  // Polos sul e norte (vértices únicos) e anéis intermediários.
  const sul = vertice(-Math.PI / 2, 0);
  const aneis: number[][] = [];
  for (let i = 1; i < nLat; i++) {
    const lat = -Math.PI / 2 + (Math.PI * i) / nLat;
    const anel: number[] = [];
    for (let j = 0; j < nLon; j++) anel.push(vertice(lat, (2 * Math.PI * j) / nLon));
    aneis.push(anel);
  }
  const norte = vertice(Math.PI / 2, 0);

  for (let i = 0; i + 1 < aneis.length; i++) {
    const atual = aneis[i]!;
    const seguinte = aneis[i + 1]!;
    for (let j = 0; j < nLon; j++) {
      const k = (j + 1) % nLon;
      indices.push(atual[j]!, atual[k]!, seguinte[k]!);
      indices.push(atual[j]!, seguinte[k]!, seguinte[j]!);
    }
  }
  const primeiro = aneis[0]!;
  const ultimo = aneis[aneis.length - 1]!;
  for (let j = 0; j < nLon; j++) {
    const k = (j + 1) % nLon;
    indices.push(sul, primeiro[k]!, primeiro[j]!);
    indices.push(norte, ultimo[j]!, ultimo[k]!);
  }
  return { posicoes, indices, dimensaoBase: [largura, profundidade, altura] };
}

/** Monta o corpo de estofado congelado (malha já gerada, receita guardada para "Refazer estofado"). */
export function corpoEstofado(
  id: string,
  nome: string,
  medidas: { largura: string; profundidade: string; altura: string; fofo: string; segmentos?: string; costura?: string; quadrado?: string; coroa?: string; travesseiro?: string; pano?: string },
  iniciais: { larguraM: number; profundidadeM: number; alturaM: number; fofo: number; segmentos?: number; costura?: boolean; quadrado?: number; coroa?: number; travesseiro?: boolean; pano?: boolean },
  extra: Partial<Omit<Corpo, 'id' | 'nome' | 'forma' | 'quadro'>> = {},
): Corpo {
  const malha = gerarMalhaEstofado(iniciais);
  const estofado: GeracaoEstofado = {
    largura: medidas.largura,
    profundidade: medidas.profundidade,
    altura: medidas.altura,
    fofo: medidas.fofo,
    ...(medidas.segmentos === undefined ? {} : { segmentos: medidas.segmentos }),
    ...(medidas.costura === undefined ? {} : { costura: medidas.costura }),
    ...(medidas.quadrado === undefined ? {} : { quadrado: medidas.quadrado }),
    ...(medidas.coroa === undefined ? {} : { coroa: medidas.coroa }),
    ...(medidas.travesseiro === undefined ? {} : { travesseiro: medidas.travesseiro }),
    ...(medidas.pano === undefined ? {} : { pano: medidas.pano }),
  };
  return {
    id,
    nome,
    papel: 'corpo',
    quadro: { origem: ['0', '0', '0'] },
    forma: {
      tipo: 'malha',
      largura: medidas.largura,
      profundidade: medidas.profundidade,
      altura: medidas.altura,
      posicoes: malha.posicoes,
      indices: malha.indices,
      dimensaoBase: malha.dimensaoBase,
      ancoras: { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 1 },
    },
    estofado,
    material: 'mat_estofado',
    ...extra,
  };
}

/** Ambiente dos parâmetros no tipo padrão, com as fórmulas calculadas até estabilizar. Não lança. */
function ambientePadrao(f: Familia): Record<string, Valor> {
  const tipo = f.tipos.find((t) => t.id === f.tipoPadrao);
  const env: Record<string, Valor> = {};
  for (const p of f.parametros) env[p.id] = tipo?.valores[p.id] ?? p.padrao;
  for (let rodada = 0; rodada <= f.parametros.length; rodada++) {
    for (const p of f.parametros) {
      if (p.formula === undefined) continue;
      const r = tentar(p.formula, env);
      if (r.ok) env[p.id] = r.valor;
    }
  }
  return env;
}

function numero(src: string, env: Record<string, Valor>): number | null {
  const r = tentar(src, env);
  if (!r.ok || typeof r.valor !== 'number' || !Number.isFinite(r.valor)) return null;
  return r.valor;
}

function verdadeiro(src: string | undefined, env: Record<string, Valor>): boolean {
  if (src === undefined) return false;
  const r = tentar(src, env);
  if (!r.ok) return false;
  return typeof r.valor === 'string' ? r.valor !== '' : Boolean(r.valor);
}

/**
 * Reconstrói as malhas de todos os corpos com receita de estofado. Devolve `null` ou o motivo da recusa; com recusa,
 * a família fica intacta.
 */
export function refazerEstofado(f: Familia): string | null {
  const corpos = f.corpos;
  if (corpos === undefined) return 'a família não tem corpos';
  const alvos = corpos.filter((c) => c.estofado !== undefined);
  if (alvos.length === 0) return 'não há estofado gerado nesta família';
  const env = ambientePadrao(f);
  const novos: Array<{ corpo: Corpo; estofado: GeracaoEstofado; malha: MalhaEstofada }> = [];
  for (const corpo of alvos) {
    const e = corpo.estofado!;
    const largura = numero(e.largura, env);
    const profundidade = numero(e.profundidade, env);
    const altura = numero(e.altura, env);
    const fofo = numero(e.fofo, env);
    const segmentos = e.segmentos === undefined ? undefined : numero(e.segmentos, env);
    const quadrado = e.quadrado === undefined ? undefined : numero(e.quadrado, env);
    const coroa = e.coroa === undefined ? undefined : numero(e.coroa, env);
    const travesseiro = verdadeiro(e.travesseiro, env);
    const pano = verdadeiro(e.pano, env);
    if (largura === null || profundidade === null || altura === null || fofo === null || (e.segmentos !== undefined && segmentos === null)) {
      return `não foi possível avaliar o estofado do corpo “${corpo.nome}”`;
    }
    const malha = gerarMalhaEstofado({
      larguraM: largura / 1000,
      profundidadeM: profundidade / 1000,
      alturaM: altura / 1000,
      fofo,
      ...(segmentos === null || segmentos === undefined ? {} : { segmentos }),
      ...(quadrado === null || quadrado === undefined ? {} : { quadrado }),
      ...(coroa === null || coroa === undefined ? {} : { coroa }),
      costura: verdadeiro(e.costura, env),
      travesseiro,
      pano,
    });
    novos.push({ corpo, estofado: e, malha });
  }
  for (const { corpo, estofado, malha } of novos) {
    if (corpo.forma.tipo !== 'malha') continue;
    corpo.forma = {
      ...corpo.forma,
      largura: estofado.largura,
      profundidade: estofado.profundidade,
      altura: estofado.altura,
      posicoes: malha.posicoes,
      indices: malha.indices,
      dimensaoBase: malha.dimensaoBase,
    };
  }
  return null;
}
