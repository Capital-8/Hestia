import { compilar } from './expressao.ts';
import type { Familia, Peca } from './tipos.ts';
import type { Corpo } from './tiposCorpo.ts';
import {
  criarDeformadorPadrao,
  criarEspelhoPadrao,
  criarMatrizPadrao,
  LIMITES_TRANSFORMACAO,
  type Deformador,
  type Espelho,
  type Matriz,
} from './transformacoes.ts';
import { validarFamilia } from './validar.ts';

/*
 * Edição dos DEFORMADORES, da MATRIZ e do ESPELHO (0.2.9, etapa B). Mesmo contrato de `edicaoCorpos.ts`: funções puras sobre
 * o rascunho de `Familia`; devolvem `null` no sucesso ou o MOTIVO em português, e com erro a família fica exatamente como
 * estava. Toda operação confere o item novo com `validarFamilia` (filtrando pelo item) antes de gravar.
 */

export type AlvoTransformacao = { tipo: 'peca'; id: string } | { tipo: 'corpo'; id: string };

interface Achado {
  item: Peca | Corpo;
  chave: 'pecas' | 'corpos';
  indice: number;
  base: string;
}

function localizar(f: Familia, alvo: AlvoTransformacao): Achado | string {
  if (alvo === null || typeof alvo !== 'object') return 'alvo inválido';
  if (alvo.tipo === 'peca') {
    if (!Array.isArray(f.pecas)) return 'a família não tem lista de peças';
    const indice = f.pecas.findIndex((p) => p?.id === alvo.id);
    const item = f.pecas[indice];
    if (indice < 0 || item === undefined) return `peça “${alvo.id}” não existe`;
    return { item, chave: 'pecas', indice, base: `peca:${alvo.id}` };
  }
  if (alvo.tipo === 'corpo') {
    if (!Array.isArray(f.corpos)) return 'a família não tem lista de corpos';
    const indice = f.corpos.findIndex((c) => c?.id === alvo.id);
    const item = f.corpos[indice];
    if (indice < 0 || item === undefined) return `corpo “${alvo.id}” não existe`;
    return { item, chave: 'corpos', indice, base: `corpos[${alvo.id}]` };
  }
  return 'alvo inválido';
}

/** Primeiro problema (de erro) do item novo, ou `null`. O resto da família serve de contexto, mas erros alheios são ignorados. */
function problemaDoItem(f: Familia, achado: Achado, novo: Peca | Corpo): string | null {
  const temp: Familia = { ...f, pecas: [...f.pecas], ...(f.corpos !== undefined ? { corpos: [...f.corpos] } : {}) };
  if (achado.chave === 'pecas') temp.pecas[achado.indice] = novo as Peca;
  else temp.corpos![achado.indice] = novo as Corpo;
  const prefixo = achado.base;
  const problema = validarFamilia(temp).find((p) => p.nivel === 'erro' && (p.onde === prefixo || p.onde.startsWith(`${prefixo}.`) || p.onde.startsWith(`${prefixo}[`)));
  return problema === undefined ? null : `${problema.mensagem} (${problema.onde})`;
}

function gravar(f: Familia, achado: Achado, novo: Peca | Corpo): string | null {
  const erro = problemaDoItem(f, achado, novo);
  if (erro !== null) return erro;
  if (achado.chave === 'pecas') f.pecas[achado.indice] = novo as Peca;
  else f.corpos![achado.indice] = novo as Corpo;
  return null;
}

/** Fórmulas de texto de um deformador, para conferir a sintaxe sem montar a família inteira. */
export function formulasDoDeformador(d: Deformador): string[] {
  switch (d.tipo) {
    case 'curvar': return [d.angulo];
    case 'afunilar': return [d.escala];
    case 'torcer': return [d.angulo];
    case 'inflar': return [d.distancia];
    case 'grade': return [...(d.divisoes ?? []), ...(d.pontos ?? []).flat()];
  }
}

function formulasCompilam(d: Deformador): string | null {
  for (const texto of formulasDoDeformador(d)) {
    const r = compilar(texto);
    if ('erro' in r) return `a fórmula “${texto}” não compila: ${r.erro.message}`;
  }
  return null;
}

/** Substitui a pilha inteira de deformadores. `[]` remove a pilha (campo fica ausente). */
export function definirDeformadores(f: Familia, alvo: AlvoTransformacao, lista: readonly Deformador[]): string | null {
  const achado = localizar(f, alvo);
  if (typeof achado === 'string') return achado;
  if (!Array.isArray(lista)) return 'deformadores precisam ser uma lista';
  if (lista.length > LIMITES_TRANSFORMACAO.deformadores) return `limite de ${LIMITES_TRANSFORMACAO.deformadores} deformadores atingido`;
  for (const d of lista) {
    const erro = formulasCompilam(d);
    if (erro !== null) return erro;
  }
  const novo = { ...achado.item } as Peca | Corpo;
  if (lista.length === 0) delete (novo as { deformar?: Deformador[] }).deformar;
  else novo.deformar = lista.map((d) => structuredClone(d));
  return gravar(f, achado, novo);
}

/** Acrescenta um deformador do tipo pedido ao fim da pilha, com valores padrão. */
export function adicionarDeformador(f: Familia, alvo: AlvoTransformacao, tipo: Deformador['tipo']): string | null {
  const achado = localizar(f, alvo);
  if (typeof achado === 'string') return achado;
  const atuais = [...(achado.item.deformar ?? [])];
  return definirDeformadores(f, alvo, [...atuais, criarDeformadorPadrao(tipo)]);
}

