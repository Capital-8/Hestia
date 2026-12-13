import type { Corpo, GeracaoEstofado } from './tiposCorpo.ts';
import type { Familia, Valor } from './tipos.ts';
import { tentar } from './expressao.ts';
import { gerarCortinaCaida, gerarPanoSobreContorno } from './tecido.ts';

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
  /** Raio das quinas do contorno do pano, em metros (a quina do colchão coberto). */
  panoRaioM?: number;
  /** Folha de cortina pendurada (pano caído com pregas macias): `profundidade` é o dobro da amplitude das pregas mais a margem. */
  cortina?: boolean;
  /** Número de pregas da cortina; padrão 10. */
  pregas?: number;
  /** Semente do padrão das dobras da cortina (folhas diferentes, dobras diferentes). */
  semente?: number;
}

export const MIN_ESTOFADO_M = 0.001;

const limiar = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));

/** `sign(v) · |v|^p` (0 para 0), usado pela superelipsoide. */
function potencia(v: number, p: number): number {
  if (v === 0) return 0;
  return Math.sign(v) * Math.pow(Math.abs(v), p);
}

function gerarMalhaTravesseiro(largura: number, profundidade: number, altura: number, fofo: number, n: number, vivo: boolean): MalhaEstofada {
  // Almofada/travesseiro de enchimento: casca de cima e de baixo (espelhada), unidas por uma faixa estreita de costura no
  // perímetro; o topo é abaulado (coroa) e os cantos "puxam" para dentro, como numa almofada cheia. Com `vivo`, um cordão
  // (vivo) acompanha a costura. Tudo cabe na caixa [0, largura] × [0, profundidade] × [0, altura].
  const nx = 2 * Math.max(6, Math.round(n * 0.8));
  const ny = 2 * Math.max(5, Math.round(n * 0.6));
  const rv = vivo ? Math.min(0.0055, altura * 0.06, largura * 0.05, profundidade * 0.05) : 0;
  const ee = Math.max(0.0015, rv * 0.55);
  const expoente = 0.6 - 0.2 * fofo;
  const hx = (u: number): number => Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u), 2.1)), expoente);
  // Amostras mais densas perto da borda (onde a casca curva mais).
  const amostra = (t: number): number => Math.sin((Math.PI / 2) * t);
  const a = largura / 2 - rv;
  const b = profundidade / 2 - rv;
  const cx = largura / 2;
  const cy = profundidade / 2;
  const mid = altura / 2;
  const meio = altura / 2 - ee;
  const posicoes: number[] = [];
  const indices: number[] = [];
  const idTopo = (i: number, j: number): number => i * (ny + 1) + j;
  for (let i = 0; i <= nx; i++) {
    for (let j = 0; j <= ny; j++) {
      const u = amostra((2 * i) / nx - 1);
      const v = amostra((2 * j) / ny - 1);
      // Cantos puxados para dentro (a almofada "amassa" nos cantos) e levemente em ponta no perímetro.
      const canto = Math.pow(Math.abs(u) * Math.abs(v), 2);
      const k = 1 - 0.05 * canto;
      const z = ee + (meio - 0.0004) * hx(u) * hx(v) * (1 - 0.2 * canto);
      posicoes.push(cx + a * u * k, cy + b * v * k, mid + z);
    }
  }
  const nTopo = (nx + 1) * (ny + 1);
  for (let i = 0; i <= nx; i++) {
    for (let j = 0; j <= ny; j++) {
      const k = idTopo(i, j) * 3;
      posicoes.push(posicoes[k]!, posicoes[k + 1]!, 2 * mid - posicoes[k + 2]!);
    }
  }
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      const a0 = idTopo(i, j), a1 = idTopo(i + 1, j), a2 = idTopo(i + 1, j + 1), a3 = idTopo(i, j + 1);
      indices.push(a0, a1, a2, a0, a2, a3);
      indices.push(nTopo + a0, nTopo + a2, nTopo + a1, nTopo + a0, nTopo + a3, nTopo + a2);
    }
  }
  // Perímetro (sentido anti-horário visto de cima): j = 0 (i crescente), i = nx, j = ny (i decrescente), i = 0.
  const anel: number[] = [];
  for (let i = 0; i < nx; i++) anel.push(idTopo(i, 0));
  for (let j = 0; j < ny; j++) anel.push(idTopo(nx, j));
  for (let i = nx; i > 0; i--) anel.push(idTopo(i, ny));
  for (let j = ny; j > 0; j--) anel.push(idTopo(0, j));
  // Faixa da costura entre a borda de cima e a de baixo.
  for (let k = 0; k < anel.length; k++) {
    const p0 = anel[k]!, p1 = anel[(k + 1) % anel.length]!;
    indices.push(p0, nTopo + p0, nTopo + p1, p0, nTopo + p1, p1);
  }
  if (vivo) {
    // Cordão do vivo: tubo de seção circular por todo o perímetro, centrado na costura e encostado na borda da caixa.
    const seg = 8;
    const base = posicoes.length / 3;
    const centro: Array<[number, number]> = [];
    for (const p of anel) {
      const x = posicoes[p * 3]!, y = posicoes[p * 3 + 1]!;
      const dx = x - cx, dy = y - cy;
      const d = Math.hypot(dx, dy) || 1;
      centro.push([x + (dx / d) * rv * 0.05, y + (dy / d) * rv * 0.05]);
    }
    const r = rv * 0.9;
    for (let k = 0; k < centro.length; k++) {
      const [x, y] = centro[k]!;
      const dx = x - cx, dy = y - cy;
      const d = Math.hypot(dx, dy) || 1;
      for (let s = 0; s < seg; s++) {
        const ang = (2 * Math.PI * s) / seg;
        posicoes.push(x + (dx / d) * r * Math.cos(ang), y + (dy / d) * r * Math.cos(ang), mid + r * Math.sin(ang));
      }
    }
    for (let k = 0; k < centro.length; k++) {
      const k2 = (k + 1) % centro.length;
      for (let s = 0; s < seg; s++) {
        const s2 = (s + 1) % seg;
        const q0 = base + k * seg + s, q1 = base + k2 * seg + s, q2 = base + k2 * seg + s2, q3 = base + k * seg + s2;
        indices.push(q0, q2, q1, q0, q3, q2);
      }
    }
  }
  return { posicoes, indices, dimensaoBase: [largura, profundidade, altura] };
}

