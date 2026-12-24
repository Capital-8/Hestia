import { type ElementoEstrutural, type Id, type Project } from '@hestia/model';
/**
 * Marcas exibidas nos detalhamentos e no navegador: a marca estrutural da peça (ou `mark` antigo) e, para quem não tem,
 * a marca automática por categoria na ordem da peça (L1, L2… nas lajes; P1, V1… nas demais). Nunca expõe o id interno.
 * Uma varredura por versão do projeto, em cache.
 */
export declare function marcasDeExibicao(project: Project): ReadonlyMap<Id, string>;
/** Marca exibida da peça no projeto (automática quando não tem marca); sem projeto cai no id para compatibilidade. */
export declare function marcaExibida(project: Project, e: ElementoEstrutural): string;