/** Troca os campos de um deformador (o `tipo` novo troca o objeto inteiro pelo padrão do tipo). */
export function editarDeformador(
  f: Familia,
  alvo: AlvoTransformacao,
  indice: number,
  patch: Record<string, unknown> & { tipo?: Deformador['tipo'] },
): string | null {
  const achado = localizar(f, alvo);
  if (typeof achado === 'string') return achado;
  const atuais = [...(achado.item.deformar ?? [])];
  const atual = atuais[indice];
  if (atual === undefined) return `deformador ${indice} não existe`;
  if (patch.tipo !== undefined && patch.tipo !== atual.tipo) atuais[indice] = criarDeformadorPadrao(patch.tipo);
  else atuais[indice] = { ...atual, ...patch } as Deformador;
  const erro = formulasCompilam(atuais[indice]!);
  if (erro !== null) return erro;
  return definirDeformadores(f, alvo, atuais);
}

/** Remove o deformador `indice`. */
export function removerDeformador(f: Familia, alvo: AlvoTransformacao, indice: number): string | null {
  const achado = localizar(f, alvo);
  if (typeof achado === 'string') return achado;
  const atuais = [...(achado.item.deformar ?? [])];
  if (atuais[indice] === undefined) return `deformador ${indice} não existe`;
  atuais.splice(indice, 1);
  return definirDeformadores(f, alvo, atuais);
}

/** Define (ou remove, com `null`) a matriz paramétrica do item. */
export function definirMatriz(f: Familia, alvo: AlvoTransformacao, matriz: Matriz | null): string | null {
  const achado = localizar(f, alvo);
  if (typeof achado === 'string') return achado;
  const novo = { ...achado.item } as Peca | Corpo;
  if (matriz === null) delete (novo as { matriz?: Matriz }).matriz;
  else {
    novo.matriz = structuredClone(matriz);
    delete (novo as { repetir?: string }).repetir;
  }
  return gravar(f, achado, novo);
}

/** Cria a matriz do tipo pedido, com valores padrão. */
export function adicionarMatriz(f: Familia, alvo: AlvoTransformacao, tipo: Matriz['tipo']): string | null {
  return definirMatriz(f, alvo, criarMatrizPadrao(tipo));
}

/** Define (ou remove, com `null`) o espelho do item. */
export function definirEspelho(f: Familia, alvo: AlvoTransformacao, espelho: Espelho | null): string | null {
  const achado = localizar(f, alvo);
  if (typeof achado === 'string') return achado;
  const novo = { ...achado.item } as Peca | Corpo;
  if (espelho === null) delete (novo as { espelho?: Espelho }).espelho;
  else novo.espelho = { ...espelho, vivo: espelho.vivo !== false };
  return gravar(f, achado, novo);
}

/** Liga o espelho pelo plano central do eixo (`L/2`, `P/2` ou `A/2`) com simetria viva. */
export function ativarEspelho(f: Familia, alvo: AlvoTransformacao, eixo: Espelho['eixo']): string | null {
  return definirEspelho(f, alvo, criarEspelhoPadrao(eixo));
}

/** Define o deslocamento (mm, fórmulas) de um ponto de controle da grade FFD. */
export function definirPontoGrade(
  f: Familia,
  alvo: AlvoTransformacao,
  indice: number,
  ponto: number,
  deslocamento: [string, string, string],
): string | null {
  const achado = localizar(f, alvo);
  if (typeof achado === 'string') return achado;
  const atuais = [...(achado.item.deformar ?? [])];
  const grade = atuais[indice];
  if (grade === undefined || grade.tipo !== 'grade') return `o deformador ${indice} não é uma grade`;
  const pontos = [...(grade.pontos ?? [])];
  if (!Number.isInteger(ponto) || ponto < 0 || ponto >= pontos.length) return `ponto de controle ${ponto} não existe`;
  pontos[ponto] = deslocamento;
  atuais[indice] = { ...grade, pontos };
  return definirDeformadores(f, alvo, atuais);
}

const TRECHO_LITERAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;

/** Soma `delta` (mm) a um deslocamento de ponto de controle. Literal vira a soma; fórmula vira `(<atual>) + (<delta>)`. */
export function somarDeslocamento(atual: string, delta: number): string {
  const d = Math.round(delta * 1000) / 1000;
  const limpo = typeof atual === 'string' ? atual.trim() : '';
  if (d === 0) return limpo === '' ? '0' : limpo;
  if (TRECHO_LITERAL.test(limpo)) {
    const soma = Math.round((Number(limpo) + d) * 1000) / 1000;
    return String(soma === 0 ? 0 : soma);
  }
  const sinal = d > 0 ? '+' : '-';
  return limpo === '' ? String(d) : `(${limpo}) ${sinal} ${Math.abs(d)}`;
}

/**
 * Simetria ao vivo: aplica a um deslocamento no lado ESPELHADO o delta equivalente no lado de origem (componente do eixo do
 * espelho invertida). A interface usa ao arrastar uma peça/corpo pelo lado espelhado.
 */
export function refletirDeltaEspelho(espelho: Espelho, delta: readonly [number, number, number]): [number, number, number] {
  const saida: [number, number, number] = [delta[0] ?? 0, delta[1] ?? 0, delta[2] ?? 0];
  const i = espelho.eixo === 'x' ? 0 : espelho.eixo === 'y' ? 1 : 2;
  saida[i] = -saida[i];
  return saida;
}

/** Verdadeiro quando o item tem alguma transformação nova (útil para marcar o painel e a lista). */
export function temTransformacoes(item: Pick<Peca | Corpo, 'deformar' | 'matriz' | 'espelho'>): boolean {
  return (item.deformar?.length ?? 0) > 0 || item.matriz !== undefined || item.espelho !== undefined;
}
