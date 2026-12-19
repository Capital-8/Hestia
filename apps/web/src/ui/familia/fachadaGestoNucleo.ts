import {
  conferirGavetasDaFachada,
  cortesDaFachada,
  desenharGavetasNaFachada,
  desenharPortaNaFachada,
  dividirFachada,
  gradeDaCaixaria,
  moverCorteFachada,
  removerCorteFachada,
  sincronizarCaixaria,
  type Caixaria,
  type CorteDaFachada,
  type Familia,
  type OpcoesGavetas,
  type OpcoesPorta,
  type RetanguloMm,
  type SobreposicaoFrente,
} from '@hestia/model';
import type { Dict } from '../../editor/i18n.ts';
import {
  corteSobPonteiro,
  cotaDoCorte,
  cotasDoRetangulo,
  retanguloDoArrasto,
  type GradeFachadaMm,
  type OpcoesGesto,
  type PontoMm,
} from './fachadaDesenho.ts';
import { medidasParaGrade } from './frentesTela.ts';

/*
 * NÚCLEO dos gestos da fachada, sem tela e sem estado: tudo o que o 3D (`useFachadaGesto`) e a vista frontal 2D
 * (`frontalGesto`) precisam para desenhar a porta e dividir a frente. As duas vistas chamam ESTAS funções, então o mesmo
 * arraste (em mm no plano da frente) dá a mesma porta e o mesmo corte nas duas. A regra mesma fica em
 * `packages/model/src/familia/fachada.ts`; aqui só se prepara a entrada (contexto, snap, opções) e se montam as receitas
 * de gravação (um passo de desfazer cada).
 */

export type ModoFachada = 'fachada_porta' | 'fachada_gaveta' | 'fachada_dividir';

/** Os dois modos que desenham um retângulo na frente (porta ou gavetas); Dividir frente é o outro. */
export const ehModoDeDesenho = (m: ModoFachada | string): m is 'fachada_porta' | 'fachada_gaveta' => m === 'fachada_porta' || m === 'fachada_gaveta';
export type EixoCorteFachada = 'x' | 'z';
export type Tradutor = (chave: keyof Dict, args?: Record<string, string | number>) => string;

export interface MedidasDaFachada {
  L: number;
  A: number;
  esp: number;
}

export interface ContextoFachada {
  cx: Caixaria;
  medidas: MedidasDaFachada;
  grade: GradeFachadaMm;
}

/** Caixaria, medidas e grade (mm) da frente da família com o ambiente resolvido; `null` sem caixaria. */
export function contextoDaFachada(f: Familia, env: Record<string, unknown>): ContextoFachada | null {
  const cx = f.caixaria;
  if (cx === undefined) return null;
  const m = medidasParaGrade(env, f.parametros ?? []);
  const grade = gradeDaCaixaria(cx, m.L, m.A, m.P, m.esp);
  return { cx, medidas: { L: m.L, A: m.A, esp: m.esp }, grade };
}

export interface TeclasGesto {
  altKey: boolean;
  shiftKey: boolean;
}

/** Alt desliga o encaixe; Shift usa grade de 1 mm só no desenho da porta (no corte, Shift troca o eixo). */
export function opcoesDoGesto(e: TeclasGesto, modo: ModoFachada): OpcoesGesto {
  return { snap: !e.altKey, fino: ehModoDeDesenho(modo) && e.shiftKey };
}

/** Campos do estado do editor que valem para a próxima porta desenhada. */
export interface EstadoDaPorta {
  folhasDesenho: number;
  /** Porta de correr (2 a 4 folhas) em vez de giro. */
  correrDesenho?: boolean;
  ladoDesenho: 'esquerda' | 'direita';
  sobreposicaoDesenho: SobreposicaoFrente | null;
  folgaDesenho: number | null;
  /** Quantas gavetas a ferramenta Desenhar gaveta(s) empilha no retângulo (padrão 3). */
  gavetasDesenho?: number;
}

