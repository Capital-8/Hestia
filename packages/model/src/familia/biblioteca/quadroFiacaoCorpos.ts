import type { Corpo } from '../tiposCorpo.ts';
import type { Ponto3 } from '../tiposCorpo.ts';
import type { Component, Project } from '../../types.ts';
import { MATERIAL_CONDUTOR_POR_COR } from '../../quadroLigacoes.ts';
import { configuracaoFiacaoDoQuadro, corDoFioQuadro, corEfetivaDoFio, materialDaPonteiraDoFio, materialDoIsolamentoDoFio, normalizarFioQuadro, ponteiraEfetivaDoFio } from '../../quadroFiacao.ts';
import { resultadoFiacaoDoQuadro } from '../../quadroFiacaoVista.ts';
import type { RotaFioFisico } from '../../quadroFiacaoRoteador.ts';
import { MEIA_ALTURA_DO_PENTE_MM, MEIA_FUNDURA_DO_PENTE_MM, type PenteFisico } from '../../quadroFiacaoPente.ts';
import { malhasDasMarcasDaFiacao } from './quadroFiacaoMarcasCorpos.ts';

/*
 * Geometria 3D da fiação física do quadro (ficha elet-quadro-fiacao): cada fio vira um tubo fino de seção circular
 * (diâmetro por seção) com curvas suaves e ponteira (cilindro curto metálico/colorido) nas duas pontas. Os corpos são
 * agrupados/mesclados por cor de isolamento (um corpo por material) e por material de ponteira; o cache é pelo hash do
 * layout, então nada é reconstruído enquanto módulos, barramentos, trilhos e fios não mudam.
 */

export interface DiagnosticoFiacao3d {
  calculos: number;
  acertos: number;
  reset(): void;
}

export const diagnosticoFiacao3d: DiagnosticoFiacao3d = {
  calculos: 0,
  acertos: 0,
  reset(): void {
    this.calculos = 0;
    this.acertos = 0;
  },
};

const CACHE_CORPOS = new Map<string, Corpo[]>();
const TETO_CACHE_CORPOS = 64;
/** Onde a fiação de cada arranjo foi desenhada no 3D (deslocamento local, mm): o destaque sobrepõe no mesmo lugar. */
const BASE_DO_LAYOUT = new Map<string, readonly [number, number, number]>();

interface AcumuladorMalha {
  posicoes: number[];
  indices: number[];
}

const m = (mm: number): number => Math.round(mm * 1000) / 1e6;

type Eco = readonly [number, number, number];

function normalizar(v: Eco): [number, number, number] {
  const n = Math.hypot(v[0], v[1], v[2]);
  return n < 1e-12 ? [1, 0, 0] : [v[0] / n, v[1] / n, v[2] / n];
}

