import type { FacePeca } from '@hestia/model';
import type { Malha, PecaResolvida } from '@hestia/engine';
import { BufferGeometry } from 'three';
export type NivelDetalhe3d = 'grosso' | 'medio' | 'fino';
export declare const COR_VAZIO = 4886745;
export declare const COR_PADRAO = 14203275;
/** Converte "#rrggbb" num inteiro; devolve null quando o texto não é um hexadecimal válido. */
export declare function corDoTexto(texto: string): number | null;
/**
 * Cor (inteiro 0xRRGGBB) de uma peça. Regras, em ordem: peça vazia → 0x4a90d9; `materiais[p.material]` se existir (texto "#rrggbb");
 * senão por papel: porta e frente_gaveta 0xe9d6b4; tampo 0x8c6a4a; fundo 0xb9b2a6; rodape 0xc9a97a; qualquer outro 0xd8b98b.
 * Determinística; nunca lança.
 */
export declare function corDaPeca(p: PecaResolvida, materiais?: Readonly<Record<string, string>>): number;
/** Ordem fixa das faces na geometria (o índice do grupo é a posição nesta lista). */
export declare const ORDEM_FACES: readonly FacePeca[];
/**
 * Cor de UMA face: a aparência da face vence, depois a da peça e, por fim, a cor por papel. É o que o visualizador usa
 * nos materiais por face (0.2.9).
 */
export declare function corDaFace(p: PecaResolvida, face: FacePeca, materiais?: Readonly<Record<string, string>>): number;
/**
 * Deslocamento (m) de uma peça na vista explodida. `fator` 0..1 (fora disso é limitado); distância base D = 0,25 m × fator.
 * `centro` = centro da caixa da família. Por papel: lateral → ±X (para −X se o centro X da peça está à esquerda de `centro[0]`,
 * senão +X) de D; porta e frente_gaveta → −Y de 1,2·D; fundo → +Y de D; tampo e topo → +Z de D; base e rodape → −Z de 0,5·D;
 * demais papéis → zero. Com fator 0 devolve [0,0,0] para todos.
 */
export declare function deslocamentoDeExplosao(p: PecaResolvida, fator: number, centro: readonly [number, number, number]): [number, number, number];
/**
 * Filtro de visibilidade por nível de detalhe e portas. `portas` falso esconde porta e frente_gaveta. Detalhe: 'fino' mostra tudo;
 * 'medio' esconde travessa e rodape; 'grosso' mostra só lateral, base, topo, tampo, porta, frente_gaveta e painel. Peça vazia é sempre visível.
 */
export declare function pecaVisivel(p: PecaResolvida, detalhe: NivelDetalhe3d, portas: boolean): boolean;
/** Geometria do three a partir da malha: `position`, `normal`, UV (0.2.9) e `index`; grupos por face quando há `faceDoTriangulo`. */
export declare function geometriaDaMalha(m: Malha): BufferGeometry;
/** Esfera que envolve as peças não vazias (centro da caixa e metade da diagonal). Sem peças: centro [0,0,0], raio 1. */
export declare function esferaDeEnquadramento(pecas: readonly PecaResolvida[]): {
    centro: [number, number, number];
    raio: number;
};
/** Distância da câmera para a esfera caber na tela: `raio / sin(min(fovV, fovH) / 2)` com `fovH = 2·atan(tan(fovV/2)·aspecto)`, mais 10% de folga. */
export declare function distanciaDeEnquadramento(raio: number, fovVerticalGraus: number, aspecto: number): number;
