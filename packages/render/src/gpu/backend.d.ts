/**
 * Política do backend gráfico (W1): ordem de fallback WebGPU → WebGL2 → CPU, restauração de contexto WebGL2 e
 * orçamento de recuperação. Sem three e sem DOM: `gpu.ts` executa o que está decidido aqui e os testes rodam em Node.
 *
 * Duas lições da sonda S0 estão codificadas neste arquivo:
 * 1. `restoreContext()` só pega depois de um `requestAnimationFrame`; uma tentativa síncrona deixa o 3D morto.
 * 2. O `GPUAdapter` do Chrome é de uso único: cada dispositivo novo pede adapter novo (feito em `gpu.ts`).
 */
export type CamadaGpu = 'webgpu' | 'webgl2' | 'cpu';
export type PreferenciaGpu = 'auto' | 'webgl2' | 'cpu';
export type EstadoRestauracao = 'nenhuma' | 'em-curso' | 'contexto' | 'dispositivo' | 'fallback';
export type EstadoTimer = 'disponivel' | 'indisponivel' | 'sem-gpu';
/** Uma tentativa de criar uma camada (o histórico fica no `?perf=1`, em `window.__hestiaGpu`). */
export interface TentativaGpu {
    camada: CamadaGpu;
    ok: boolean;
    motivo: string | null;
    ms: number;
}
/** Estado observável do backend: o que o `?perf=1` publica e o teste de recuperação lê. */
export interface EstadoGpu {
    atual: CamadaGpu | 'none';
    preferencia: PreferenciaGpu;
    tentativas: TentativaGpu[];
    /** Perdas de dispositivo/contexto desde o boot (inclui as recuperadas no lugar). */
    perdas: number;
    restauracao: EstadoRestauracao;
    /** Tentativas de `restoreContext()` da última restauração no lugar (0 quando não houve). */
    tentativasRestauracao: number;
    motivo: string | null;
    timer: EstadoTimer;
}
/** Ordem de preferência das camadas; CPU é sempre o fim da linha (`createGpu` devolve `null` e o app desenha em 2D). */
export declare const CAMADAS: readonly CamadaGpu[];
/** Quantos quadros o restore de contexto tenta antes de escalar (~6 quadros ≈ 100 ms a 60 Hz). */
export declare const MAX_TENTATIVAS_RESTORE = 6;
/** Recriações de dispositivo WebGPU permitidas dentro da janela antes de cair para WebGL2. */
export declare const MAX_RECRIACOES_WEBGPU = 2;
/** Reinícios de contexto WebGL2 (canvas novo) permitidos antes de cair para CPU. */
export declare const MAX_REINICIOS_WEBGL2 = 1;
/** Perdas rápidas demais: nem tenta restaurar no lugar, escala direto. */
export declare const MAX_PERDAS_JANELA = 6;
/** Passada a janela, o orçamento de recuperação volta ao zero (uma perda isolada por hora é normal). */
export declare const JANELA_RECUPERACAO_MS = 60000;
/** Recuo inicial antes de recriar a GPU depois de uma perda (ms). */
export declare const RECUO_GPU_BASE_MS = 250;
/** Teto do recuo exponencial da recuperação da GPU (ms). */
export declare const RECUO_GPU_MAX_MS = 4000;
/**
 * Recuo exponencial (ms) antes de tentar recriar o dispositivo/contexto: 250, 500, 1 s, 2 s, 4 s.
 * `perdas` é o contador da janela; zero/negativo devolve o recuo inicial e o teto limita a espera.
 */
