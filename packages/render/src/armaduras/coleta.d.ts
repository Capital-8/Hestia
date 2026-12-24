import { type Element, type Project } from '@hestia/model';
import { type ColetaArmaduras, type OpcoesColetaArmaduras } from './tipos.ts';
/** O elemento estrutural tem armadura efetiva no seu tipo/instância (sem gerar barras). */
export declare function elementoEstruturalTemArmadura(project: Project, element: Element): boolean;
/**
 * Coleta as barras paramétricas de todos os elementos estruturais do projeto que têm regras de armadura no tipo
 * (`gerarArmaduraEstrutural`), filtradas por nível, ocultação e ids. Determinística: elementos ordenados por id; a
 * ordem das barras é a do gerador. Não altera o projeto e nunca lança.
 */
export declare function coletarBarrasEstruturais(project: Project, opts?: OpcoesColetaArmaduras): ColetaArmaduras;