export function gerarMalhaEstofado(o: OpcoesEstofado): MalhaEstofada {
  const largura = Math.max(MIN_ESTOFADO_M, Number.isFinite(o.larguraM) ? o.larguraM : 0.5);
  const profundidade = Math.max(MIN_ESTOFADO_M, Number.isFinite(o.profundidadeM) ? o.profundidadeM : 0.5);
  const altura = Math.max(MIN_ESTOFADO_M, Number.isFinite(o.alturaM) ? o.alturaM : 0.1);
  const fofo = limiar(Number.isFinite(o.fofo) ? o.fofo : 0.6, 0, 1);
  const segmentos = Math.round(limiar(Number.isFinite(o.segmentos ?? 16) ? (o.segmentos ?? 16) : 16, 6, 32));
  if (o.cortina === true) return gerarCortinaCaida({ largura, profundidade, altura, pregas: Number.isFinite(o.pregas ?? NaN) ? (o.pregas as number) : 10, semente: o.semente ?? 0 });
  if (o.pano === true) return gerarPanoSobreContorno({ largura, profundidade, altura, fofo, raioCanto: Number.isFinite(o.panoRaioM ?? NaN) ? (o.panoRaioM as number) : 0.04 });
  if (o.travesseiro === true) return gerarMalhaTravesseiro(largura, profundidade, altura, fofo, segmentos, o.costura === true);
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
  medidas: { largura: string; profundidade: string; altura: string; fofo: string; segmentos?: string; costura?: string; quadrado?: string; coroa?: string; travesseiro?: string; pano?: string; panoRaio?: string; cortina?: string; pregas?: string; semente?: string },
  iniciais: { larguraM: number; profundidadeM: number; alturaM: number; fofo: number; segmentos?: number; costura?: boolean; quadrado?: number; coroa?: number; travesseiro?: boolean; pano?: boolean; panoRaioM?: number; cortina?: boolean; pregas?: number; semente?: number },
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
    ...(medidas.panoRaio === undefined ? {} : { panoRaio: medidas.panoRaio }),
    ...(medidas.cortina === undefined ? {} : { cortina: medidas.cortina }),
    ...(medidas.pregas === undefined ? {} : { pregas: medidas.pregas }),
    ...(medidas.semente === undefined ? {} : { semente: medidas.semente }),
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
    const panoRaio = e.panoRaio === undefined ? null : numero(e.panoRaio, env);
    const cortina = verdadeiro(e.cortina, env);
    const pregas = e.pregas === undefined ? null : numero(e.pregas, env);
    const semente = e.semente === undefined ? null : numero(e.semente, env);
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
      cortina,
      ...(pregas === null ? {} : { pregas }),
      ...(semente === null ? {} : { semente }),
      ...(panoRaio === null ? {} : { panoRaioM: panoRaio / 1000 }),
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
