/*
 * Última passada da fiação do quadro: dois condutores não ocupam o mesmo espaço, nem na ligação. Só a profundidade muda
 * (o desenho de frente fica como está): cada condutor que entra em outro refaz o seu perfil de profundidade pelo caminho
 * de menor sobreposição (programação dinâmica ao longo dele), com rampas suaves. Só cálculo, puro e determinístico (mm).
 */

import { tetoNasBarras, type BarraNoCaminho } from './quadroFiacaoBarras.ts';

type P3 = [number, number, number];

export interface FioParaSeparar {
  pontos: ReadonlyArray<readonly [number, number, number]>;
  diametro: number;
  /** Cor/função: entre condutores diferentes a sobreposição pesa muito mais. */
  grupo: string;
  terminais: readonly [string, string];
  tronco?: string;
}

const Y_MINIMO = 18;
const Y_MAXIMO = 100;
/** Face do fundo da caixa: passar daqui custa, e só se paga para não encostar em outra cor. */
const FUNDO_DA_CAPA_MM = 95.5;
/** A partir daqui (cabo de entrada) o condutor não sai para trás da caixa. */
const DIAMETRO_GROSSO_MM = 9;
const NIVEL_MM = 1;
const AMOSTRA_MM = 1.25;
/** Um nível por amostra, mudando de um em um: rampa de uns 30°, sem quina. */
const RAMPAS = [-1, 0, 1] as const;
/** Teto de trabalho: um emaranhado sem solução não pode travar a edição. */
const TETO_DE_CUSTOS = 60e6;
/** Encontros por condutor acima dos quais o desenho é um emaranhado sem lugar para separar (um quadro lotado fica em ~900). */
const ENCONTROS_POR_FIO = 9000;
const FOLGA_MM = 0.5;
const CELULA_MM = 8;
const PASSADAS = 30;
const ALISAMENTOS = 2;
/** Quanto a profundidade muda por milímetro ao desviar da frente de uma barra (uns 30°). */
const INCLINACAO_NA_BARRA = 0.6;
/** Junto do terminal comum os condutores têm de se encontrar. */
const JUNTO_DO_TERMINAL_MM = 8;

interface Amostras {
  x: Float64Array;
  z: Float64Array;
  y: Float64Array;
  original: Float64Array;
  s: Float64Array;
}

/** Amostras igualmente espaçadas ao longo do desenho de frente. */
function amostrarFio(pontos: ReadonlyArray<readonly [number, number, number]>): Amostras {
  const ate: number[] = [0];
  for (let i = 1; i < pontos.length; i++) ate.push(ate[i - 1]! + Math.hypot(pontos[i]![0] - pontos[i - 1]![0], pontos[i]![2] - pontos[i - 1]![2]));
  const total = ate[ate.length - 1] ?? 0;
  const n = Math.max(1, Math.round(total / AMOSTRA_MM)) + 1;
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const z = new Float64Array(n);
  const s = new Float64Array(n);
  let i = 0;
  for (let k = 0; k < n; k++) {
    const q = (total * k) / (n - 1);
    while (i + 2 < pontos.length && ate[i + 1]! < q) i++;
    const a = pontos[i]!;
    const b = pontos[i + 1] ?? a;
    const d = (ate[i + 1] ?? total) - ate[i]!;
    const t = d > 1e-9 ? Math.min(1, Math.max(0, (q - ate[i]!) / d)) : 1;
    x[k] = a[0] + (b[0] - a[0]) * t;
    y[k] = a[1] + (b[1] - a[1]) * t;
    z[k] = a[2] + (b[2] - a[2]) * t;
    s[k] = q;
  }
  return { x, y, z, original: Float64Array.from(y), s };
}

const celula = (x: number, z: number): number => (Math.floor(x / CELULA_MM) + 4096) * 8192 + Math.floor(z / CELULA_MM) + 4096;

/** Entrar numa barra alheia pesa mais que encostar em outro condutor, e mais quanto mais fundo. */
const naBarra = (y: number, teto: number): number => (y > teto ? 12 + 0.8 * (y - teto) : 0);

