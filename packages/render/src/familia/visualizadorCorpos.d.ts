import { type CorpoResolvido } from '@hestia/engine';
import * as THREE from 'three';
import { type NivelDetalhe3d } from './logica.ts';
import { type ContextoAparenciaPecas } from './visualizadorPecas.ts';
export declare class CorposNaCena {
    readonly grupo: THREE.Group<THREE.Object3DEventMap>;
    private visuais;
    private malhas;
    private readonly indiceDoObjeto;
    private selecionados;
    private sobrevoados;
    /** Opacidade própria do material do catálogo (ex.: voil) por malha: o controle de opacidade nunca a torna mais opaca. */
    private opacidadeMaterial;
    /** Recria as malhas dos corpos. Lista vazia: não chama `malhaDosCorpos` (custo zero para famílias sem corpos). */
    definir(corpos: readonly CorpoResolvido[], materiais: Readonly<Record<string, string>>, opacidade: number, detalhe: NivelDetalhe3d, contexto?: ContextoAparenciaPecas): void;
    /** Corpo visível mais próximo sob o raio já preparado (índice da lista de `definir` e distância em metros), ou `null`. */
    corpoSobRaio(raycaster: THREE.Raycaster): {
        indice: number;
        distancia: number;
    } | null;
    /**
     * Realce por corpo: `selecionados` ganham brilho azul e contorno; `sobrevoados` (mouse em cima) ganham um brilho azul mais claro e sem contorno.
     * Índices da lista de `definir`; `[]` limpa. Só mexe no brilho do material: cor e textura seguem as do material do corpo.
     */
    definirRealce(selecionados: readonly number[], sobrevoados: readonly number[]): void;
    private aplicarRealce;
    /** Há alguma malha de corpo na cena? */
    temMalha(): boolean;
    /** Esfera de enquadramento dos corpos visíveis na cena, ou `null` sem malha. */
    esfera(): {
        centro: [number, number, number];
        raio: number;
    } | null;
    /** Opacidade 0.1..1 dos corpos sólidos (o fantasma vazio fica em 0,35). */
    definirOpacidade(opacidade: number): void;
    definirDetalhe(detalhe: NivelDetalhe3d): void;
    /** Remove e libera as malhas atuais. */
    limpar(): void;
    destruir(): void;
}
