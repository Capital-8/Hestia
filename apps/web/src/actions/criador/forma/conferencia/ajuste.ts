/**
 * Ajuste automático: leva o contorno e as partes do modelo para cima do traçado das fotos, sem rodada da IA. A cada
 * passo casa cada ponto traçado com a borda do modelo, resolve o campo suave que mais aproxima (mínimos quadrados com
 * freio) e só aceita se o erro medido cair: o resultado nunca é pior que o início. A câmera de cada foto é reacertada no
 * meio, para forma e câmera não compensarem uma à outra (as medidas de fora ficam fixas).
 */

import type { V2, V3 } from '../linear.ts';
import type { Achada } from './camera.ts';
import { deformar, influencias, PARAMETROS, resolver, suavizar, type Caixa } from './campo.ts';
import type { EntradaFoto } from './foto.ts';
import { conferirGeometria } from './geometria.ts';
import { rasterizar } from './mascara.ts';
import { bordas, descartes, maisPerto, medir, preparar, reduzir, type ErroFoto, type Foto, type Medicao } from './ajusteMedida.ts';
import { caixaDe, type CorpoVisto } from './tipos.ts';

export interface Opcoes {
  /** Corpos que não saem do lugar. */
  fixos?: readonly string[];
  /** Quanto um ponto de controle pode andar (mm). */
  limiteMm?: number;
  /** Só salvaguarda: o número de passos é fixo, para o resultado se repetir. */
  tempoMs?: number;
  progresso?: (fracao: number, erroMm: number) => void;
  cancelado?: () => boolean;
}

export interface Ajustado {
  corpos: CorpoVisto[];
  antes: ErroFoto[];
  depois: ErroFoto[];
  cameras: Map<string, Achada>;
  naoUsadas: { foto: string; motivo: string }[];
  passos: number;
  ms: number;
  cancelado: boolean;
  naoConseguiu: string[];
}

const PASSOS = 10;
/** Voltas seguidas sem passo aceito antes de desistir. */
const PACIENCIA = 3;

function normalDe(linha: readonly V2[], i: number, fechada: boolean): V2 {
  const n = linha.length;
  const [a, b] = fechada ? [linha[(i + n - 1) % n]!, linha[(i + 1) % n]!] : [linha[Math.max(0, i - 1)]!, linha[Math.min(n - 1, i + 1)]!];
  const h = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[1] - a[1]) / h, (a[0] - b[0]) / h];
}

