/** Leitura e escrita no localStorage que nunca lançam: navegador sem armazenamento segue funcionando. */
export declare function safeGet(k: string): string | null;
export declare function safeSet(k: string, v: string): void;
export declare function safeRemove(k: string): void;
/** Chave do autosave (projeto em andamento, restaurado ao abrir o app). */
export declare const AUTOSAVE_KEY = "hestia.autosave.v1";
/**
 * Cópia do último documento que foi SALVO (pasta da biblioteca ou arquivo entregue). Comparar com o autosave é o que
 * diz se há trabalho não salvo de verdade: depois de um Ctrl+S os dois são idênticos e a tela inicial não oferece
 * "recuperar".
 */
export declare const AUTOSAVE_SALVO_KEY = "hestia.autosave.salvo.v1";
/** Existe um autosave guardado neste navegador. */
export declare const hasAutosave: () => boolean;
/** O tutorial já foi fechado uma vez neste navegador. */
export declare const tutorialSeen: () => boolean;
export declare const markTutorialSeen: () => void;
