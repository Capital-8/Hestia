import type { CampoExpressao } from './validarCampos.ts';
import { comoArray, criarProblema, ehObjeto, texto } from './validarComum.ts';
import type { Problema } from './validar.ts';
import { LIMITES_TRANSFORMACAO, TIPOS_DEFORMADOR, TIPOS_MATRIZ } from './transformacoes.ts';
import type { Familia } from './tipos.ts';

/*
 * Validação estrutural e fórmulas dos DEFORMADORES, da MATRIZ e do ESPELHO (0.2.9, etapa B). Vale para peças e corpos, que
 * compartilham os mesmos campos opcionais. Não avalia geometria: a resolução é quem aplica e recusa o que não fecha.
 * `matriz` e `repetir` são alternativas — as duas juntas são recusadas para não duplicar cópias sem o usuário saber.
 */

const EIXOS = new Set(['x', 'y', 'z']);

function eixoValido(v: unknown): v is 'x' | 'y' | 'z' {
  return typeof v === 'string' && EIXOS.has(v);
}

function triplo(v: unknown): v is [unknown, unknown, unknown] {
  return Array.isArray(v) && v.length === 3;
}

/** Texto de fórmula obrigatório (a compilação e as referências ficam em `validarExpressoes`). */
function formula(v: unknown, onde: string, out: Problema[]): void {
  if (typeof v !== 'string' || v.trim() === '') out.push(criarProblema('tipo', 'fórmula de texto obrigatória', onde));
}

/**
 * Campos de expressão das transformações, na mesma forma de `listarCamposDeExpressao`. `permiteIN` vale só para os
 * DEFORMADORES: com matriz, cada cópia recebe `i`/`n`. A matriz e o espelho são resolvidos antes das cópias e por isso
 * nunca aceitam `i`/`n`.
 */
export function camposDeTransformacoes(item: unknown, base: string, permiteIN: boolean): CampoExpressao[] {
  if (!ehObjeto(item)) return [];
  const out: CampoExpressao[] = [];
  const add = (onde: string, valor: unknown, obrigatorio: boolean, IN: boolean): void => {
    out.push({ onde, valor, obrigatorio, permiteIN: IN });
  };

  comoArray<unknown>(item.deformar).forEach((d, k) => {
    if (!ehObjeto(d)) return;
    const onde = `${base}.deformar[${k}]`;
    switch (d.tipo) {
      case 'curvar':
      case 'torcer':
        add(`${onde}.angulo`, d.angulo, true, permiteIN);
        break;
      case 'afunilar':
        add(`${onde}.escala`, d.escala, true, permiteIN);
        break;
      case 'inflar':
        add(`${onde}.distancia`, d.distancia, true, permiteIN);
        break;
      case 'grade': {
        const div = comoArray<unknown>(d.divisoes);
        for (let j = 0; j < 3; j++) if (div[j] !== undefined) add(`${onde}.divisoes[${j}]`, div[j], false, permiteIN);
        comoArray<unknown>(d.pontos).forEach((p, j) => {
          const t = comoArray<unknown>(p);
          for (let c = 0; c < 3; c++) add(`${onde}.pontos[${j}][${c}]`, t[c], true, permiteIN);
        });
        break;
      }
      default:
        break;
    }
  });

  // A matriz e o espelho são resolvidos UMA vez, antes das cópias: `i`/`n` não existem nos campos deles.
  const m = item.matriz;
  if (ehObjeto(m)) {
    const onde = `${base}.matriz`;
    add(`${onde}.quantidade`, m.quantidade, true, false);
    switch (m.tipo) {
      case 'linear': {
        const passo = comoArray<unknown>(m.passo);
        for (let i = 0; i < 3; i++) add(`${onde}.passo[${i}]`, passo[i], true, false);
        break;
      }
      case 'circular': {
        if (m.angulo !== undefined) add(`${onde}.angulo`, m.angulo, false, false);
        const centro = comoArray<unknown>(m.centro);
        for (let i = 0; i < 3; i++) if (centro[i] !== undefined) add(`${onde}.centro[${i}]`, centro[i], false, false);
        break;
      }
      case 'curva': {
        comoArray<unknown>(m.pontos).forEach((p, j) => {
          const t = comoArray<unknown>(p);
          for (let i = 0; i < 3; i++) add(`${onde}.pontos[${j}][${i}]`, t[i], true, false);
        });
        break;
      }
      default:
        break;
    }
  }

  if (ehObjeto(item.espelho) && item.espelho.posicao !== undefined) {
    add(`${base}.espelho.posicao`, item.espelho.posicao, false, false);
  }
  return out;
}

