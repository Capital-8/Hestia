import type { Env, Espelho, Matriz, EixoGeometrico } from '@hestia/model';
import { LIMITES_TRANSFORMACAO } from '@hestia/model';
import { identidade, multiplicarMatrizes, reflexao, rotacaoEmEixo, translacao } from './transformacoesMalha.ts';
import type { DeformadorResolvido, TransformacaoResolvida } from './transformacoesTipos.ts';
import type { ErroResolucao } from './pecas.ts';

/*
 * Resolução de DEFORMADORES, MATRIZ e ESPELHO (0.2.9, etapa B). Texto em mm/graus → números em m/rad. Nunca lança: um erro
 * vira `ErroResolucao` com o `onde` do campo e o item fica sem a transformação (ou de fora, quando a contagem falha).
 * A matriz é resolvida numericamente uma vez por peça/corpo; cada cópia recebe a sua `TransformacaoResolvida`.
 */

const GRAUS = Math.PI / 180;

export interface ContextoResolucao {
  env: Env;
  /** Avalia uma fórmula como mm (arredondada a 1 µm) e registra o erro com o `onde`. */
  numero: (src: string, onde: string) => number | null;
}

function m(valor: number): number {
  return Math.round(valor * 1000) / 1e6;
}

export function resolverDeformadores(
  lista: readonly unknown[] | undefined,
  ctx: ContextoResolucao,
  ondeBase: string,
): DeformadorResolvido[] | null {
  if (lista === undefined) return [];
  if (!Array.isArray(lista)) return [];
  const saida: DeformadorResolvido[] = [];
  for (let k = 0; k < lista.length; k++) {
    const d = lista[k];
    if (d === null || typeof d !== 'object') continue;
    const bruto = d as Record<string, unknown>;
    const onde = `${ondeBase}[${k}]`;
    const eixo = bruto.tipo === 'grade' ? undefined : (bruto.eixo as EixoGeometrico | undefined);
    if (eixo !== 'x' && eixo !== 'y' && eixo !== 'z' && bruto.tipo !== 'grade') continue;
    switch (bruto.tipo) {
      case 'curvar': {
        const angulo = ctx.numero(String(bruto.angulo ?? ''), `${onde}.angulo`);
        if (angulo === null) return null;
        const para = bruto.para === 'x' || bruto.para === 'y' || bruto.para === 'z' ? bruto.para : eixo === 'z' ? 'x' : 'z';
        if (para === eixo) return null;
        saida.push({ tipo: 'curvar', eixo: eixo!, para, angulo: angulo * GRAUS });
        break;
      }
      case 'afunilar': {
        const escala = ctx.numero(String(bruto.escala ?? ''), `${onde}.escala`);
        if (escala === null) return null;
        saida.push({ tipo: 'afunilar', eixo: eixo!, escala });
        break;
      }
      case 'torcer': {
        const angulo = ctx.numero(String(bruto.angulo ?? ''), `${onde}.angulo`);
        if (angulo === null) return null;
        saida.push({ tipo: 'torcer', eixo: eixo!, angulo: angulo * GRAUS });
        break;
      }
      case 'inflar': {
        const distancia = ctx.numero(String(bruto.distancia ?? ''), `${onde}.distancia`);
        if (distancia === null) return null;
        saida.push({ tipo: 'inflar', distancia: m(distancia) });
        break;
      }
      case 'grade': {
        const div = Array.isArray(bruto.divisoes) ? bruto.divisoes : ['3', '3', '3'];
        const divisoes: [number, number, number] = [3, 3, 3];
        for (let i = 0; i < 3; i++) {
          const v = ctx.numero(String(div[i] ?? '3'), `${onde}.divisoes[${i}]`);
          if (v === null) return null;
          divisoes[i] = Math.max(2, Math.min(LIMITES_TRANSFORMACAO.divisaoGrade, Math.round(v)));
        }
        const total = divisoes[0] * divisoes[1] * divisoes[2];
        const pontos: number[] = new Array(total * 3).fill(0);
        const listaPontos = Array.isArray(bruto.pontos) ? bruto.pontos : [];
        for (let i = 0; i < Math.min(total, listaPontos.length); i++) {
          const p = listaPontos[i];
          if (!Array.isArray(p)) continue;
          for (let c = 0; c < 3; c++) {
            const v = ctx.numero(String(p[c] ?? '0'), `${onde}.pontos[${i}][${c}]`);
            if (v === null) return null;
            pontos[i * 3 + c] = m(v);
          }
        }
        saida.push({ tipo: 'grade', divisoes, pontos });
        break;
      }
      default:
        break;
    }
  }
  return saida;
}

export interface MatrizResolvida {
  quantidade: number;
  transformacao: (i: number) => TransformacaoResolvida;
}

function ponto3(valores: readonly unknown[], padrao: [number, number, number], ctx: ContextoResolucao, onde: string, sufixo: string[], obrigatorio: boolean): [number, number, number] | null {
  const saida: [number, number, number] = [...padrao];
  for (let i = 0; i < 3; i++) {
    const bruto = valores[i];
    if (bruto === undefined) {
      if (obrigatorio) return null;
      continue;
    }
    const v = ctx.numero(String(bruto), `${onde}.${sufixo[i]}`);
    if (v === null) return null;
    saida[i] = m(v);
  }
  return saida;
}

/** Pontos do caminho da matriz, em metros. */
function pontosDaCurva(valores: readonly unknown[], ctx: ContextoResolucao, onde: string): number[] | null {
  const saida: number[] = [];
  for (let i = 0; i < valores.length; i++) {
    const p = valores[i];
    if (!Array.isArray(p)) return null;
    for (let c = 0; c < 3; c++) {
      const v = ctx.numero(String(p[c] ?? ''), `${onde}[${i}][${c}]`);
      if (v === null) return null;
      saida.push(m(v));
    }
  }
  return saida;
}

