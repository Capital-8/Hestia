import * as THREE from 'three';
import type { Material, MaterialTextura } from '@hestia/model';
/**
 * Texturas por imagem no 3D (decisão 0056, parte "textura"). O render não baixa nada: quem hospeda a cena entrega os
 * mapas já carregados por um `TexturasProvedor3D`. A projeção é triplanar em coordenadas de mundo, com escala real em
 * metros: não depende de UV nas malhas (que o modelo não tem) e vale para malhas comuns e instanciadas.
 */
/** Mapas já carregados de uma textura (cada um opcional). `cor` em sRGB; `normal` em DirectX ('dx', padrão) ou OpenGL ('gl'). */
export interface MapasTextura3D {
    cor?: THREE.Texture;
    normal?: THREE.Texture;
    rugosidade?: THREE.Texture;
    convencaoNormal?: 'gl' | 'dx';
}
export interface TexturasProvedor3D {
    /** Mapas da textura, ou `undefined` enquanto carregam (a chamada pode iniciar o download). */
    obter(imagemId: string): MapasTextura3D | undefined;
    /** Sobe quando chega textura nova: entra na chave da cena para os materiais serem refeitos. */
    readonly versao: number;
    /** Sobe apenas para texturas de arquitetura/materiais (exclui folhagens de vegetação, que atualizam no lugar). */
    readonly versaoArquitetura?: number;
}
/** Parâmetros de mapeamento resolvidos (o que o shader recebe). */
export interface MapeamentoTextura {
    /** 1 / lado do ladrilho, em 1/m. */
    frequencia: number;
    /** cos e sen da rotação. */
    cos: number;
    sen: number;
    /** Deslocamento em unidades de textura (ladrilhos). */
    deslocamento: [number, number];
}
/** `MaterialTextura` → parâmetros do shader. Escala não positiva ou inválida cai em 1 m. */
export declare function mapeamentoDaTextura(t: Pick<MaterialTextura, 'escalaMetros' | 'rotacao' | 'deslocamento'>): MapeamentoTextura;
/** Parte da chave do material que identifica a textura aplicada (vazia sem textura carregada). */
export declare function chaveDaTextura(m: Material | undefined, provedor: TexturasProvedor3D | null): string;
/**
 * Onde a textura é fixada: `mundo` (a textura fica parada no espaço; certo para o modelo, que não gira) ou `objeto` (a textura
 * acompanha o objeto quando ele gira; certo para a prévia do material).
 */
export type EspacoTextura = 'mundo' | 'objeto';
/** Resultado da injeção: quais trechos do shader foram de fato substituídos (para teste e diagnóstico). */
export interface InjecaoTriplanar {
    vertex: boolean;
    cor: boolean;
    rugosidade: boolean;
    normal: boolean;
}
interface ShaderLike {
    uniforms: Record<string, {
        value: unknown;
    }>;
    vertexShader: string;
    fragmentShader: string;
}
export interface UniformesTriplanar {
    tpMap: {
        value: THREE.Vector4;
    };
    tpOff: {
        value: THREE.Vector2;
    };
    tpColor?: {
        value: THREE.Texture;
    };
    tpNormal?: {
        value: THREE.Texture;
    };
    tpRough?: {
        value: THREE.Texture;
    };
}
/** Injeta a projeção triplanar nos trechos do shader padrão do three. Puro sobre o texto; devolve o que foi trocado. */
export declare function injetarTriplanar(shader: ShaderLike, mapas: MapasTextura3D, map: MapeamentoTextura, uniformes?: UniformesTriplanar, espaco?: EspacoTextura): InjecaoTriplanar;
/** Prepara o mapa para repetição e filtragem de qualidade (a cor em sRGB). Idempotente. */
export declare function prepararMapa(t: THREE.Texture, cor: boolean, repetir?: boolean, anisotropia?: number): THREE.Texture;
/**
 * Aplica a textura ao material: projeção triplanar (cor, rugosidade e normal). A cor do material vira branca quando há
 * mapa de cor (a imagem é quem dá a cor). Devolve o próprio material.
 *
 * O three guarda o programa compilado POR MATERIAL pela chave `customProgramCacheKey` e só chama `onBeforeCompile` quando
 * a chave é nova para ele. Por isso: com os mesmos mapas, só os uniforms mudam (sem recompilar); quando o material troca
 * de programa e volta (com textura, sem ela, outros mapas), a chave leva a geração, para os uniforms serem refeitos.
 */
export declare function aplicarTexturaTriplanar<T extends THREE.MeshStandardMaterial>(mat: T, mapas: MapasTextura3D, textura: MaterialTextura, espaco?: EspacoTextura, escalaNormal?: number): T;
/** Tira a textura do material (volta ao programa padrão). Seguro de chamar sem textura aplicada. */
export declare function removerTexturaTriplanar<T extends THREE.MeshStandardMaterial>(mat: T): T;
export {};