/** Acrescenta ao sistema normal as equações de uma foto. */
function equacoes(corpos: readonly CorpoVisto[], rigidos: readonly boolean[], fixos: readonly boolean[], foto: Foto, caixa: Caixa, A: Float64Array, g: Float64Array, vale: number): void {
  const vista = reduzir(foto.vista, foto.f);
  const q = rasterizar(corpos, vista, true);
  const b = bordas(q, foto);
  const centros = corpos.map((c) => {
    const { min, max } = caixaDe(c.malha.p);
    return [0, 1, 2].map((d) => (min[d]! + max[d]!) / 2) as V3;
  });
  /** O ponto do móvel que o pixel mostra: no triângulo dele, pelas coordenadas baricêntricas na tela. */
  const ponto = (p: V2): [number, V3] | null => {
    const em = p[1] * q.largura + p[0];
    const i = q.dono[em]!;
    const v = corpos[i]!.malha.t[q.face![em]!]!.map((k) => corpos[i]!.malha.p[k]!) as [V3, V3, V3];
    const [a, b, c] = v.map((x) => vista.projetar(x)!) as [V2, V2, V2];
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (!area) return null;
    const u = ((b[0] - p[0]) * (c[1] - p[1]) - (b[1] - p[1]) * (c[0] - p[0])) / area;
    const w = ((c[0] - p[0]) * (a[1] - p[1]) - (c[1] - p[1]) * (a[0] - p[0])) / area;
    return [i, [0, 1, 2].map((d) => u * v[0][d]! + w * v[1][d]! + (1 - u - w) * v[2][d]!) as V3];
  };
  const linha = new Float64Array(PARAMETROS);
  const juntar = (px: V2, alvo: V2, n: V2, peso: number): void => {
    const achado = ponto(px);
    if (!achado || fixos[achado[0]]) return;
    const [i, X] = achado;
    const s = vista.projetar(X)!;
    const J = [0, 1, 2].map((d) => {
      const Y: V3 = [...X];
      Y[d] = Y[d]! + 1;
      const t = vista.projetar(Y)!;
      return n[0] * (t[0] - s[0]) + n[1] * (t[1] - s[1]);
    });
    const r = n[0] * (alvo[0] - px[0]) + n[1] * (alvo[1] - px[1]);
    linha.fill(0);
    const usados: number[] = [];
    // Corpo rígido (roda, pé, peça paramétrica) só anda inteiro: vale o campo no centro dele.
    for (const [k, eixo, w] of influencias(rigidos[i] ? centros[i]! : X, caixa)) {
      const v = w * J[eixo]!;
      if (Math.abs(v) < 1e-9) continue;
      if (linha[k] === 0) usados.push(k);
      linha[k] = linha[k]! + v;
    }
    const escala = (vale * peso) / (foto.dim * foto.dim);
    for (const a of usados) {
      g[a] = g[a]! + escala * linha[a]! * r;
      for (const c of usados) A[a * PARAMETROS + c] = A[a * PARAMETROS + c]! + escala * linha[a]! * linha[c]!;
    }
  };
  /** Pares nos dois sentidos entre uma linha traçada e a borda do modelo. */
  const casar = (alvo: readonly V2[], borda: readonly V2[], fechada: boolean, peso: number, volta: boolean): void => {
    if (borda.length < 8) return;
    const longe = foto.dim * 0.1;
    alvo.forEach((p, i) => {
      const m = maisPerto(p, borda);
      if (m.d < longe) juntar(borda[m.i]!, p, normalDe(alvo, i, fechada), peso / alvo.length);
    });
    if (!volta) return;
    const poucos = borda.filter((_, i) => i % Math.max(1, Math.floor(borda.length / 200)) === 0);
    for (const px of poucos) {
      const m = maisPerto(px, alvo);
      if (m.d < longe) juntar(px, alvo[m.i]!, normalDe(alvo, m.i, fechada), peso / poucos.length);
    }
  };
  casar(foto.alvo, b.fora, true, 1, true);
  foto.partes.forEach((p, k) => casar(p.linha, b.partes[k]!, p.fechada, 0.5 / Math.max(1, foto.partes.length), false));
}

function aplicar(corpos: readonly CorpoVisto[], rigidos: readonly boolean[], fixos: readonly boolean[], caixa: Caixa, q: readonly number[]): CorpoVisto[] {
  const grupos = corpos.map((c, i) => {
    if (fixos[i] || rigidos[i]) {
      const { min, max } = caixaDe(c.malha.p);
      return [[0, 1, 2].map((d) => (min[d]! + max[d]!) / 2) as V3, min, max];
    }
    return c.malha.p;
  });
  // Os pontos dos frisos entram na mesma conta, uma vez só: a volta à caixa vale para todos.
  const comFriso = corpos.flatMap((c, i) => (c.friso && !fixos[i] && !rigidos[i] ? [i] : []));
  const movidos = deformar([...grupos, ...comFriso.map((i) => corpos[i]!.friso!.pontos)], caixa, q);
  return corpos.map((c, i) => {
    if (fixos[i]) return c;
    if (rigidos[i]) {
      const d = [0, 1, 2].map((k) => movidos[i]![0]![k]! - grupos[i]![0]![k]!) as V3;
      return { ...c, malha: { p: c.malha.p.map((p) => [p[0] + d[0], p[1] + d[1], p[2] + d[2]] as V3), t: c.malha.t } };
    }
    const friso = c.friso && { ...c.friso, pontos: movidos[grupos.length + comFriso.indexOf(i)]! };
    return { ...c, malha: { p: movidos[i]!, t: c.malha.t }, ...(friso ? { friso } : {}) };
  });
}

const soma = (l: readonly Medicao[]): number => l.reduce((s, m) => s + m.valor, 0) / l.length;

/** Nenhuma foto pode piorar: cerca de 1 mm no médio e sem criar trecho longe. */
const nenhumaPiora = (agora: readonly Medicao[], inicio: readonly Medicao[]): boolean => agora.every((m, i) => m.medio <= inicio[i]!.medio + 1 && m.p95 <= inicio[i]!.p95 + 8);

const somaMedia = (l: readonly Medicao[]): number => l.reduce((s, m) => s + m.medio, 0);