/** Comprimento acumulado de uma polilinha (3 números por ponto, m). */
function comprimentosAcumulados(pontos: readonly number[]): number[] {
  const acumulado = [0];
  for (let i = 1; i < pontos.length / 3; i++) {
    const dx = (pontos[i * 3] ?? 0) - (pontos[(i - 1) * 3] ?? 0);
    const dy = (pontos[i * 3 + 1] ?? 0) - (pontos[(i - 1) * 3 + 1] ?? 0);
    const dz = (pontos[i * 3 + 2] ?? 0) - (pontos[(i - 1) * 3 + 2] ?? 0);
    acumulado.push((acumulado[i - 1] ?? 0) + Math.hypot(dx, dy, dz));
  }
  return acumulado;
}

/** Ponto e tangente no comprimento `s` da polilinha. */
function pontoNoComprimento(pontos: readonly number[], acumulado: readonly number[], s: number): { ponto: [number, number, number]; tangente: [number, number, number] } {
  const total = acumulado[acumulado.length - 1] ?? 0;
  const alvo = Math.max(0, Math.min(total, s));
  for (let i = 1; i < acumulado.length; i++) {
    if (alvo > (acumulado[i] ?? 0) + 1e-12) continue;
    const a = acumulado[i - 1] ?? 0;
    const b = acumulado[i] ?? 0;
    const t = b - a < 1e-12 ? 0 : (alvo - a) / (b - a);
    const p0 = [(pontos[(i - 1) * 3] ?? 0), (pontos[(i - 1) * 3 + 1] ?? 0), (pontos[(i - 1) * 3 + 2] ?? 0)] as const;
    const p1 = [(pontos[i * 3] ?? 0), (pontos[i * 3 + 1] ?? 0), (pontos[i * 3 + 2] ?? 0)] as const;
    const ponto: [number, number, number] = [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t, p0[2] + (p1[2] - p0[2]) * t];
    const tangente: [number, number, number] = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
    return { ponto, tangente };
  }
  const n = pontos.length / 3;
  return {
    ponto: [pontos[(n - 1) * 3] ?? 0, pontos[(n - 1) * 3 + 1] ?? 0, pontos[(n - 1) * 3 + 2] ?? 0],
    tangente: [1, 0, 0],
  };
}

export function resolverMatriz(matriz: Matriz, ctx: ContextoResolucao, onde: string): MatrizResolvida | null {
  const q = ctx.numero(String(matriz.quantidade ?? ''), `${onde}.quantidade`);
  if (q === null) return null;
  const quantidade = Math.max(1, Math.min(LIMITES_TRANSFORMACAO.copias, Math.floor(q)));
  if (matriz.tipo === 'linear') {
    const passo = ponto3([...matriz.passo], [0, 0, 0], ctx, onde, ['passo[0]', 'passo[1]', 'passo[2]'], true);
    if (passo === null) return null;
    return { quantidade, transformacao: (i) => ({ matriz: translacao(passo[0] * (i - 1), passo[1] * (i - 1), passo[2] * (i - 1)), espelha: false }) };
  }
  if (matriz.tipo === 'circular') {
    const centro = ponto3([...(matriz.centro ?? [])], [0, 0, 0], ctx, onde, ['centro[0]', 'centro[1]', 'centro[2]'], false);
    if (centro === null) return null;
    const angulo = matriz.angulo === undefined ? 360 : ctx.numero(String(matriz.angulo), `${onde}.angulo`);
    if (angulo === null) return null;
    const passo = (angulo * GRAUS) / quantidade;
    return {
      quantidade,
      transformacao: (i) => ({ matriz: rotacaoEmEixo(matriz.eixo, passo * (i - 1), centro), espelha: false }),
    };
  }
  if (matriz.tipo === 'curva') {
    const pontos = pontosDaCurva(matriz.pontos ?? [], ctx, `${onde}.pontos`);
    if (pontos === null || pontos.length < 6) return null;
    const acumulado = comprimentosAcumulados(pontos);
    const total = acumulado[acumulado.length - 1] ?? 0;
    return {
      quantidade,
      transformacao: (i) => {
        if (quantidade === 1 || total < 1e-9) return { matriz: identidade(), espelha: false };
        const s = (total * (i - 1)) / (quantidade - 1);
        const { ponto, tangente } = pontoNoComprimento(pontos, acumulado, s);
        const t = translacao(ponto[0], ponto[1], ponto[2]);
        if (matriz.alinhar !== true) return { matriz: t, espelha: false };
        const angulo = Math.atan2(tangente[1], tangente[0]);
        return { matriz: multiplicarMatrizes(t, rotacaoEmEixo('z', angulo, [0, 0, 0])), espelha: false };
      },
    };
  }
  return null;
}

export function resolverEspelhoParaCopia(espelho: Espelho, ctx: ContextoResolucao, onde: string): TransformacaoResolvida | null {
  const posicao = espelho.posicao === undefined ? 0 : ctx.numero(String(espelho.posicao), `${onde}.posicao`);
  if (posicao === null) return null;
  return { matriz: reflexao(espelho.eixo, m(posicao)), espelha: true };
}

/** Compõe o espelho com a transformação da matriz (o espelho vem por último, no sistema da família). */
export function comporEspelho(base: TransformacaoResolvida | undefined, espelho: TransformacaoResolvida): TransformacaoResolvida {
  return {
    matriz: base === undefined ? espelho.matriz : multiplicarMatrizes(espelho.matriz, base.matriz),
    espelha: true,
  };
}
