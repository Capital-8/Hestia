import { type Id, type Project } from '@hestia/model';
import { type EtiquetaMep } from './planEtiquetasMep.ts';
import type { StrokeOp } from './types.ts';
/** Espessura (px de tela) da linha de comando. */
export declare const LARGURA_LINHA_COMANDO_PX = 1;
/** Tracejado [traço, vão] em pixels: lê-se como comando, sem confundir com eletroduto. */
export declare const TRACEJADO_LINHA_COMANDO: readonly [number, number];
/**
 * Linhas tracejadas dos comandos do pavimento, na cor do circuito da luminária (ou na cor padrão da planta, quando a
 * luminária não tem circuito). Comando com interruptor ou luminária ocultos não gera linha.
 */
export declare function linhasDeComandoNaPlanta(p: Project, levelId: Id, hidden: ReadonlySet<Id> | undefined, corPadrao: string): StrokeOp[];
/** Contadores para os testes de fluidez: quantas vezes as letras de comando foram calculadas e quantas vieram do cache. */
export declare function estatisticasLetrasComando(): {
    calculos: number;
    acertos: number;
};
export declare function zerarEstatisticasLetrasComando(): void;
/**
 * Letras de comando do pavimento (opcional e desligado, configuração `settings.etiquetasMep.letraComando`): cada grupo de
 * luminárias acionado em conjunto ganha uma letra minúscula estável (ordem por id do comando), repetida em cada luminária
 * e em cada interruptor que o aciona; interruptor de várias teclas junta as letras. Em cache pelas referências imutáveis
 * dos comandos e dos elementos envolvidos: uma passada, sem consulta por elemento.
 */
export declare function letrasDeComando(p: Project, levelId: Id): ReadonlyMap<Id, string>;
/** Etiquetas da letra de comando em cada luminária e interruptor do nível; ocultos pela vista não etiquetam. */
export declare function etiquetasDeComando(p: Project, levelId: Id, hidden: ReadonlySet<Id> | undefined, escala: number): EtiquetaMep[];