export declare function recuoGpuMs(perdas: number): number;
/** Camadas a tentar, na ordem, para uma preferência. `auto` = WebGPU primeiro (usado por `?gpu=webgpu`). */
export declare function ordemDeFallback(preferencia: PreferenciaGpu): CamadaGpu[];
/** Próxima camada abaixo de `camada`, ou `null` se já é a última. */
export declare function proximaCamada(camada: CamadaGpu): CamadaGpu | null;
export interface OpcoesRestauracao {
    /** Chama `gl.restoreContext()` (ou equivalente). */
    tentar(): void;
    /**
     * Resolve `true` quando o contexto volta ou `false` no fim do prazo. A primeira chamada acontece **antes** da
     * primeira tentativa e deve esperar um quadro: a sonda S0 mostrou que o restore síncrono nunca pega.
     */
    esperarVoltar(prazoMs: number): Promise<boolean>;
    maxTentativas?: number;
    /** Prazo de cada tentativa (padrão 150 ms). Só conta quando o contexto não volta. */
    intervaloMs?: number;
    aoTentar?(tentativa: number): void;
}
export interface ResultadoRestauracao {
    estado: 'restaurado' | 'esgotado';
    tentativas: number;
}
/**
 * Tenta restaurar o mesmo contexto WebGL2. Cada tentativa chama `restoreContext()` **uma vez** e espera o evento
 * `webglcontextrestored` (ou o prazo); repetir a chamada a cada quadro reiniciava a restauração e nunca terminava.
 */
export declare function restaurarContexto(opcoes: OpcoesRestauracao): Promise<ResultadoRestauracao>;
export interface OpcoesGuarda {
    maxRecriacoesWebgpu?: number;
    maxReiniciosWebgl2?: number;
    maxPerdas?: number;
    janelaMs?: number;
    /** Relógio injetável para os testes; padrão `Date.now`. */
    agora?: () => number;
}
/**
 * Orçamento de recuperação por janela de tempo. Sem ele, um driver que perde o contexto em laço faria o app
 * reiniciar a GPU para sempre; com ele, a matriz termina em CPU e o usuário continua trabalhando em 2D.
 */
export declare class GuardaDeRecuperacao {
    private readonly maxWebgpu;
    private readonly maxWebgl2;
    private readonly maxPerdas;
    private readonly janelaMs;
    private readonly relogio;
    private recriacoesWebgpu;
    private reiniciosWebgl2;
    private perdas;
    private inicio;
    constructor(opcoes?: OpcoesGuarda);
    /** Zera a contagem quando a janela expirou; sem isso o orçamento seria vitalício. */
    private abrirJanela;
    registrarPerda(agora?: number): void;
    registrarRecriacaoWebgpu(agora?: number): void;
    registrarReinicioWebgl2(agora?: number): void;
    podeRecriarWebgpu(agora?: number): boolean;
    podeReiniciarWebgl2(agora?: number): boolean;
    /** Perdas demais na janela: o contexto está instável e restaurar no lugar só adia a queda. */
    podeRestaurarNoLugar(agora?: number): boolean;
    reiniciar(): void;
    get resumo(): {
        perdas: number;
        recriacoesWebgpu: number;
        reiniciosWebgl2: number;
    };
}
export type AcaoAposPerda = 'recriar-webgpu' | 'cair-webgl2' | 'reiniciar-webgl2' | 'cair-cpu';
/** Decide (e já consome o orçamento) o que fazer depois de uma perda que não pôde ser recuperada no lugar. */
export declare function decidirEscalonamento(camada: CamadaGpu, guarda: GuardaDeRecuperacao): AcaoAposPerda;
/** Preferência de boot que executa a ação decidida. */
export declare function preferenciaDaAcao(acao: AcaoAposPerda): PreferenciaGpu;
/** Cópia defensiva: quem lê (overlay, teste, `window.__hestiaGpu`) não mexe no estado vivo. */
export declare function estadoGpu(): EstadoGpu;
/** Reinicia o estado no começo do boot da tela (mantém a preferência pedida pela URL). */
export declare function reiniciarEstadoGpu(preferencia: PreferenciaGpu): void;
export declare function assinarEstadoGpu(ouvinte: (e: EstadoGpu) => void): () => void;
export declare function registrarTentativaGpu(tentativa: TentativaGpu): void;
export declare function definirBackendGpu(atual: CamadaGpu | 'none'): void;
export declare function registrarPerdaGpu(motivo: string): void;
export declare function definirRestauracaoGpu(restauracao: EstadoRestauracao): void;
export declare function registrarTentativaRestauracao(tentativa: number): void;
export declare function definirTimerGpu(timer: EstadoTimer): void;
