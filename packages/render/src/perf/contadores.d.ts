/**
 * Contadores de desempenho do quadro (Fase 0.2, agente S1). Sem DOM, sem three: a matemática é pura e testável em Node.
 * Quem mede (o laço de desenho, a interceção do WebGL2, o PlanFrame) chama os métodos; o painel só lê `snapshot()`.
 *
 * Unidades: tempos em ms, triângulos por quadro, uploads em chamadas (e bytes quando o tamanho é conhecido).
 */
/** Camadas da planta que o `PlanFrame` pode refazer (ver `planFrame.ts`). */
export type CamadaRebuild = 'geometria' | 'sobreposicao' | 'grade' | 'guardaCorpo' | 'massa';
/** Estado do timer de GPU: mede, não mede, ou não há GPU (modo CPU). */
export type EstadoTimerGpu = 'disponivel' | 'indisponivel' | 'sem-gpu';
/** Resumo de uma amostra: mediana e p95 usam a mesma convenção do `perf-browser` (ordem ceil(q·n)). */
export interface Estatisticas {
    n: number;
    min: number;
    mediana: number;
    p95: number;
    media: number;
    max: number;
}
/** Um quadro concluído, como entra na janela móvel. */
export interface QuadroContadores {
    /** Índice do quadro desde o último `reset()` (1 no primeiro). */
    indice: number;
    /** Tempo de CPU gasto dentro do quadro (do `iniciarQuadro` ao `encerrarQuadro`). */
    ms: number;
    /** Tempo desde o início do quadro anterior; `null` no primeiro quadro. Serve de base para o FPS. */
    intervaloMs: number | null;
    drawCalls: number;
    triangulos: number;
    uploads: number;
    uploadBytes: number;
    rebuilds: number;
}
/** Fotografia serializável (JSON) do que foi medido até agora. */
export interface SnapshotPerf {
    ativo: boolean;
    backend: string | null;
    /** Relógio de parede da leitura (para ordenar arquivos de medição). */
    ts: number;
    fps: number | null;
    /** Nenhum quadro nos últimos `limiteOciosoMs` (o app só desenha quando algo muda). */
    ocioso: boolean;
    quadro: QuadroContadores | null;
    janela: {
        n: number;
        frameMs: Estatisticas | null;
        intervaloMs: Estatisticas | null;
        drawCalls: Estatisticas | null;
        triangulos: Estatisticas | null;
        uploads: Estatisticas | null;
        rebuilds: Estatisticas | null;
    };
    total: {
        quadros: number;
        drawCalls: number;
        triangulos: number;
        uploads: number;
        uploadBytes: number;
        rebuilds: number;
        commitsReact: number;
    };
    camadas: Record<CamadaRebuild, number>;
    gpu: {
        timer: EstadoTimerGpu;
        ms: number | null;
        nota?: string;
    };
    /** Métricas que este ambiente não conseguiu medir, com o motivo. */
    indisponiveis: string[];
}
export interface OpcoesContadores {
    /** Quantos quadros a janela móvel guarda (padrão 180: ~3 s a 60 fps). */
    janela?: number;
    /** Acima deste intervalo desde o último quadro, a vista está ociosa e o FPS não é reportado (padrão 500 ms). */
    limiteOciosoMs?: number;
}
/** Modos de desenho do WebGL (constantes fixas da API, não dependem do contexto). */
export declare const MODO_TRIANGLES = 4;
export declare const MODO_TRIANGLE_STRIP = 5;
export declare const MODO_TRIANGLE_FAN = 6;
/** Mediana, p95, média, mínimo e máximo de uma amostra; `null` sem valores finitos. */
export declare function estatisticas(valores: readonly number[]): Estatisticas | null;
/**
 * Triângulos de uma chamada de desenho. Pontos e linhas contam 0 (não são triângulos); `TRIANGLE_STRIP` e
 * `TRIANGLE_FAN` contam `n - 2`; `TRIANGLES` conta `n / 3`. `instancias` multiplica (desenho instanciado é uma draw call).
 */
export declare function triangulosDeDesenho(modo: number, contagem: number, instancias?: number): number;
/**
 * Acumulador de um quadro e da janela móvel. Quando inativo, todos os métodos são no-op e `snapshot()` devolve zeros:
 * o app com `?perf=0` não paga medição nenhuma.
 */
export declare class ContadoresPerf {
    private _ativo;
    private _backend;
    private readonly janelaMax;
    private readonly limiteOciosoMs;
    private anel;
    private prox;
    private preenchidos;
    private inicioQuadro;
    private inicioAnterior;
    private ultimoFim;
    private bucket;
    private ultimo;
    private totalQuadros;
    private totalDrawCalls;
    private totalTriangulos;
    private totalUploads;
    private totalUploadBytes;
    private totalRebuilds;
    private totalCommitsReact;
    private camadas;
    private gpuTimer;
    private gpuMs;
    private gpuNota;
    private indisponiveis;
    constructor(opcoes?: OpcoesContadores);
    get ativo(): boolean;
    get backend(): string | null;
    ativar(): void;
    /** Para de medir (os números já colhidos continuam legíveis até `reset()`). */
    desativar(): void;
    /**
     * Abre um quadro. Deve ser chamado no início do laço de desenho (rAF); `agora` é `performance.now()`.
     * Um quadro aberto e não fechado é descartado pelo próximo `iniciarQuadro`.
     */
    iniciarQuadro(agora: number): void;
    /** Fecha o quadro aberto e o coloca na janela móvel. Sem quadro aberto, não faz nada. */
    encerrarQuadro(agora: number): void;
    /** Uma draw call (e os triângulos que ela desenha). Chamado pela interceção do contexto ou pelo fallback do renderer. */
    contarDesenho(drawCalls?: number, triangulos?: number): void;
    /** Um upload de buffer (`bufferData`/`bufferSubData`/`writeBuffer`); `bytes` quando o tamanho é conhecido. */
    contarUpload(bytes?: number): void;
    /** Uma camada da planta refeita (`PlanFrame.update`). */
    contarRebuild(camada: CamadaRebuild): void;
    /** Um commit do React no ponto central instrumentado (`ViewportCanvas`). */
    contarCommitReact(): void;
    definirBackend(backend: string): void;
    /** Resultado do timer de GPU que ficou pronto (pode chegar alguns quadros depois da medição). */
    registrarGpuMs(ms: number): void;
    /** Estado do timer da GPU; um motivo entra na lista de indisponíveis. */
    marcarTimerGpu(estado: EstadoTimerGpu, motivo?: string): void;
    registrarIndisponivel(motivo: string): void;
    /** Volta os contadores a zero; mantém backend, estado do timer e a lista de indisponíveis. */
    reset(): void;
    /** Quadros da janela em ordem cronológica (do mais antigo ao mais recente). */
    private quadrosDaJanela;
    snapshot(): SnapshotPerf;
}