/** Devolve as linhas com a profundidade acertada; quem não encosta em ninguém sai como entrou (a mesma lista). */
export function separarNoEspaco(fios: readonly FioParaSeparar[], barras: readonly BarraNoCaminho[] = [], yMaximo = Y_MAXIMO): Array<ReadonlyArray<readonly [number, number, number]>> {
  const yMax = Math.max(Y_MINIMO, Math.min(Y_MAXIMO, yMaximo));
  const NIVEIS = Math.floor((yMax - Y_MINIMO) / NIVEL_MM) + 1;
  const am = fios.map((f) => amostrarFio(f.pontos));
  const tetos = fios.map((f, i) => tetoNasBarras(barras, f.terminais, am[i]!.x, am[i]!.z));
  // De frente nada muda: quem passa em cada célula é calculado uma vez.
  const grade = new Map<number, number[]>();
  am.forEach((a, i) => {
    for (let k = 0; k < a.x.length; k++) {
      const c = celula(a.x[k]!, a.z[k]!);
      const lista = grade.get(c);
      if (lista) lista.push(i, k);
      else grade.set(c, [i, k]);
    }
  });
  // Para cada amostra, quem está perto de frente: (fio, amostra, distância² no plano, vão exigido, peso).
  let encontros = 0;
  const teto = ENCONTROS_POR_FIO * fios.length;
  const vizinhas = fios.map((f, i) => {
    if (encontros > teto) return [];
    const a = am[i]!;
    const total = a.s[a.s.length - 1] ?? 0;
    return Array.from(a.x, (x, k) => {
      const z = a.z[k]!;
      const out: number[] = [];
      for (let di = -1; di <= 1; di++) {
        for (let dk = -1; dk <= 1; dk++) {
          const lista = grade.get(celula(x + di * CELULA_MM, z + dk * CELULA_MM));
          if (!lista) continue;
          for (let n = 0; n < lista.length; n += 2) {
            const j = lista[n]!;
            const g = fios[j]!;
            if (j === i || (f.tronco !== undefined && f.tronco === g.tronco)) continue;
            const o = lista[n + 1]!;
            const b = am[j]!;
            const vao = (f.diametro + g.diametro) / 2 + FOLGA_MM;
            const h2 = (b.x[o]! - x) ** 2 + (b.z[o]! - z) ** 2;
            if (h2 >= vao * vao) continue;
            if (f.grupo === g.grupo) {
              const comumNoInicio = a.s[k]! < JUNTO_DO_TERMINAL_MM && g.terminais.includes(f.terminais[0]);
              const comumNoFim = total - a.s[k]! < JUNTO_DO_TERMINAL_MM && g.terminais.includes(f.terminais[1]);
              if (comumNoInicio || comumNoFim) continue;
            }
            out.push(j, o, h2, vao, f.grupo === g.grupo ? 1 : 30);
          }
        }
      }
      encontros += out.length / 5;
      return out;
    });
  });
  if (encontros > teto) return fios.map((f) => f.pontos);
  const choqueEm = (i: number, k: number, y: number): number => {
    const v = vizinhas[i]![k]!;
    let soma = naBarra(y, tetos[i]![k]!);
    for (let n = 0; n < v.length; n += 5) {
      const dy = am[v[n]!]!.y[v[n + 1]!]! - y;
      const d2 = v[n + 2]! + dy * dy;
      const vao = v[n + 3]!;
      // O degrau fixo faz encostar de leve custar mais que se afastar da profundidade original.
      if (d2 < vao * vao) soma += v[n + 4]! * (0.25 + (vao - Math.sqrt(d2)) / vao);
    }
    return soma;
  };
  const choqueDoFio = (i: number): number => {
    let soma = 0;
    for (let k = 0; k < am[i]!.y.length; k++) soma += choqueEm(i, k, am[i]!.y[k]!);
    return soma;
  };
  const mexidos = new Set<number>();
  let trabalho = 0;
  const nivelY = (l: number): number => Y_MINIMO + l * NIVEL_MM;
  const refazer = (i: number, firmeza: number): void => {
    const a = am[i]!;
    const n = a.y.length;
    const R = RAMPAS.length;
    const estados = n * NIVEIS * R;
    const custo = new Float64Array(estados).fill(Infinity);
    const de = new Int32Array(estados).fill(-1);
    const local = new Float64Array(NIVEIS);
    trabalho += estados;
    for (let k = 0; k < n; k++) {
      // Sobreposição em cada profundidade: cada vizinho só marca os níveis que alcança.
      local.fill(0);
      const teto = tetos[i]![k]!;
      if (teto < Y_MAXIMO) for (let l = 0; l < NIVEIS; l++) local[l] = naBarra(nivelY(l), teto);
      const v = vizinhas[i]![k]!;
      for (let q = 0; q < v.length; q += 5) {
        const yv = am[v[q]!]!.y[v[q + 1]!]!;
        const vao = v[q + 3]!;
        const alcance = Math.sqrt(vao * vao - v[q + 2]!);
        const fim = Math.min(NIVEIS - 1, Math.floor((yv + alcance - Y_MINIMO) / NIVEL_MM));
        for (let l = Math.max(0, Math.ceil((yv - alcance - Y_MINIMO) / NIVEL_MM)); l <= fim; l++) {
          local[l] = local[l]! + v[q + 4]! * (0.25 + (vao - Math.sqrt(v[q + 2]! + (yv - nivelY(l)) ** 2)) / vao);
        }
      }
      // As pontas não saem do terminal.
      const folga = k === 0 || k === n - 1 ? NIVEL_MM / 2 : Infinity;
      for (let l = 0; l < NIVEIS; l++) {
        const desvio = Math.abs(nivelY(l) - a.original[k]!);
        if (desvio > folga) continue;
        // Cabo grosso de fase é rígido: não é empurrado para além do fundo da caixa (o terra pode correr rente ao fundo).
        if (fios[i]!.diametro >= DIAMETRO_GROSSO_MM && !fios[i]!.grupo.endsWith('|terra') && nivelY(l) > Math.max(a.original[k]!, FUNDO_DA_CAPA_MM + 0.4 - fios[i]!.diametro / 2)) continue;
        // Cabo grosso é rígido: quem sai do lugar é o fino.
        const aqui = firmeza * local[l]! + 0.004 * desvio * (fios[i]!.diametro / 3.4) ** 3
          + 1 * Math.max(0, nivelY(l) + fios[i]!.diametro / 2 - FUNDO_DA_CAPA_MM);
        for (let r = 0; r < R; r++) {
          const estado = (k * NIVEIS + l) * R + r;
          if (k === 0) { custo[estado] = aqui; continue; }
          const m = l - RAMPAS[r]!;
          if (m < 0 || m >= NIVEIS) continue;
          let melhor = Infinity;
          let origem = -1;
          for (let q = Math.max(0, r - 1); q <= Math.min(R - 1, r + 1); q++) {
            const anterior = ((k - 1) * NIVEIS + m) * R + q;
            const t = custo[anterior]! + 0.05 * Math.abs(r - q);
            if (t < melhor) { melhor = t; origem = anterior; }
          }
          if (origem < 0) continue;
          custo[estado] = melhor + aqui + 0.02 * Math.abs(RAMPAS[r]!);
          de[estado] = origem;
        }
      }
    }
    let estado = -1;
    let menor = Infinity;
    for (let q = (n - 1) * NIVEIS * R; q < estados; q++) if (custo[q]! < menor) { menor = custo[q]!; estado = q; }
    if (estado < 0) return;
    for (let k = n - 1; k >= 0 && estado >= 0; k--) {
      a.y[k] = nivelY(Math.floor(estado / R) % NIVEIS);
      estado = de[estado]!;
    }
    // Alisa só o que foi mudado (quina em tubo fino aparece riscada). Feito já, para os outros verem a forma final.
    let mudanca = a.y.map((v, k) => (k === 0 || k === n - 1 ? 0 : v - a.original[k]!));
    for (let volta = 0; volta < ALISAMENTOS; volta++) {
      const antes = mudanca;
      mudanca = antes.map((v, k) => (k === 0 || k === n - 1 ? 0 : (antes[k - 1]! + 2 * v + antes[k + 1]!) / 4));
    }
    a.y = a.original.map((v, k) => v + mudanca[k]!);
    mexidos.add(i);
  };
  // Com barras no vão entre as fileiras (quadro montado pela janela) há encontros sem solução: ver o fim de cada passada.
  const barrasNoVao = barras.some((b) => b.noVao);
  const historico: number[] = [];
  for (let passada = 0; passada < PASSADAS && trabalho < TETO_DE_CUSTOS; passada++) {
    const fila = fios.map((_, i) => [i, choqueDoFio(i)] as const).filter((q) => q[1] > 0).sort((a, b) => b[1] - a[1] || a[0] - b[0]);
    if (fila.length === 0) break;
    // Quatro passadas sem melhorar um décimo: o que sobrou não tem lugar para separar, e insistir só trava a edição.
    const resta = fila.reduce((soma, q) => soma + q[1], 0);
    historico.push(resta);
    if (barrasNoVao && passada >= 4 && resta > 0.9 * historico[passada - 4]!) break;
    // A cada passada o choque pesa mais que o resto: quem não saiu do lugar acaba saindo.
    for (const [i] of fila) if (trabalho < TETO_DE_CUSTOS && choqueDoFio(i) > 0) refazer(i, 1 + passada);
  }
  // Palavra final da barra alheia: quem ainda entraria nela passa à frente, numa rampa suave (as pontas não saem do lugar).
  if (barrasNoVao) am.forEach((a, i) => {
    const limite = tetos[i]!;
    const n = a.y.length;
    if (!a.y.some((v, k) => v > limite[k]! && k > 0 && k < n - 1)) return;
    const rampa = Float64Array.from(limite);
    for (let k = 1; k < n; k++) rampa[k] = Math.min(rampa[k]!, rampa[k - 1]! + INCLINACAO_NA_BARRA * (a.s[k]! - a.s[k - 1]!));
    for (let k = n - 2; k >= 0; k--) rampa[k] = Math.min(rampa[k]!, rampa[k + 1]! + INCLINACAO_NA_BARRA * (a.s[k + 1]! - a.s[k]!));
    for (let k = 1; k < n - 1; k++) a.y[k] = Math.min(a.y[k]!, Math.max(Y_MINIMO, rampa[k]!));
    mexidos.add(i);
  });
  return fios.map((f, i) => {
    if (!mexidos.has(i)) return f.pontos;
    const a = am[i]!;
    const n = a.y.length;
    // Tira o serrilhado dos níveis e os pontos que sobram numa reta.
    const y = a.y;
    const [ini, fim] = [f.pontos[0]!, f.pontos[f.pontos.length - 1]!];
    const out: P3[] = [[ini[0], ini[1], ini[2]]];
    let ancora = 0;
    for (let k = 1; k < n; k++) {
      let reta = k + 1 < n;
      for (let q = ancora + 1; reta && q <= k; q++) {
        const t = (a.s[q]! - a.s[ancora]!) / Math.max(1e-9, a.s[k + 1]! - a.s[ancora]!);
        const erro = Math.hypot(
          a.x[ancora]! + (a.x[k + 1]! - a.x[ancora]!) * t - a.x[q]!,
          y[ancora]! + (y[k + 1]! - y[ancora]!) * t - y[q]!,
          a.z[ancora]! + (a.z[k + 1]! - a.z[ancora]!) * t - a.z[q]!,
        );
        if (erro > 0.08) reta = false;
      }
      if (!reta) { out.push([a.x[k]!, y[k]!, a.z[k]!]); ancora = k; }
    }
    // As pontas exatas do desenho de origem, sem resto de arredondamento.
    out[out.length - 1] = [fim[0], fim[1], fim[2]];
    return out;
  });
}
