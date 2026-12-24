import { GuardaDeRecuperacao, type PreferenciaGpu } from './backend.ts';
import { type GpuContext } from './contexto.ts';
import { type Lang } from '../i18n.ts';
export interface GpuResult {
    gpu: GpuContext;
    canvas: HTMLCanvasElement;
}
/**
 * GPU na ordem da preferência: `auto` = WebGPU → WebGL2 → CPU, `webgl2` = WebGL2 → CPU (default do app), `cpu` = CPU.
 * Cada tentativa usa um canvas novo (um canvas aceita um único tipo de contexto) e cada dispositivo WebGPU pede
 * adapter novo. Devolve `null` quando só resta a CPU: quem chama desenha a planta em Canvas2D.
 */
export declare function createGpu(newCanvas: () => HTMLCanvasElement, prefer?: PreferenciaGpu, lang?: Lang): Promise<GpuResult | null>;
/** Plano de recuperação pronto para o app: para onde bootar e o que mostrar na barra de status. */
export interface PlanoDeRecuperacao {
    prefer: PreferenciaGpu;
    status: string;
}
export declare function planejarRecuperacao(camada: 'webgpu' | 'webgl2', motivo: string, guarda: GuardaDeRecuperacao, lang?: Lang): PlanoDeRecuperacao;
/** `?perf=1`: estado do backend + gatilhos de perda para o teste de recuperação. Fora do perf, não existe. */
export declare function publicarDepuracaoGpu(gpu: GpuContext | null): void;
export declare function limparDepuracaoGpu(): void;
export interface ResultadoMontagemGpu {
    gpu: GpuResult | null;
    canvas: HTMLCanvasElement;
}
export interface OpcoesControladorGpu {
    host: HTMLElement;
    preferencia: PreferenciaGpu;
    /** Antes de cada tentativa: o app solta referências ao backend anterior e invalida as cenas. */
    aoLimpar(): void;
    /** Depois do boot: o app guarda o resultado, liga sombras e redesenha. */
    aoMontar(resultado: ResultadoMontagemGpu): void;
    aoStatus(status: string): void;
    /** Idioma das mensagens de status e do `aria-label` do canvas (padrão `'pt'`). */
    lang?: Lang;
    novoCanvas?(): HTMLCanvasElement;
    guarda?: GuardaDeRecuperacao;
}
export interface ControladorGpu {
    iniciar(): Promise<void>;
    /** O desenho lançou: WebGPU desce para WebGL2 (com limite); em outro backend, não muda nada. */
    falhouRender(): void;
    dispose(): void;
}
/**
 * Ciclo de vida do backend: boot pela matriz de fallback, perda/recuperação e troca de canvas. Fica fora do React
 * para o `ViewportCanvas` só ligar/desligar e para a política ser a mesma em qualquer tela que use GPU.
 */
export declare function criarControladorGpu(opcoes: OpcoesControladorGpu): ControladorGpu;
