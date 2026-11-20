import { addAfim, afim, avaliarAfim, calcularCaixaRaizAfim, dividirIntervaloAfim, type CaixaAfim } from './caixariaCompilar.ts';
import { gradeDeLinhas, posicoesDaLinha, validarAreas, type AreaFrente, type LinhaFrente } from './frentesGrade.ts';
import type { Caixaria, Vao } from './tiposCaixaria.ts';

/*
 * Registro de FRENTES do módulo (B1b): liga a grade pura de `frentesGrade.ts` às divisórias reais da caixa.
 * Sem UI e sem compilação: só estado e geometria em mm. Família sem o campo `frentes` não muda nada.
 *
 * Grade = divisórias do interior (árvore `Vao`, nas duas faces de cada divisória) MAIS as `linhasExtras`,
 * entre os extremos da caixa da frente: x de 0 a L; z de `zRodape` (0 sem rodapé) a A.
 */

export interface FrenteModulo {
  id: string;
  area: AreaFrente;
  tipo: 'porta' | 'gavetas' | 'nenhuma';
}

export interface RegistroFrentes {
  linhasExtras: LinhaFrente[];
  frentes: FrenteModulo[];
}

const TIPOS_FRENTE: readonly FrenteModulo['tipo'][] = ['porta', 'gavetas', 'nenhuma'];
const MODOS_LINHA: readonly LinhaFrente['modo'][] = ['proporcional', 'fixo_inicio', 'fixo_fim'];

/** Espessura do corpo usada quando o chamador não informa (chapa MDF 18 mm, padrão da família). */
const ESPESSURA_PADRAO = 18;

function garantirRegistro(cx: Caixaria): RegistroFrentes {
  cx.frentes ??= { linhasExtras: [], frentes: [] };
  return cx.frentes;
}

/** Posições (mm) das duas faces de cada divisória do vão, recursivo pela árvore. */
function coletarDivisoes(
  vao: Vao,
  caixa: CaixaAfim,
  L: number,
  A: number,
  esp: number,
  saida: { xs: number[]; zs: number[] },
): void {
  const div = vao.divisao;
  const filhos = vao.filhos;
  if (!div || !filhos || div.itens.length === 0 || filhos.length !== div.itens.length + 1) return;

  const eixoZ = div.eixo === 'z';
  const [a, b] = eixoZ ? [caixa.z0, caixa.z1] : [caixa.x0, caixa.x1];
  const dimensao = eixoZ ? A : L;
  const destino = eixoZ ? saida.zs : saida.xs;
  const { posicoes, intervalos } = dividirIntervaloAfim(a, b, div.itens);
  for (const p of posicoes) {
    destino.push(avaliarAfim(p, dimensao, esp), avaliarAfim(addAfim(p, afim(0, 1, 0)), dimensao, esp));
  }
  intervalos.forEach(([s0, s1], c) => {
    const sub = eixoZ ? { ...caixa, z0: s0, z1: s1 } : { ...caixa, x0: s0, x1: s1 };
    coletarDivisoes(filhos[c]!, sub, L, A, esp, saida);
  });
}

/**
 * Grade (mm) de frentes da caixa: divisórias do interior MAIS as linhas extras do registro, com os
 * extremos x 0..L e z `zRodape`..A. Sem o campo `frentes`, a grade é só a das divisórias.
 * `esp` é a espessura do corpo (padrão 18 mm); quem chama com outra chapa deve informá-la.
 */
export function gradeDaCaixaria(
  cx: Caixaria,
  L: number,
  A: number,
  P: number,
  esp: number = ESPESSURA_PADRAO,
): { xs: number[]; zs: number[] } {
  void P; // Só há divisórias em x e z; a profundidade não entra na grade de frentes.
  const info = calcularCaixaRaizAfim(cx);
  const saida = { xs: [] as number[], zs: [] as number[] };
  coletarDivisoes(cx.raiz, info.raiz, L, A, esp, saida);
  for (const linha of cx.frentes?.linhasExtras ?? []) {
    if (linha.eixo === 'x') saida.xs.push(posicoesDaLinha(linha, 0, L));
    else saida.zs.push(posicoesDaLinha(linha, info.zRodape, A));
  }
  return gradeDeLinhas({ x0: 0, x1: L, z0: info.zRodape, z1: A }, saida.xs, saida.zs);
}

