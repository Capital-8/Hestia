import type { LigacaoResolvida } from '@hestia/engine';
import * as THREE from 'three';
/** Comprimento da seta (m). */
export declare const COMPRIMENTO_SETA_LIGACAO = 0.12;
/** Espessura do disco e da placa (m). */
export declare const ESPESSURA_MARCA_LIGACAO = 0.004;
/** Piso de raio/meia-medida (m): a ligação sempre aparece, mesmo com medida 0 resolvida. */
export declare const MINIMO_MARCA_LIGACAO = 0.01;
/** Fator de escala do marcador sob o cursor: a alça "+" cresce no hover. */
export declare const ESCALA_ALCA_HOVER = 1.45;
/** Metade do "+" (m) desenhado no ponto de ligação: a alça é maior que a marca da seção. */
export declare const COMPRIMENTO_ALCA_LIGACAO = 0.075;
export interface MarcadorLigacao {
    forma: 'disco' | 'placa';
    /** Raio do disco (m); 0 na placa. */
    raio: number;
    /** Largura e altura da placa (m); 0 no disco. */
    largura: number;
    altura: number;
}
/** Forma e medidas (m) do marcador de uma ligação resolvida. */
export declare function marcadorDaLigacao(ligacao: LigacaoResolvida): MarcadorLigacao;
/** Meia-medida do "+" (m) para a ligação: nunca menor que o piso e acompanha o DN/medida da seção. */
export declare function meiaAlcaDaLigacao(marcador: MarcadorLigacao): number;
/** Marcadores das ligações na cena (um grupo por ligação). Sem WebGL nos testes: só usa objetos do three. */
export declare class LigacoesNaCena {
    readonly grupo: THREE.Group<THREE.Object3DEventMap>;
    private visuais;
    /** Recria os marcadores. Devolve quantas ligações entraram na cena. Lista vazia limpa. */
    definir(ligacoes: readonly LigacaoResolvida[], selecionada: string | null): number;
    /** Realça a ligação de `id` (brilho próprio); `hover` destaca a alça sob o cursor e mostra o "+" maior. */
    realcar(id: string | null, hover?: string | null): void;
    /** Quantos marcadores estão na cena (para teste e conferência). */
    quantidade(): number;
    /** Remove e libera a geometria e os materiais dos marcadores atuais. */
    limpar(): void;
    destruir(): void;
}
