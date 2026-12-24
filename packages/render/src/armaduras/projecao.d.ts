import type { Project, SectionView } from '@hestia/model';
import { type OpcoesPlanoDaVista } from './plano.ts';
import { type BarraComElemento, type OpcoesProjecaoArmadura, type PlanoDeVista, type ResultadoProjecaoArmaduras } from './tipos.ts';
/**
 * Projeta uma lista de barras (com elemento dono) no plano da vista.
 *
 * Regras por segmento (tolerância `eps`, padrão 1e-4 m):
 *  - ambos os extremos no plano (|d| <= eps): linha visível no plano (ou dot se a projeção for degenerada);
 *  - extremos em lados opostos do plano (d0 > eps e d1 < −eps, ou vice-versa): dot visível no ponto de interseção;
 *  - um extremo no plano e outro fora: dot visível no extremo do plano e, se `mostrarOcultas`/elevação, o trecho
 *    restante vira linha (o mesmo vale para polilinhas: uma barra pode gerar dot + linha);
 *  - segmento inteiramente além do plano: no corte só aparece com `mostrarOcultas` (estado `oculta`); na elevação é
 *    `visivel`. Segmento inteiramente aquém do plano (lado do observador) é descartado no corte; na elevação só
 *    aparece como `oculta` com `mostrarOcultas`;
 *  - segmento com projeção degenerada (paralelo à normal/visão, ex.: conector visto de frente) vira dot.
 * As linhas são recortadas pela janela; dots fora da janela são descartados.
 */
export declare function projetarBarrasArmadura(barras: readonly BarraComElemento[], plano: PlanoDeVista, opts?: OpcoesProjecaoArmadura): ResultadoProjecaoArmaduras;
/** Projeta as armaduras de todos os elementos estruturais do projeto (filtros por nível/ocultação/ids em `opts`). */
export declare function projetarArmaduras(project: Project, plano: PlanoDeVista, opts?: OpcoesProjecaoArmadura): ResultadoProjecaoArmaduras;
/** Projeta as armaduras apenas dos elementos indicados (ids), respeitando os demais filtros de `opts`. */
export declare function projetarArmadurasDeElementos(project: Project, elementos: readonly string[], plano: PlanoDeVista, opts?: OpcoesProjecaoArmadura): ResultadoProjecaoArmaduras;
/** Opções do atalho de vista: projeção + construção do plano a partir da `SectionView`. */
export interface OpcoesProjecaoDaVista extends OpcoesProjecaoArmadura, OpcoesPlanoDaVista {
}
/**
 * Atalho para uma `SectionView` reta do projeto: monta o plano (mesma convenção do motor de corte, `planoDaSecaoView`)
 * e projeta as armaduras do projeto. Vista segmentada (`vertices`) não é suportada aqui: devolve aviso; use
 * `planosDaSecaoView` por trecho.
 */
export declare function projetarArmadurasDaVista(project: Project, view: SectionView, opts: OpcoesProjecaoDaVista): ResultadoProjecaoArmaduras;