function cruz(a: Eco, b: Eco): [number, number, number] {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function sub(a: Eco, b: Eco): [number, number, number] {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function add(a: Eco, b: Eco, k = 1): [number, number, number] {
  return [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
}

function mul(a: Eco, k: number): [number, number, number] {
  return [a[0] * k, a[1] * k, a[2] * k];
}

/** Com 13 lados o vinco entre faces fica abaixo do ângulo em que o 3D desenha arestas: o fio sai liso. */
const LADOS_DO_TUBO = 13;

/** Gira `v` do mesmo tanto que leva a direção `de` à direção `para` (transporte paralelo, sem torção). */
function transportar(v: Eco, de: Eco, para: Eco): [number, number, number] {
  const eixo = cruz(de, para);
  const c = de[0] * para[0] + de[1] * para[1] + de[2] * para[2];
  if (c < -0.999999) return [v[0], v[1], v[2]];
  const k = (eixo[0] * v[0] + eixo[1] * v[1] + eixo[2] * v[2]) / (1 + c);
  const g = cruz(eixo, v);
  return [v[0] * c + g[0] + eixo[0] * k, v[1] * c + g[1] + eixo[1] * k, v[2] * c + g[2] + eixo[2] * k];
}

/**
 * Adiciona um condutor como um tubo só, de seção constante, ao longo da linha já arredondada. Os anéis são levados de um
 * ponto ao outro por transporte paralelo, então o tubo não torce nem estrangula nas curvas.
 */
function adicionarTubo(
  acc: AcumuladorMalha,
  pontos: ReadonlyArray<readonly [number, number, number]>,
  diametro: number,
  base: readonly [number, number, number],
  lados = LADOS_DO_TUBO,
): void {
  const pts: Array<readonly [number, number, number]> = [];
  for (const p of pontos) {
    const u = pts[pts.length - 1];
    if (!u || Math.hypot(p[0] - u[0], p[1] - u[1], p[2] - u[2]) >= 0.05) pts.push(p);
  }
  if (pts.length < 2) return;
  const raio = Math.max(0.15, diametro / 2);
  const direcoes = pts.slice(1).map((p, i) => normalizar(sub(p, pts[i]!)));
  const baseDe = acc.posicoes.length / 3;
  let tangente = direcoes[0]!;
  let nrm = normalizar(cruz(tangente, Math.abs(tangente[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]));
  for (let i = 0; i < pts.length; i++) {
    const proxima = normalizar(add(direcoes[Math.max(0, i - 1)]!, direcoes[Math.min(direcoes.length - 1, i)]!));
    nrm = normalizar(transportar(nrm, tangente, proxima));
    tangente = proxima;
    const bin = cruz(tangente, nrm);
    const p = pts[i]!;
    for (let s = 0; s < lados; s++) {
      const ang = (s / lados) * Math.PI * 2;
      const dx = Math.cos(ang) * raio;
      const dy = Math.sin(ang) * raio;
      acc.posicoes.push(
        m(p[0] + base[0] + dx * nrm[0] + dy * bin[0]),
        m(p[1] + base[1] + dx * nrm[1] + dy * bin[1]),
        m(p[2] + base[2] + dx * nrm[2] + dy * bin[2]),
      );
    }
  }
  for (let i = 0; i + 1 < pts.length; i++) {
    const r0 = baseDe + i * lados;
    const r1 = baseDe + (i + 1) * lados;
    for (let s = 0; s < lados; s++) {
      const a = r0 + s;
      const b = r0 + ((s + 1) % lados);
      const c = r1 + s;
      const d = r1 + ((s + 1) % lados);
      acc.indices.push(a, c, b, b, c, d);
    }
  }
}

/** Paralelepípedo alinhado aos eixos (mm, sistema local), com as faces para fora. */
function adicionarBloco(acc: AcumuladorMalha, a: readonly [number, number, number], b: readonly [number, number, number], base: readonly [number, number, number]): void {
  const inicio = acc.posicoes.length / 3;
  for (const z of [a[2], b[2]]) for (const y of [a[1], b[1]]) for (const x of [a[0], b[0]]) acc.posicoes.push(m(x + base[0]), m(y + base[1]), m(z + base[2]));
  for (const [p, q, r, s] of [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]] as const) {
    acc.indices.push(inicio + p, inicio + q, inicio + r, inicio + p, inicio + r, inicio + s);
  }
}

const PASSO_DA_LISTRA_MM = 14;
const COMPRIMENTO_DA_LISTRA_MM = 5;

/** Anéis curtos ao longo do condutor, um a cada passo, sem atravessar curva. */
function adicionarListras(acc: AcumuladorMalha, pontos: ReadonlyArray<[number, number, number]>, raio: number, base: readonly [number, number, number]): void {
  let resto = PASSO_DA_LISTRA_MM / 2;
  for (let i = 0; i + 1 < pontos.length; i++) {
    const a = pontos[i]!;
    const d = sub(pontos[i + 1]!, a);
    const comprimento = Math.hypot(d[0], d[1], d[2]);
    if (comprimento < 1e-6) continue;
    const dir = normalizar(d);
    for (; resto <= comprimento; resto += PASSO_DA_LISTRA_MM) {
      const inicio = add(a, dir, resto);
      adicionarCilindro(acc, inicio, add(a, dir, Math.min(comprimento, resto + COMPRIMENTO_DA_LISTRA_MM)), raio, base, LADOS_DO_TUBO);
    }
    resto -= comprimento;
  }
}

/** Barra isolada do pente (na cor da fase) e dentes de cobre até os bornes. */
function adicionarPente(barra: AcumuladorMalha, dentes: AcumuladorMalha, pente: PenteFisico, base: readonly [number, number, number], folga = 0): void {
  const meiaA = MEIA_ALTURA_DO_PENTE_MM + folga;
  const meiaF = MEIA_FUNDURA_DO_PENTE_MM + folga;
  adicionarBloco(barra, [pente.x0 - folga, pente.y - meiaF, pente.z - meiaA], [pente.x1 + folga, pente.y + meiaF, pente.z + meiaA], base);
  for (const q of pente.dentes) {
    adicionarBloco(dentes, [q.x - 1.4 - folga, pente.y - 0.9 - folga, q.z], [q.x + 1.4 + folga, pente.y + 0.9 + folga, pente.z - meiaA], base);
  }
}

/** Adiciona um cilindro curto (ponteira) de `inicio` até `fim` (mm). */
function adicionarCilindro(
  acc: AcumuladorMalha,
  inicio: readonly [number, number, number],
  fim: readonly [number, number, number],
  raioMm: number,
  base: readonly [number, number, number],
  lados = 8,
): void {
  const eixo = sub(fim as [number, number, number], inicio as [number, number, number]);
  const comp = Math.hypot(eixo[0], eixo[1], eixo[2]);
  if (comp < 1e-4) return;
  const t = mul(eixo, 1 / comp);
  const ref: [number, number, number] = Math.abs(t[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const nrm = normalizar(cruz(t, ref));
  const bin = normalizar(cruz(t, nrm));
  const baseDe = acc.posicoes.length / 3;
  const raio = Math.max(0.15, raioMm);
  for (const [p, k] of [[inicio, 0] as const, [fim, 1] as const]) {
    const pc: [number, number, number] = [m(p[0] + base[0]), m(p[1] + base[1]), m(p[2] + base[2])];
    for (let s = 0; s < lados; s++) {
      const ang = (s / lados) * Math.PI * 2;
      const dx = Math.cos(ang) * raio;
      const dy = Math.sin(ang) * raio;
      acc.posicoes.push(
        pc[0] + m(dx * nrm[0] + dy * bin[0]),
        pc[1] + m(dx * nrm[1] + dy * bin[1]),
        pc[2] + m(dx * nrm[2] + dy * bin[2]),
      );
    }
    void k;
  }
  for (let s = 0; s < lados; s++) {
    const a = baseDe + s;
    const b = baseDe + ((s + 1) % lados);
    const c = baseDe + lados + s;
    const d = baseDe + lados + ((s + 1) % lados);
    acc.indices.push(a, c, b, b, c, d);
  }
  // Tampas (discos) para a ponteira não ficar vazada.
  for (const [p, paraFrente] of [[inicio, false] as const, [fim, true] as const]) {
    const pc: [number, number, number] = [m(p[0] + base[0]), m(p[1] + base[1]), m(p[2] + base[2])];
    const centro = acc.posicoes.length / 3;
    acc.posicoes.push(pc[0], pc[1], pc[2]);
    const anel = acc.posicoes.length / 3;
    for (let s = 0; s < lados; s++) {
      const ang = (s / lados) * Math.PI * 2;
      const dx = Math.cos(ang) * raio;
      const dy = Math.sin(ang) * raio;
      acc.posicoes.push(pc[0] + m(dx * nrm[0] + dy * bin[0]), pc[1] + m(dx * nrm[1] + dy * bin[1]), pc[2] + m(dx * nrm[2] + dy * bin[2]));
    }
    for (let s = 0; s < lados; s++) {
      const a = anel + s;
      const b = anel + ((s + 1) % lados);
      if (paraFrente) acc.indices.push(centro, b, a);
      else acc.indices.push(centro, a, b);
    }
  }
}

function corpoDeMalha(id: string, nome: string, material: string, grupo: string, acc: AcumuladorMalha, papel: Corpo['papel'] = 'tubo'): Corpo {
  return {
    id,
    nome,
    papel,
    forma: {
      tipo: 'malha',
      largura: '1000',
      profundidade: '1000',
      altura: '1000',
      posicoes: acc.posicoes,
      indices: acc.indices,
      dimensaoBase: [1, 1, 1],
    },
    quadro: { origem: ['0', '0', '0'] as Ponto3 },
    material,
    grupo,
    detalhe3d: ['medio', 'fino'],
  };
}

function idSeguro(s: string): string {
  return s.replace(/[^a-zA-Z0-9_-]/g, '_');
}

/** Corpos 3D da fiação (tubos agrupados por cor + ponteiras agrupadas por material), com cache pelo hash do layout. */
export function corposDaFiacaoDoQuadro(
  p: Pick<Project, 'componentFamilies'>,
  c: Component,
  base: readonly [number, number, number] = [0, 0, 0],
  marcas: { portas?: Readonly<Record<string, string>>; rotulos?: Readonly<Record<string, string>> } = {},
): Corpo[] {
  const res = resultadoFiacaoDoQuadro(p, c, marcas.portas);
  if (res.fios.length === 0) return [];
  BASE_DO_LAYOUT.delete(res.chaveLayout);
  BASE_DO_LAYOUT.set(res.chaveLayout, base);
  if (BASE_DO_LAYOUT.size > TETO_CACHE_CORPOS) BASE_DO_LAYOUT.delete(BASE_DO_LAYOUT.keys().next().value!);
  const chave = `${res.chaveLayout}|${base[0]},${base[1]},${base[2]}|${JSON.stringify(marcas.rotulos ?? {})}`;
  const guardado = CACHE_CORPOS.get(chave);
  if (guardado) {
    diagnosticoFiacao3d.acertos += 1;
    return guardado.map((corpo) => corpo);
  }
  diagnosticoFiacao3d.calculos += 1;
  const config = configuracaoFiacaoDoQuadro(c);
  const porMaterial = new Map<string, { acc: AcumuladorMalha; qtd: number; cor: string }>();
  const ponteiras = new Map<string, { acc: AcumuladorMalha; qtd: number }>();
  const pegar = <T extends { acc: AcumuladorMalha; qtd: number }>(mapa: Map<string, T>, chave: string, criar: () => T): T => {
    let v = mapa.get(chave);
    if (!v) { v = criar(); mapa.set(chave, v); }
    return v;
  };
  for (let i = 0; i < res.fios.length; i++) {
    const fio = normalizarFioQuadro(res.fios[i]!, i);
    const rota: RotaFioFisico | undefined = res.rotas.get(fio.id);
    if (!rota || rota.semRota || rota.pontos.length < 2) continue;
    const cor = corEfetivaDoFio(fio, config);
    const material = materialDoIsolamentoDoFio(cor);
    const acumulador = pegar(porMaterial, material, () => ({ acc: { posicoes: [], indices: [] }, qtd: 0, cor }));
    adicionarTubo(acumulador.acc, rota.pontos, rota.diametroMm, base);
    acumulador.qtd += 1;
    // O condutor de proteção é verde com anéis amarelos, como no desenho: não se confunde com um fio de uma cor só.
    if (cor === 'verdeAmarelo') {
      const listra = pegar(porMaterial, MATERIAL_CONDUTOR_POR_COR.amarelo, () => ({ acc: { posicoes: [], indices: [] }, qtd: 0, cor: 'amarelo' }));
      adicionarListras(listra.acc, rota.pontos as ReadonlyArray<[number, number, number]>, rota.diametroMm * 0.52, base);
    }
    // Ponteiras nas duas pontas: cilindro curto na direção do primeiro/último trecho.
    const ponteira = ponteiraEfetivaDoFio(fio, config);
    // Um condutor, uma cor de borne a borne: a ponteira acompanha o isolamento, salvo cor escolhida no próprio fio.
    const matP = fio.ponteira?.cor !== undefined ? materialDaPonteiraDoFio(ponteira.cor) : material;
    const accP = pegar(ponteiras, matP, () => ({ acc: { posicoes: [], indices: [] }, qtd: 0 }));
    const p0 = rota.pontos[0]!;
    const p1 = rota.pontos[1]!;
    const pn = rota.pontos[rota.pontos.length - 1]!;
    const pn1 = rota.pontos[rota.pontos.length - 2]!;
    const dirIni = normalizar(sub(p1 as [number, number, number], p0 as [number, number, number]));
    const dirFim = normalizar(sub(pn1 as [number, number, number], pn as [number, number, number]));
    // A ponteira acompanha a bitola desenhada (mal passa do isolamento) e não vai além do trecho reto da ponta.
    // Passa um nada do isolamento: fecha a boca do tubo, que senão aparece oco na ponta.
    const raioPon = rota.diametroMm * 0.52;
    const reto = rota.pontos2d;
    const atePonta = (a: readonly number[], b: readonly number[]): number => Math.min(ponteira.comprimentoMm, rota.raioMinimoMm / 2 + 3, Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!));
    const retoIni = atePonta(reto[0]!, reto[1]!);
    const retoFim = atePonta(reto[reto.length - 1]!, reto[reto.length - 2]!);
    adicionarCilindro(accP.acc, p0 as [number, number, number], add(p0 as [number, number, number], dirIni, retoIni), raioPon, base, LADOS_DO_TUBO);
    adicionarCilindro(accP.acc, pn as [number, number, number], add(pn as [number, number, number], dirFim, retoFim), raioPon, base, LADOS_DO_TUBO);
    accP.qtd += 2;
  }
  const barrasPente = new Map<string, { acc: AcumuladorMalha; qtd: number }>();
  const dentesPente: AcumuladorMalha = { posicoes: [], indices: [] };
  for (const pente of res.pentes) {
    const material = materialDoIsolamentoDoFio(corDoFioQuadro(pente.funcao, config));
    const barra = pegar(barrasPente, material, () => ({ acc: { posicoes: [], indices: [] }, qtd: 0 }));
    adicionarPente(barra.acc, dentesPente, pente, base);
    barra.qtd += 1;
  }
  const corpos: Corpo[] = [];
  for (const [material, dados] of [...barrasPente.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    corpos.push(corpoDeMalha(`qint_pentes_${idSeguro(material)}`, `Barramento pente — ${dados.qtd} barra(s)`, material, `fiacao_pente_${material}`, dados.acc, 'generico'));
  }
  if (dentesPente.indices.length > 0) {
    corpos.push(corpoDeMalha('qint_pentes_dentes', 'Dentes do barramento pente', 'comp_cobre_barramento_pente', 'fiacao_pente_dentes', dentesPente, 'generico'));
  }
  for (const [material, dados] of [...porMaterial.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (dados.acc.indices.length === 0) continue;
    corpos.push(corpoDeMalha(
      `qint_fios_${idSeguro(material)}`,
      `Fiação interna — ${dados.qtd} fio(s) (${dados.cor})`,
      material,
      `fiacao_cor_${dados.cor}`,
      dados.acc,
      'tubo',
    ));
  }
  for (const [material, dados] of [...ponteiras.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (dados.acc.indices.length === 0) continue;
    corpos.push(corpoDeMalha(
      `qint_ponteiras_${idSeguro(material)}`,
      `Ponteiras da fiação — ${dados.qtd} ponteira(s)`,
      material,
      `fiacao_ponteira_${material}`,
      dados.acc,
      'generico',
    ));
  }
  for (const marca of malhasDasMarcasDaFiacao(res, c, marcas.rotulos)) {
    const acc: AcumuladorMalha = { posicoes: [], indices: marca.indices };
    for (let i = 0; i < marca.posicoes.length; i += 3) {
      acc.posicoes.push(m(marca.posicoes[i]! + base[0]), m(marca.posicoes[i + 1]! + base[1]), m(marca.posicoes[i + 2]! + base[2]));
    }
    corpos.push(corpoDeMalha(`qint_marca_${idSeguro(marca.grupo)}_${idSeguro(marca.material)}`, marca.nome, marca.material, marca.grupo, acc, 'generico'));
  }
  CACHE_CORPOS.set(chave, corpos);
  if (CACHE_CORPOS.size > TETO_CACHE_CORPOS) {
    const primeiro = CACHE_CORPOS.keys().next().value;
    if (primeiro !== undefined) CACHE_CORPOS.delete(primeiro);
  }
  return corpos.map((corpo) => corpo);
}

/** Limpa o cache 3D da fiação (testes). */
export function limparCacheFiacao3d(): void {
  CACHE_CORPOS.clear();
}

export interface DestaqueDaFiacao3d {
  /** Deslocamento local (mm) da fiação na instância. */
  base: readonly [number, number, number];
  /** Condutores fora do destaque, um pouco mais grossos, para velar os originais. */
  apagados: { posicoes: number[]; indices: number[] };
  /** Condutores destacados, por cor de isolamento. */
  destacados: Array<{ cor: string; posicoes: number[]; indices: number[] }>;
}

/** Deslocamento local (mm) com que a fiação desse arranjo foi desenhada no 3D, se já foi. */
export function baseDaFiacao3d(chaveLayout: string): readonly [number, number, number] | undefined {
  return BASE_DO_LAYOUT.get(chaveLayout);
}

/**
 * Malhas que se sobrepõem à fiação já desenhada para destacar os condutores escolhidos e velar os demais. Posições em
 * metros no sistema local da família. Usa as rotas em cache: destacar não roteia de novo. `null` se a fiação desse
 * arranjo ainda não foi desenhada no 3D.
 */
export function destaqueDaFiacao3d(
  p: Pick<Project, 'componentFamilies'>,
  c: Component,
  fioIds: ReadonlySet<string>,
  portas: Readonly<Record<string, string>> = {},
): DestaqueDaFiacao3d | null {
  const res = resultadoFiacaoDoQuadro(p, c, portas);
  const base = BASE_DO_LAYOUT.get(res.chaveLayout);
  if (!base || res.fios.length === 0) return null;
  const config = configuracaoFiacaoDoQuadro(c);
  const apagados: AcumuladorMalha = { posicoes: [], indices: [] };
  const porCor = new Map<string, AcumuladorMalha>();
  res.fios.forEach((bruto, i) => {
    const fio = normalizarFioQuadro(bruto, i);
    const rota = res.rotas.get(fio.id);
    if (!rota || rota.semRota || rota.pontos.length < 2) return;
    const escolhido = fioIds.has(fio.id);
    let acc = apagados;
    if (escolhido) {
      const cor = corEfetivaDoFio(fio, config);
      acc = porCor.get(cor) ?? { posicoes: [], indices: [] };
      porCor.set(cor, acc);
    }
    adicionarTubo(acc, rota.pontos, rota.diametroMm + (escolhido ? 1.2 : 0.6), base, escolhido ? 10 : 6);
  });
  for (const pente of res.pentes) {
    const cor = corDoFioQuadro(pente.funcao, config);
    const escolhido = fioIds.has(pente.id);
    let acc = apagados;
    if (escolhido) {
      acc = porCor.get(cor) ?? { posicoes: [], indices: [] };
      porCor.set(cor, acc);
    }
    adicionarPente(acc, acc, pente, base, escolhido ? 0.6 : 0.3);
  }
  return { base, apagados, destacados: [...porCor].map(([cor, acc]) => ({ cor, ...acc })) };
}