export function opcoesDaPorta(s: EstadoDaPorta): OpcoesPorta {
  return {
    folhas: s.folhasDesenho,
    ...(s.correrDesenho === true ? { correr: true } : { abre: s.ladoDesenho }),
    ...(s.sobreposicaoDesenho !== null ? { sobreposicao: s.sobreposicaoDesenho } : {}),
    ...(s.folgaDesenho !== null ? { folga: s.folgaDesenho } : {}),
  };
}

/** Opções das gavetas desenhadas: quantidade, sobreposição e folga (as mesmas da porta) e caixa completa. */
export function opcoesDaGaveta(s: EstadoDaPorta): OpcoesGavetas {
  return {
    quantidade: s.gavetasDesenho ?? 3,
    ...(s.sobreposicaoDesenho !== null ? { sobreposicao: s.sobreposicaoDesenho } : {}),
    ...(s.folgaDesenho !== null ? { folga: s.folgaDesenho } : {}),
  };
}

/** Eixo do corte novo: o escolhido no painel; Shift troca por o outro. */
export function eixoDoCorteNovo(escolhido: EixoCorteFachada, shift: boolean): EixoCorteFachada {
  return escolhido === 'z' ? (shift ? 'x' : 'z') : (shift ? 'z' : 'x');
}

/** Corte sob o ponteiro (qualquer eixo); se há um de cada eixo ao alcance, o mais perto. */
export function corteSobPonto(cortes: readonly CorteDaFachada[], p: PontoMm, toleranciaMm = 15): CorteDaFachada | null {
  const cx = corteSobPonteiro(cortes.filter((c) => c.eixo === 'x'), p.xMm, toleranciaMm);
  const cz = corteSobPonteiro(cortes.filter((c) => c.eixo === 'z'), p.zMm, toleranciaMm);
  if (cx !== null && cz !== null) return Math.abs(cx.posMm - p.xMm) <= Math.abs(cz.posMm - p.zMm) ? cx : cz;
  return cx ?? cz;
}

/**
 * Retângulo (mm) que a porta vai ocupar para um arraste de `inicio` (já com snap) até `fim`, e o motivo se não vale. Testa
 * numa cópia: a caixaria não muda.
 */
export function retanguloDaPortaNoGesto(
  c: ContextoFachada,
  inicio: PontoMm,
  fim: PontoMm,
  e: TeclasGesto,
  opcoes: OpcoesPorta,
): { ret: RetanguloMm; erro: string | null } {
  const ret = retanguloDoArrasto(inicio, fim, c.grade, opcoesDoGesto(e, 'fachada_porta'));
  const copia = structuredClone(c.cx);
  const r = desenharPortaNaFachada(copia, ret, opcoes, c.medidas);
  return { ret, erro: r.erro };
}

/**
 * Retângulo (mm) que as gavetas vão ocupar para um arraste de `inicio` (já com snap) até `fim`, e o motivo se não vale.
 * Testa numa cópia: a caixaria não muda.
 */
export function retanguloDaGavetaNoGesto(
  c: ContextoFachada,
  inicio: PontoMm,
  fim: PontoMm,
  e: TeclasGesto,
  opcoes: OpcoesGavetas,
): { ret: RetanguloMm; erro: string | null } {
  const ret = retanguloDoArrasto(inicio, fim, c.grade, opcoesDoGesto(e, 'fachada_gaveta'));
  const copia = structuredClone(c.cx);
  const r = desenharGavetasNaFachada(copia, ret, opcoes, c.medidas);
  return { ret, erro: r.erro };
}

const n1 = (v: number): number => Math.round(v * 10) / 10;

/** Texto da cota ao vivo das gavetas: quantas, altura de cada uma (iguais), largura e distâncias da esquerda e da base. */
export function textoCotaGavetas(tt: Tradutor, ret: RetanguloMm, grade: GradeFachadaMm, n: number): string {
  const c = cotasDoRetangulo(ret, grade);
  return tt('famg_cota_gavetas', { n, h: n1(c.alturaMm / Math.max(1, n)), l: n1(c.larguraMm), x: n1(c.daEsquerdaMm), z: n1(c.daBaseMm) });
}