/**
 * Define (ou substitui pelo mesmo id) uma frente. Valida o conjunto de áreas com as demais frentes.
 * Devolve o motivo do erro ou `null`; em erro, não altera a caixa.
 */
export function definirFrente(cx: Caixaria, frente: FrenteModulo, numCol: number, numLin: number): string | null {
  if (!TIPOS_FRENTE.includes(frente.tipo)) return 'tipo de frente inválido';
  if (typeof frente.id !== 'string' || frente.id.length === 0) return 'id da frente inválido';

  const atuais = cx.frentes?.frentes ?? [];
  const areas = [...atuais.filter((f) => f.id !== frente.id).map((f) => f.area), frente.area];
  const erro = validarAreas(areas, numCol, numLin);
  if (erro !== null) return erro;

  const registro = garantirRegistro(cx);
  const nova: FrenteModulo = { id: frente.id, area: { ...frente.area }, tipo: frente.tipo };
  const idx = registro.frentes.findIndex((f) => f.id === frente.id);
  if (idx >= 0) registro.frentes[idx] = nova;
  else registro.frentes.push(nova);
  return null;
}

/** Remove a frente de id `id`, ou devolve 'frente não existe'. */
export function removerFrente(cx: Caixaria, id: string): string | null {
  const registro = cx.frentes;
  const idx = registro?.frentes.findIndex((f) => f.id === id) ?? -1;
  if (!registro || idx < 0) return 'frente não existe';
  registro.frentes.splice(idx, 1);
  return null;
}

function valorDeLinhaValido(modo: LinhaFrente['modo'], valor: number): boolean {
  if (!Number.isFinite(valor)) return false;
  if (modo === 'proporcional') return valor > 0 && valor < 1;
  return valor >= 0;
}

/**
 * Define (ou substitui pelo mesmo id) uma linha extra da grade. `fixo_*` em mm (>= 0);
 * `proporcional` entre 0 e 1 (exclusivos).
 */
export function definirLinhaExtra(cx: Caixaria, linha: LinhaFrente): string | null {
  if (typeof linha.id !== 'string' || linha.id.length === 0) return 'id da linha inválido';
  if (linha.eixo !== 'x' && linha.eixo !== 'z') return 'eixo da linha inválido';
  if (!MODOS_LINHA.includes(linha.modo)) return 'modo da linha inválido';
  if (!valorDeLinhaValido(linha.modo, linha.valor)) return 'valor da linha inválido';

  const registro = garantirRegistro(cx);
  const nova: LinhaFrente = { id: linha.id, eixo: linha.eixo, modo: linha.modo, valor: linha.valor };
  const idx = registro.linhasExtras.findIndex((l) => l.id === linha.id);
  if (idx >= 0) registro.linhasExtras[idx] = nova;
  else registro.linhasExtras.push(nova);
  return null;
}

/**
 * Remove uma linha extra. CONSERVADOR: enquanto houver qualquer frente no módulo, recusa com
 * 'a linha é usada por uma frente' (a regra exata de uso por área fica para depois). Linha de id
 * inexistente devolve 'linha não existe'.
 */
export function removerLinhaExtra(cx: Caixaria, id: string): string | null {
  const registro = cx.frentes;
  const idx = registro?.linhasExtras.findIndex((l) => l.id === id) ?? -1;
  if (!registro || idx < 0) return 'linha não existe';
  if (registro.frentes.length > 0) return 'a linha é usada por uma frente';
  registro.linhasExtras.splice(idx, 1);
  return null;
}
