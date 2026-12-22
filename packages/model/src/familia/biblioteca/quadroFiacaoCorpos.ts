import type { Corpo } from '../tiposCorpo.ts';
import type { Ponto3 } from '../tiposCorpo.ts';
import type { Component, Project } from '../../types.ts';
import { configuracaoFiacaoDoQuadro, corEfetivaDoFio, materialDaPonteiraDoFio, materialDoIsolamentoDoFio, normalizarFioQuadro, ponteiraEfetivaDoFio } from '../../quadroFiacao.ts';
import { resultadoFiacaoDoQuadro } from '../../quadroFiacaoVista.ts';
import type { RotaFioFisico } from '../../quadroFiacaoRoteador.ts';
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

/** Adiciona um tubo de seção circular (lados) ao longo de uma polilinha, com curvas suaves nos cantos. */
function adicionarTubo(
  acc: AcumuladorMalha,
  pontos: ReadonlyArray<readonly [number, number, number]>,
  raios: readonly number[],
  diametroMm: number,
  base: readonly [number, number, number],
  lados = 6,
  passosCurva = 3,
): void {
  if (pontos.length < 2) return;
  const raio = Math.max(0.15, diametroMm / 2);
  // Amostra os cantos com curvas quadráticas tangentes (a rota já traz os raios mínimos).
  const centro: Array<[number, number, number]> = [pontos[0] as [number, number, number]];
  const n = pontos.length;
  for (let i = 1; i < n - 1; i++) {
    const a = pontos[i - 1]!;
    const b = pontos[i]!;
    const c = pontos[i + 1]!;
    const d1 = sub(b, a);
    const d2 = sub(c, b);
    const l1 = Math.hypot(d1[0], d1[1], d1[2]);
    const l2 = Math.hypot(d2[0], d2[1], d2[2]);
    const r = raios[i - 1] ?? 0;
    if (r > 0.01 && l1 > 1e-6 && l2 > 1e-6) {
      const u1 = mul(d1, 1 / l1);
      const u2 = mul(d2, 1 / l2);
      const t = Math.min(r, l1 * 0.45, l2 * 0.45);
      const p0 = sub(b, mul(u1, t));
      const p2 = add(b, u2, t);
      const ante = centro[centro.length - 1]!;
      if (Math.hypot(p0[0] - ante[0], p0[1] - ante[1], p0[2] - ante[2]) > 1e-4) centro.push(p0);
      for (let s = 1; s <= passosCurva; s++) {
        const u = s / passosCurva;
        const a1 = add(mul(p0, (1 - u) * (1 - u)), mul(b, 2 * (1 - u) * u));
        const p = add(a1, mul(p2, u * u));
        centro.push(p);
      }
    } else {
      centro.push(b as [number, number, number]);
    }
  }
  centro.push(pontos[n - 1] as [number, number, number]);
  // Remove pontos repetidos consecutivos.
  const pts: Array<[number, number, number]> = [];
  for (const p of centro) {
    const u = pts[pts.length - 1];
    if (u && Math.hypot(p[0] - u[0], p[1] - u[1], p[2] - u[2]) < 1e-4) continue;
    pts.push(p);
  }
  if (pts.length < 2) return;
  const baseDe = acc.posicoes.length / 3;
  let normalAnterior: [number, number, number] | null = null;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const anterior = pts[Math.max(0, i - 1)]!;
    const proximo = pts[Math.min(pts.length - 1, i + 1)]!;
    const tangente = normalizar(sub(proximo, anterior));
    const ref: [number, number, number] = Math.abs(tangente[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    let nrm = normalizar(cruz(tangente, ref));
    if (normalAnterior) {
      // Mantém o referencial estável (transporte simples).
      const proj = add(normalAnterior, mul(tangente, -(normalAnterior[0] * tangente[0] + normalAnterior[1] * tangente[1] + normalAnterior[2] * tangente[2])));
      if (Math.hypot(proj[0], proj[1], proj[2]) > 1e-5) nrm = normalizar(proj);
    }
    normalAnterior = nrm;
    const bin = normalizar(cruz(tangente, nrm));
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
    // Um tubo por sequência de trechos de mesma espessura.
    const larguraDe = (k: number): number => rota.espessuras?.[k] ?? rota.diametroMm;
    for (let ini = 0; ini + 1 < rota.pontos.length;) {
      let fim = ini + 1;
      while (fim + 1 < rota.pontos.length && Math.abs(larguraDe(fim) - larguraDe(ini)) < 0.05) fim += 1;
      adicionarTubo(acumulador.acc, rota.pontos.slice(ini, fim + 1), rota.raios.slice(ini, fim - 1), larguraDe(ini), base, 6, 3);
      ini = fim;
    }
    acumulador.qtd += 1;
    // Ponteiras nas duas pontas: cilindro curto na direção do primeiro/último trecho.
    const ponteira = ponteiraEfetivaDoFio(fio, config);
    const matP = materialDaPonteiraDoFio(ponteira.cor);
    const accP = pegar(ponteiras, matP, () => ({ acc: { posicoes: [], indices: [] }, qtd: 0 }));
    const p0 = rota.pontos[0]!;
    const p1 = rota.pontos[1]!;
    const pn = rota.pontos[rota.pontos.length - 1]!;
    const pn1 = rota.pontos[rota.pontos.length - 2]!;
    const dirIni = normalizar(sub(p1 as [number, number, number], p0 as [number, number, number]));
    const dirFim = normalizar(sub(pn1 as [number, number, number], pn as [number, number, number]));
    // A ponteira não engorda além das raias vizinhas nem passa do primeiro trecho.
    const raioPon = Math.min(ponteira.diametroMm / 2, Math.min(larguraDe(0), larguraDe(rota.pontos.length - 2)) * 0.65);
    const atePonta = (a: readonly number[], b: readonly number[]): number => Math.min(ponteira.comprimentoMm, Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!));
    adicionarCilindro(accP.acc, p0 as [number, number, number], add(p0 as [number, number, number], dirIni, atePonta(p0, p1)), raioPon, base, 8);
    adicionarCilindro(accP.acc, pn as [number, number, number], add(pn as [number, number, number], dirFim, atePonta(pn, pn1)), raioPon, base, 8);
    accP.qtd += 2;
  }
  const corpos: Corpo[] = [];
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