/** Dois frisos que já chegavam perto um do outro são uma emenda que se encontra: cruzar um pouco não é defeito novo. */
function jaSeEncontravam(corpos: readonly CorpoVisto[], par: string): boolean {
  const [a, b] = par.split(' × ').map((id) => corpos.find((c) => c.id === id)?.friso);
  if (!a || !b) return false;
  const perto = 3 * Math.max(a.diametro, b.diametro);
  const denso = (p: V3[]): V3[] => p.flatMap((q, i) => Array.from({ length: 8 }, (_, k) => q.map((v, d) => v + ((p[(i + 1) % p.length]![d]! - v) * k) / 8) as V3));
  const outro = denso(b.pontos);
  return denso(a.pontos).some((p) => outro.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < perto));
}

const defeitosDe = (corpos: readonly CorpoVisto[]): Set<string> => new Set(conferirGeometria(corpos).map((d) => `${d.tipo}|${d.corpo ?? ''}`));

export async function ajustar(corpos: readonly CorpoVisto[], entradas: readonly EntradaFoto[], opcoes: Opcoes = {}): Promise<Ajustado> {
  const comeco = Date.now();
  const tempo = opcoes.tempoMs ?? 40_000;
  const solidos = corpos.filter((c) => !c.friso);
  const todos = caixaDe(solidos.flatMap((c) => Object.values(caixaDe(c.malha.p))));
  const caixa: Caixa = { min: todos.min, max: todos.max };
  const centro = [0, 1, 2].map((d) => (caixa.min[d]! + caixa.max[d]!) / 2) as V3;
  const limite = opcoes.limiteMm ?? 0.08 * Math.max(...[0, 1, 2].map((d) => caixa.max[d]! - caixa.min[d]!));
  const rigidos = corpos.map((c) => c.forma !== 'malha' && !c.friso);
  const fixos = corpos.map((c) => (opcoes.fixos ?? []).includes(c.id));
  const preparadas = entradas.flatMap((e) => preparar(corpos, e, centro) ?? []);
  const primeiras = preparadas.map((f) => medir(corpos, f));
  const motivos = descartes(preparadas, primeiras);
  const naoUsadas = motivos.flatMap((motivo, i) => (motivo ? [{ foto: preparadas[i]!.entrada.nome, motivo }] : []));
  let fotos: Foto[] = preparadas.filter((_, i) => !motivos[i]);
  const inicio = primeiras.filter((_, i) => !motivos[i]);
  const cameras = new Map(preparadas.map((f) => [f.entrada.nome, f.achada]));
  const naoConseguiu: string[] = [];
  const antes = primeiras.map((m) => m.erro);
  const original = (motivo: string, passos: number, cancelado: boolean): Ajustado => ({ corpos: [...corpos], antes, depois: antes, cameras, naoUsadas, passos, ms: Date.now() - comeco, cancelado, naoConseguiu: [...naoConseguiu, motivo] });
  if (fotos.length === 0) return original(preparadas.length ? 'nenhuma foto serve de régua' : 'nenhuma foto com contorno traçado ("silhueta")', 0, false);

  let q = new Array<number>(PARAMETROS).fill(0);
  let atual: CorpoVisto[] = [...corpos];
  let medidas = inicio;
  let freio = 0.02;
  let [passos, cancelado] = [0, false];
  // Foto que um passo pioraria passa a pesar mais nas equações seguintes.
  const pesos = fotos.map(() => 1);
  let paradas = 0;
  for (let volta = 0; volta < PASSOS && Date.now() - comeco < tempo; volta++) {
    await new Promise((r) => setTimeout(r, 0));
    if (opcoes.cancelado?.()) {
      cancelado = true;
      break;
    }
    const A = new Float64Array(PARAMETROS * PARAMETROS);
    const g = new Float64Array(PARAMETROS);
    fotos.forEach((foto, i) => equacoes(atual, rigidos, fixos, foto, caixa, A, g, pesos[i]!));
    let media = 0;
    for (let i = 0; i < PARAMETROS; i++) media += A[i * PARAMETROS + i]! / PARAMETROS;
    const lambda = freio * Math.max(media, 1e-12);
    // Freio no total andado, não só no passo: o que a foto não vê fica onde estava.
    for (let i = 0; i < PARAMETROS; i++) {
      A[i * PARAMETROS + i] = A[i * PARAMETROS + i]! + lambda;
      g[i] = g[i]! - lambda * 0.2 * q[i]!;
    }
    suavizar(A, g, q, media);
    const passo = resolver(A, g, PARAMETROS);
    let [aceito, ganho] = [false, 0];
    for (const parte of [1, 0.4]) {
      const novo = q.map((v, i) => Math.max(-limite, Math.min(limite, v + parte * passo[i]!)));
      const tentativa = aplicar(corpos, rigidos, fixos, caixa, novo);
      const m = fotos.map((f) => medir(tentativa, f));
      if (soma(m) < soma(medidas) * 0.997 && nenhumaPiora(m, inicio)) {
        ganho = 1 - soma(m) / soma(medidas);
        [q, atual, medidas, aceito] = [novo, tentativa, m, true];
        break;
      }
    }
    if (!aceito) {
      const m = fotos.map((f) => medir(aplicar(corpos, rigidos, fixos, caixa, q.map((v, i) => Math.max(-limite, Math.min(limite, v + 0.5 * passo[i]!)))), f));
      m.forEach((x, i) => (pesos[i] = x.medio > inicio[i]!.medio + 1 || x.p95 > inicio[i]!.p95 + 8 ? pesos[i]! * 3 : pesos[i]!));
    }
    // Ganho por passo já desprezível: parar.
    if (aceito && ganho < 0.01 && ++paradas >= PACIENCIA) break;
    if (aceito) {
      passos++;
      freio = Math.max(0.002, freio * 0.6);
    } else if (++paradas >= PACIENCIA) break;
    else freio *= 6;
    if (aceito && ganho >= 0.01) paradas = 0;
    opcoes.progresso?.((volta + 1) / PASSOS, somaMedia(medidas) / medidas.length);
    // No meio do caminho, a câmera se acerta de novo com a forma melhorada.
    if (passos === 4 && aceito) {
      fotos = fotos.map((f, i) => {
        if (!f.entrada.camera) return f;
        const partes = f.entrada.partes.map((p) => ({ ...p, corpos: p.corpos.map((c) => atual[corpos.indexOf(c)]!) }));
        const nova = preparar(atual, { ...f.entrada, partes, inicio: { ajuste: f.achada.ajuste, residuo: 0 } }, centro)!;
        const m = medir(atual, { ...nova, soltas: f.soltas });
        if (m.valor >= medidas[i]!.valor || m.medio > medidas[i]!.medio) return f;
        medidas = medidas.map((v, j) => (j === i ? m : v));
        return { ...nova, soltas: f.soltas };
      });
    }
  }

  // Ajuste que cria defeito de forma (bico, assimetria, friso solto) ou piora uma foto recua até não fazer isso.
  const jaTinha = defeitosDe(corpos);
  const serve = (c: CorpoVisto[]): boolean => {
    if (!nenhumaPiora(fotos.map((f) => medir(c, f)), inicio)) return false;
    const novos = [...defeitosDe(c)].filter((d) => !jaTinha.has(d) && !(d.startsWith('frisos cruzados|') && jaSeEncontravam(corpos, d.split('|')[1]!)));
    return novos.length === 0;
  };
  let escolhido: CorpoVisto[] | null = null;
  for (const parte of [1, 0.75, 0.5, 0.25]) {
    const tentativa = parte === 1 ? atual : aplicar(corpos, rigidos, fixos, caixa, q.map((v) => v * parte));
    if (passos > 0 && serve(tentativa)) {
      escolhido = tentativa;
      break;
    }
  }
  const finais = escolhido && fotos.map((f) => medir(escolhido, f));
  if (!escolhido || !finais || somaMedia(finais) >= somaMedia(inicio)) return original('nenhum ajuste de forma melhorou as fotos sem piorar alguma ou criar defeito: o móvel ficou como estava', passos, cancelado);
  if (rigidos.some(Boolean)) naoConseguiu.push('peças paramétricas, rodas e pés só mudam de lugar, não de forma');
  if (q.some((v) => Math.abs(v) >= limite - 1e-6)) naoConseguiu.push(`algum ponto bateu no limite de ${Math.round(limite)} mm: a diferença ali é maior que o ajuste fino (refaça o contorno do corpo)`);
  for (const f of fotos) cameras.set(f.entrada.nome, f.achada);
  const depois = preparadas.map((p, i) => medir(escolhido, fotos.find((f) => f.entrada.nome === p.entrada.nome) ?? preparadas[i]!).erro);
  return { corpos: escolhido, antes, depois, cameras, naoUsadas, passos, ms: Date.now() - comeco, cancelado, naoConseguiu };
}