/** Índice literal inteiro dentro de [min, max], ou `undefined` quando não é literal. */
function inteiroLiteral(v: unknown, min: number, max: number): number | undefined {
  if (typeof v !== 'string' || !/^\d+$/.test(v.trim())) return undefined;
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : undefined;
}

function validarDeformadores(item: Record<string, unknown>, base: string, out: Problema[]): void {
  const lista = comoArray<unknown>(item.deformar);
  if (item.deformar !== undefined && !Array.isArray(item.deformar)) {
    out.push(criarProblema('tipo', 'deformar precisa ser uma lista', `${base}.deformar`));
    return;
  }
  if (lista.length > LIMITES_TRANSFORMACAO.deformadores) {
    out.push(criarProblema('limite', `a peça/corpo passa de ${LIMITES_TRANSFORMACAO.deformadores} deformadores`, `${base}.deformar`));
  }
  lista.forEach((d, k) => {
    const onde = `${base}.deformar[${k}]`;
    if (!ehObjeto(d)) {
      out.push(criarProblema('tipo', 'o deformador precisa ser um objeto', onde));
      return;
    }
    if (typeof d.tipo !== 'string' || !TIPOS_DEFORMADOR.includes(d.tipo as (typeof TIPOS_DEFORMADOR)[number])) {
      out.push(criarProblema('tipo', `deformador desconhecido “${texto(d.tipo)}”`, onde));
      return;
    }
    if ('eixo' in d && !eixoValido(d.eixo)) out.push(criarProblema('tipo', 'eixo precisa ser x, y ou z', `${onde}.eixo`));
    if (d.tipo === 'curvar' && d.para !== undefined && !eixoValido(d.para)) {
      out.push(criarProblema('tipo', 'para precisa ser x, y ou z', `${onde}.para`));
    }
    if (d.tipo === 'curvar' && eixoValido(d.eixo) && eixoValido(d.para) && d.para === d.eixo) {
      out.push(criarProblema('tipo', 'a direção da dobra precisa ser diferente do eixo', `${onde}.para`));
    }
    if (d.tipo === 'grade') {
      const div = comoArray<unknown>(d.divisoes);
      if (d.divisoes !== undefined && div.length !== 3) out.push(criarProblema('tipo', 'divisões precisa de 3 números', `${onde}.divisoes`));
      const validas: number[] = [];
      div.forEach((v, i) => {
        if (v === undefined) return;
        if (typeof v !== 'string' || v.trim() === '') {
          out.push(criarProblema('tipo', 'a divisão precisa ser uma fórmula de texto', `${onde}.divisoes[${i}]`));
          return;
        }
        const n = inteiroLiteral(v, 2, LIMITES_TRANSFORMACAO.divisaoGrade);
        // Fórmula (não literal) é aceita: a faixa de 2 a 8 é conferida na resolução, com o valor já calculado.
        if (n !== undefined) validas.push(n);
        else if (/^-?\d+(?:\.\d+)?$/.test(v.trim())) {
          out.push(criarProblema('faixa', `a divisão ${i} precisa ser um inteiro de 2 a ${LIMITES_TRANSFORMACAO.divisaoGrade}`, `${onde}.divisoes[${i}]`));
        }
      });
      if (d.pontos !== undefined) {
        if (!Array.isArray(d.pontos)) {
          out.push(criarProblema('tipo', 'pontos precisa ser uma lista', `${onde}.pontos`));
        } else {
          const pontos = comoArray<unknown>(d.pontos);
          pontos.forEach((p, i) => {
            if (!triplo(p) || p.some((v) => typeof v !== 'string')) out.push(criarProblema('tipo', 'ponto de controle precisa de 3 fórmulas', `${onde}.pontos[${i}]`));
          });
          if (validas.length === 3) {
            const esperado = validas[0]! * validas[1]! * validas[2]!;
            if (esperado !== pontos.length) {
              out.push(criarProblema('faixa', `a grade pede ${esperado} pontos de controle (tem ${pontos.length})`, `${onde}.pontos`));
            }
          }
        }
      }
    }
  });
}

