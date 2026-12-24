/**
 * Cobertura IFC: o destino de CADA tipo de elemento do modelo (regra R1 de `docs/ifc/regras-exportacao.md`).
 *
 * A tabela é tipada por `Element['kind']`: criar um tipo de elemento novo sem declarar aqui o destino IFC não compila.
 * Quem cria uma ferramenta preenche a entrada (classes IFC, módulo que escreve, prefixos de GlobalId) ou declara
 * "nao-exportado" com o motivo, e leva o tipo para a fixture "todos os elementos" (R2, `scripts/ifc-quality/`).
 */
import type { Element } from '@hestia/model';
export type TipoElemento = Element['kind'];
/** Elemento que vira produto IFC. */
export interface CoberturaExportada {
    status: 'exportado';
    /** Classes IFC principais que o tipo gera (com o `PredefinedType` quando há). */
    classes: readonly string[];
    /** Módulo(s) de `packages/io/src/ifc/` que as escrevem. */
    modulo: string;
    /**
     * Onde o tipo é exercitado de ponta a ponta (R2): `todos` = fixture "todos os elementos" (`scripts/ifc-quality/fixture-todos.ts`);
     * `wasm` = só roda com o kernel (arquivo de teste `tests/kernel-*.wasm.test.ts` indicado em `teste`).
     */
    fixture: 'todos' | {
        wasm: string;
    };
    /** Prefixos do GlobalId do produto (`gid('<prefixo>:<id>')`), onde o pset `Hestia_Element` se anexa. */
    prefixos: readonly string[];
}
/** Elemento que não vira produto IFC: o motivo é obrigatório, e `decisao` diz se é definitivo ou ainda a decidir. */
export interface CoberturaOmitida {
    status: 'nao-exportado';
    motivo: string;
    decisao: 'definitivo' | 'pendente';
}
export type Cobertura = CoberturaExportada | CoberturaOmitida;
export declare const COBERTURA_IFC: Record<TipoElemento, Cobertura>;
/** Prefixos de GlobalId do produto do tipo (vazio quando não há produto). */
export declare function prefixosDoTipo(kind: TipoElemento): readonly string[];
