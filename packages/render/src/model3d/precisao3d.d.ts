/**
 * Precisão da vista 3D (Fase 2.7): diagnóstico de profundidade, de coordenadas de mundo (RTC) e da disponibilidade de
 * profundidade reversa. Não muda a imagem: mede o que a cena tem e devolve o que é seguro mudar.
 *
 * Decisão desta frente, com números: o z-fighting que aparece em projeto grande **não** é falta de bits de profundidade,
 * é geometria coplanar (piso sobre laje, camadas de parede no mesmo plano). Num buffer de 24 bits com plano próximo de
 * 0,5 m, a resolução a 100 m é ~1,2 mm e a 600 m é ~4 cm; reduzir o plano distante de 2000 m para ~500 m muda a resolução
 * em ~0,1 % (o plano próximo domina), então o ganho não justifica o risco de recortar o chão/névoa. O caminho que muda a
 * ordem de grandeza é a profundidade reversa (ou logarítmica), que depende do `WebGLRenderer` (`gpu.ts`, dono do R1/W1):
 * `precisao3d.ts` detecta `EXT_clip_control` e deixa o diagnóstico pronto para essa troca.
 */
/** Bits do buffer de profundidade padrão do WebGL2 (24 bits, sem stencil de 8). */
export declare const BITS_PROFUNDIDADE = 24;
/** Profundidade reversa: disponível quando o contexto expõe `EXT_clip_control` (o three exige a extensão). */
export declare const EXTENSAO_CLIP_CONTROL = "EXT_clip_control";
/** Diagnóstico de precisão de uma câmera em perspectiva. */
export interface DiagnosticoProfundidade {
    near: number;
    far: number;
    /** Relação far/near (quanto maior, pior a distribuição do buffer clássico). */
    relacao: number;
    bits: number;
    /** Menor distância distinguível (m) a 1 m, 10 m, 100 m e no plano distante. */
    resolucao: {
        em1m: number;
        em10m: number;
        em100m: number;
        noFar: number;
    };
    /** Câmera usa profundidade reversa (three: `camera.reversedDepth`). */
    reversa: boolean;
}
/**
 * Menor distância (m) que o buffer de profundidade distingue a `z` metros da câmera, no mapeamento clássico
 * `d = f/(f−n) · (1 − n/z)`: `Δz = (f−n)·z² / (f·n·(2^bits − 1))`. Perto do plano próximo a precisão é alta; longe, cai
 * com z².
 */
export declare function resolucaoProfundidade(z: number, near: number, far: number, bits?: number): number;
/** Diagnóstico de uma câmera: planos, relação, resolução em pontos de referência e profundidade reversa. */
export declare function diagnosticarProfundidade(camera: {
    near: number;
    far: number;
    reversedDepth?: boolean;
}, bits?: number): DiagnosticoProfundidade;
/** Se o contexto WebGL2 pode usar profundidade reversa (o three exige `EXT_clip_control`). */
export declare function clipControlDisponivel(gl: {
    getExtension(nome: string): unknown;
} | null | undefined): boolean;
/** Análise de rebase de origem (RTC) para um modelo numa caixa de mundo. */
export interface DiagnosticoOrigem {
    /** Maior coordenada absoluta da caixa (m). */
    maiorCoordenada: number;
    /** Resolução do float32 nessa coordenada (m): `|x| · 2^−23`. */
    resolucaoFloat32: number;
    /** A origem deve ser rebaseada para a cena manter precisão abaixo de `tolerancia`. */
    rebaseNecessario: boolean;
    /** Sugestão de origem local (centro da caixa, arredondado ao metro). */
    origemSugerida: {
        x: number;
        y: number;
        z: number;
    };
}
/**
 * RTC (rebased origin): com `float32`, a resolução absoluta cresce com a coordenada. Em projeto local (origem no próprio
 * prédio) a maior coordenada fica na casa das centenas de metros e a resolução é sub-milimétrica; um projeto georreferenciado
 * (UTM, ~5·10^5 m) perde precisão de centímetros e precisa de rebase. A cena não rebaseia sozinha (mudaria a origem do
 * picking e das cotas); o diagnóstico diz quando o rebase é necessário, para o dono da vista decidir.
 */
export declare function diagnosticarOrigem(caixa: {
    min: {
        x: number;
        y: number;
        z: number;
    };
    max: {
        x: number;
        y: number;
        z: number;
    };
} | null, tolerancia?: number): DiagnosticoOrigem;