function validarMatriz(item: Record<string, unknown>, base: string, out: Problema[]): void {
  const m = item.matriz;
  if (m === undefined) return;
  const onde = `${base}.matriz`;
  if (!ehObjeto(m)) {
    out.push(criarProblema('tipo', 'matriz precisa ser um objeto', onde));
    return;
  }
  if (typeof m.tipo !== 'string' || !TIPOS_MATRIZ.includes(m.tipo as (typeof TIPOS_MATRIZ)[number])) {
    out.push(criarProblema('tipo', `matriz desconhecida “${texto(m.tipo)}”`, onde));
    return;
  }
  if (item.repetir !== undefined) out.push(criarProblema('tipo', 'matriz e repetir são alternativas: use só uma', onde));
  formula(m.quantidade, `${onde}.quantidade`, out);
  switch (m.tipo) {
    case 'linear':
      if (!triplo(m.passo)) out.push(criarProblema('tipo', 'passo precisa de 3 fórmulas', `${onde}.passo`));
      else m.passo.forEach((v, i) => formula(v, `${onde}.passo[${i}]`, out));
      break;
    case 'circular':
      if (!eixoValido(m.eixo)) out.push(criarProblema('tipo', 'eixo precisa ser x, y ou z', `${onde}.eixo`));
      if (m.centro !== undefined) {
        if (!triplo(m.centro)) out.push(criarProblema('tipo', 'centro precisa de 3 fórmulas', `${onde}.centro`));
        else m.centro.forEach((v, i) => formula(v, `${onde}.centro[${i}]`, out));
      }
      break;
    case 'curva': {
      if (!Array.isArray(m.pontos) || m.pontos.length < 2) {
        out.push(criarProblema('faixa', 'o caminho da matriz precisa de pelo menos 2 pontos', `${onde}.pontos`));
      } else {
        const pontos = comoArray<unknown>(m.pontos);
        if (pontos.length > LIMITES_TRANSFORMACAO.pontosCaminho) out.push(criarProblema('limite', `o caminho passa de ${LIMITES_TRANSFORMACAO.pontosCaminho} pontos`, `${onde}.pontos`));
        pontos.forEach((p, i) => {
          if (!triplo(p)) out.push(criarProblema('tipo', 'ponto do caminho precisa de 3 fórmulas', `${onde}.pontos[${i}]`));
          else p.forEach((v, j) => formula(v, `${onde}.pontos[${i}][${j}]`, out));
        });
      }
      break;
    }
    default:
      break;
  }
}

function validarEspelho(item: Record<string, unknown>, base: string, out: Problema[]): void {
  const e = item.espelho;
  if (e === undefined) return;
  const onde = `${base}.espelho`;
  if (!ehObjeto(e)) {
    out.push(criarProblema('tipo', 'espelho precisa ser um objeto', onde));
    return;
  }
  if (!eixoValido(e.eixo)) out.push(criarProblema('tipo', 'eixo do espelho precisa ser x, y ou z', `${onde}.eixo`));
  if (e.vivo !== undefined && typeof e.vivo !== 'boolean') out.push(criarProblema('tipo', 'vivo precisa ser verdadeiro ou falso', `${onde}.vivo`));
  if (e.posicao !== undefined) formula(e.posicao, `${onde}.posicao`, out);
}

/**
 * Percorre peças e corpos e confere deformadores, matriz e espelho. Não confere fórmula (regra 6) nem referências (regra 7):
 * esses campos entram em `listarCamposDeExpressao`/`camposDoCorpo`.
 */
export function validarTransformacoes(f: Familia): Problema[] {
  const out: Problema[] = [];
  const pecas = comoArray<unknown>(f.pecas);
  pecas.forEach((p, i) => {
    if (!ehObjeto(p)) return;
    const base = `peca:${texto(p.id ?? i)}`;
    validarDeformadores(p, base, out);
    validarMatriz(p, base, out);
    validarEspelho(p, base, out);
    if (p.deformar !== undefined && !Array.isArray(p.deformar)) return;
  });
  const corpos = comoArray<unknown>(f.corpos);
  corpos.forEach((c, i) => {
    if (!ehObjeto(c)) return;
    const base = `corpos[${texto(c.id ?? i)}]`;
    validarDeformadores(c, base, out);
    validarMatriz(c, base, out);
    validarEspelho(c, base, out);
  });
  return out;
}
