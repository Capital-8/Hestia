import { type Id, type Project } from '@hestia/model';
/**
 * Caixa de tudo o que aparece do nível (paredes, escadas, rampas, guarda-corpos, lajes, pisos, forros, telhados...), com
 * 0,5 m de folga, para "enquadrar tudo". Vem da extensão do modelo (`extensaoDoModelo`), nunca só das paredes.
 */
export declare function levelBox(p: Project, levelId: Id): {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
} | null;
/**
 * Caixa para enquadrar a planta na vista: a de `levelBox` mais as cotas. A linha de cota fica deslocada das paredes
 * (`offset`), então sem ela o "Enquadrar" cortava as cotas da borda e deixava a barra de escala por cima delas.
 */
export declare function levelFrameBox(p: Project, levelId: Id, comLotes?: boolean): {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
} | null;
/** Como `levelFrameBox`, mas sem terreno, regiões nem lote: a obra e as cotas (é o que a vista de prancha mostra). */
export declare function obraFrameBox(p: Project, levelId: Id): {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
} | null;
/**
 * Caixa em planta para gerar as elevações: a do nível ativo (`levelFrameBox`, com cotas) unida à extensão do MODELO
 * INTEIRO, porque a elevação desenha todos os pavimentos. Sem parede nenhuma, o que existir (escada, guarda-corpo, laje,
 * telhado...) define os limites; null só quando não há nada que apareça em elevação.
 */
export declare function elevationFrameBox(p: Project, levelId: Id): {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
} | null;
