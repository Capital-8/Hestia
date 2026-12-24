import type { Id, Project } from '@hestia/model';
/**
 * Versões da planta por conteúdo: o guarda-corpo tem camada e chave próprias, então o resto da planta não pode mudar de chave quando só um
 * guarda-corpo muda (e vice-versa). O projeto é imutável com compartilhamento estrutural (o que não mudou mantém a identidade), então comparar
 * a identidade dos elementos basta e custa uma passada pela tabela.
 *
 * - `resto`: muda quando qualquer coisa que NÃO é guarda-corpo muda (paredes, lajes, escadas, níveis, vistas...).
 * - `global`: muda quando algo que o guarda-corpo lê fora dele muda (escadas e rampas hospedeiras, níveis, vistas, configurações).
 * - `porNivel`: muda quando um guarda-corpo do nível muda.
 * - `massa`: muda quando uma massa muda (ou algo do projeto que a camada lê: níveis, vistas, configurações). Massa não muda `resto`.
 */
export interface VersoesPlanta {
    resto: number;
    global: number;
    massa: number;
    porNivel: ReadonlyMap<Id, number>;
}
export declare function versoesDaPlanta(p: Project): VersoesPlanta;
/**
 * Os dois projetos diferem só em guarda-corpos, massas, terrenos e regiões de terreno (e no contador de ordem)? A vista (corte, junção, contornos,
 * planta) não lê nenhum deles: editar um terreno ou uma massa não refaz a resolução do nível (ficha V2).
 */
export declare function mesmoSemGuardaCorpo(a: Project, b: Project): boolean;
