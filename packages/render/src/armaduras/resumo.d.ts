import type { ArmaduraPapel } from '@hestia/model';
import type { CaixaVista, ModoVista, PrimitivaArmadura, ResultadoProjecaoArmaduras, ResumoProjecaoArmaduras } from './tipos.ts';
/** Estado acumulado por barra durante a projeção (para o resumo). */
export interface InfoBarraResumo {
    pesoKg: number;
    papel: ArmaduraPapel;
    visivel: boolean;
    oculta: boolean;
}
/** Resultado vazio (plano inválido ou nenhuma barra). */
export declare function resultadoVazio(avisos: string[], caixa: CaixaVista, modo: ModoVista): ResultadoProjecaoArmaduras;
export declare function resumoVazio(): ResumoProjecaoArmaduras;
export interface DadosResultadoProjecao {
    primitivas: PrimitivaArmadura[];
    caixa: CaixaVista;
    modo: ModoVista;
    barrasProcessadas: number;
    infoBarras: ReadonlyMap<string, InfoBarraResumo>;
    avisos: string[];
    truncado: boolean;
}
/**
 * Monta o resultado consolidado: separa dots/linhas, calcula primitivas visíveis/ocultas e o resumo de barras.
 * Para o resumo, cada barra conta uma única vez: se tiver qualquer primitiva visível (mesmo que também tenha oculta,
 * ex.: polilinha que cruza o plano), vai para o bucket visível; senão, para o oculto. O peso é o `pesoKg` da barra.
 */
export declare function montarResultado(dados: DadosResultadoProjecao): ResultadoProjecaoArmaduras;