/** Texto da cota ao vivo da porta (largura, altura e distâncias das bordas). */
export function textoCotaPorta(tt: Tradutor, ret: RetanguloMm, grade: GradeFachadaMm): string {
  const c = cotasDoRetangulo(ret, grade);
  return tt('famf_fach_cota_porta', { l: n1(c.larguraMm), a: n1(c.alturaMm), x: n1(c.daEsquerdaMm), z: n1(c.daBaseMm), d: n1(c.daDireitaMm), tp: n1(c.doTopoMm) });
}

/** Texto da cota ao vivo do corte; `existente` acrescenta a dica de arrastar/apagar. */
export function textoCotaCorte(tt: Tradutor, eixo: EixoCorteFachada, posMm: number, grade: GradeFachadaMm, existente: boolean): string {
  const c = cotaDoCorte(eixo, posMm, grade);
  const base = tt(eixo === 'z' ? 'famf_fach_cota_corte_z' : 'famf_fach_cota_corte_x', { pos: n1(c.posMm), a: n1(c.antesMm), b: n1(c.depoisMm) });
  return existente ? `${base} · ${tt('famf_fach_arraste_mover')}` : base;
}

/** Receita (um passo de desfazer) que grava a porta sobre `ret`; `capturar` recebe o id da porta criada. */
export function receitaDesenharPorta(
  ret: RetanguloMm,
  opcoes: OpcoesPorta,
  medidas: MedidasDaFachada,
  capturar?: (id: string) => void,
): (f: Familia) => string | null {
  return (f) => {
    if (f.caixaria === undefined) return 'família sem caixaria';
    const r = desenharPortaNaFachada(f.caixaria, ret, opcoes, medidas);
    if (r.erro !== null) return r.erro;
    if (r.id !== undefined) capturar?.(r.id);
    sincronizarCaixaria(f);
    return null;
  };
}

/** Receita (um passo de desfazer) que grava as gavetas sobre `ret`; `capturar` recebe o id da primeira (a de baixo). */
export function receitaDesenharGavetas(
  ret: RetanguloMm,
  opcoes: OpcoesGavetas,
  medidas: MedidasDaFachada,
  capturar?: (id: string) => void,
): (f: Familia) => string | null {
  return (f) => {
    if (f.caixaria === undefined) return 'família sem caixaria';
    const r = desenharGavetasNaFachada(f.caixaria, ret, opcoes, medidas);
    if (r.erro !== null) return r.erro;
    if (r.id !== undefined) capturar?.(r.id);
    sincronizarCaixaria(f);
    return null;
  };
}

export function receitaMoverCorte(corteId: string, posMm: number, medidas: MedidasDaFachada): (f: Familia) => string | null {
  return (f) => {
    if (f.caixaria === undefined) return 'família sem caixaria';
    const erro = moverCorteFachada(f.caixaria, corteId, posMm, medidas);
    if (erro === null) sincronizarCaixaria(f);
    return erro;
  };
}

export function receitaCriarCorte(eixo: EixoCorteFachada, posMm: number, medidas: MedidasDaFachada): (f: Familia) => string | null {
  return (f) => {
    if (f.caixaria === undefined) return 'família sem caixaria';
    const r = dividirFachada(f.caixaria, eixo, posMm, medidas);
    if (r.erro === null) sincronizarCaixaria(f);
    return r.erro;
  };
}

export function receitaRemoverCorte(corteId: string, medidas: MedidasDaFachada): (f: Familia) => string | null {
  return (f) => {
    if (f.caixaria === undefined) return 'família sem caixaria';
    const erro = removerCorteFachada(f.caixaria, corteId, medidas);
    if (erro === null) sincronizarCaixaria(f);
    return erro;
  };
}

/** Conferência das caixas de gaveta da fachada nas medidas do contexto (P vem do ambiente). */
export function conferenciaDasGavetas(c: ContextoFachada, profundidadeMm: number) {
  return conferirGavetasDaFachada(c.cx, { ...c.medidas, P: profundidadeMm });
}

/** Cortes da fachada com a posição em mm (atalho para o contexto). */
export function cortesDoContexto(c: ContextoFachada): CorteDaFachada[] {
  return cortesDaFachada(c.cx, c.medidas);
}
