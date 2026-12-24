import type { Vec2 } from '@hestia/geom';
import type { PlanDrawList } from '../plan/types.ts';
import { type PaletaDetalhe, type PapelTraco, type PerfilCor } from './estilo.ts';
import type { CaixaDesenho } from './tipos.ts';
export interface OpcoesTexto {
    fontMm?: number;
    center?: boolean;
    cor?: string;
}
export interface CaixaTextoMm {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
}
/** Caixa aproximada de um texto em coordenadas do desenho (mesma largura estimada de `Pincel.texto`). */
export declare function caixaDoTexto(p: Pincel, at: Vec2, texto: string, opts?: OpcoesTexto): CaixaTextoMm;
export declare function caixasSeCruzam(a: CaixaTextoMm, b: CaixaTextoMm, folga?: number): boolean;
/**
 * Construtor de desenho em coordenadas do elemento (metros reais, y para cima) com as medidas de apresentação em mm de
 * papel da escala do desenho. Acumula fills/strokes/labels no formato `PlanDrawList` e calcula a caixa do conteúdo.
 * O texto fica com a linha de base em `at` (a convenção da prancha); `center` centra na horizontal.
 */
export declare class Pincel {
    readonly escala: number;
    readonly perfil: PerfilCor;
    readonly paleta: PaletaDetalhe;
    private readonly fills;
    private readonly strokes;
    private readonly labels;
    private readonly caixas;
    private minX;
    private minY;
    private maxX;
    private maxY;
    constructor(escala: number, perfil?: PerfilCor);
    /** Milímetros de papel para a unidade do desenho (m reais): 1 mm de papel em 1:50 = 0,05 m. */
    m(mm: number): number;
    /** Unidade do desenho (m) para mm de papel. */
    mm(m: number): number;
    private cresce;
    /** Garante que o ponto fique dentro da caixa do desenho (reserva espaço sem desenhar nada). */
    reservar(p: Vec2): void;
    /** Traço de um papel (espessura e cor do estilo único). `mm` sobrescreve só a espessura. */
    linha(papel: PapelTraco, pts: readonly Vec2[], opts?: {
        closed?: boolean;
        mm?: number;
        cor?: string;
    }): void;
    /** Segmento simples. */
    seg(papel: PapelTraco, a: Vec2, b: Vec2, opts?: {
        mm?: number;
        cor?: string;
    }): void;
    /** Preenchimento sólido de um polígono (sem hachura). */
    preencher(pts: readonly Vec2[], cor: string): void;
    /** Círculo cheio (barra em corte); o raio sai em mm de papel quando a barra real seria menor que o mínimo legível. */
    ponto(c: Vec2, raioRealM: number, cor: string): void;
    /** Pontos de um arco (graus, anti-horário), do ângulo `a0` ao `a1`. */
    pontosArco(c: Vec2, r: number, a0: number, a1: number, passos?: number): Vec2[];
    /** Arco de ângulo (cota angular) com seta no fim: do ângulo `a0` ao `a1` (graus, anti-horário), raio em mm de papel. */
    arcoAngular(c: Vec2, raioMm: number, a0: number, a1: number): void;
    /** Seta cheia com a ponta em `ponta` apontando para `dir` (vetor unitário). */
    seta(ponta: Vec2, dir: Vec2, papel?: PapelTraco, tamMm?: number): void;
    /** Legenda de famílias: uma amostra de traço (na cor/espessura do papel) e o nome, em coluna a partir de (x0, yTopo). */
    legenda(x0: number, yTopo: number, itens: readonly {
        papel: PapelTraco;
        nome: string;
    }[]): void;
    /** Texto com a linha de base em `at`. */
    texto(at: Vec2, texto: string, opts?: OpcoesTexto): void;
    /** Texto centrado ou à esquerda logo ACIMA de uma linha horizontal em `y`. */
    textoSobre(x: number, y: number, texto: string, opts?: OpcoesTexto): void;
    /** Texto logo ABAIXO de uma linha horizontal em `y`. */
    textoSob(x: number, y: number, texto: string, opts?: OpcoesTexto): void;
    /** Eixo traço-ponto (fino) entre dois pontos. */
    tracoPonto(a: Vec2, b: Vec2): void;
    /** Tique de cota (barra inclinada a 45°) em `p`. */
    tique(p: Vec2): void;
    /**
     * Cota horizontal em cm entre `x0` e `x1` na altura `y`, com o valor SOBRE a linha. Linhas de extensão opcionais até
     * `yRef` (altura da geometria cotada).
     */
    cotaH(x0: number, x1: number, y: number, texto: string, opts?: {
        yRef?: number;
        abaixo?: boolean;
    }): void;
    /** Cota vertical em cm entre `y0` e `y1` na posição `x`, com o valor ao lado (texto horizontal). */
    cotaV(y0: number, y1: number, x: number, texto: string, opts?: {
        lado?: 'esq' | 'dir';
        xRef?: number;
    }): void;
    /**
     * Texto girado 90 graus (lê de baixo para cima), centrado em `yMid` e com o corpo do texto centrado em `x` (+ `lado`
     * para afastar). Tela e folha ancoram o texto girado de modos diferentes (tela pelo centro, folha pela linha de base);
     * o ponto vai a meio caminho, então os dois ficam a menos de meio corpo do alvo. Rotação anti-horária, como nas duas.
     */
    textoVertical(x: number, yMid: number, texto: string, opts?: {
        fontMm?: number;
        cor?: string;
    }): void;
    /** Texto girado `graus` (anti-horário), centrado em `c`. */
    textoGirado(c: Vec2, graus: number, texto: string, opts?: {
        fontMm?: number;
        cor?: string;
    }): void;
    /** Cota vertical em cm entre `y0` e `y1` na posição `x`, com o valor girado ao lado da linha (como a chamada vertical das barras). */
    cotaVTextoVertical(y0: number, y1: number, x: number, texto: string, opts?: {
        lado?: 'esq' | 'dir';
        fontMm?: number;
        limites?: [number, number];
    }): void;
    /** Cota vertical com setas nas pontas (cota de lance/pé-direito): linha, setas cheias e o valor ao lado. */
    cotaVSetas(y0: number, y1: number, x: number, texto: string, opts?: {
        lado?: 'esq' | 'dir';
    }): void;
    /**
     * Quebra do elemento (como nas referências): duas curtas linhas em zigue-zague cruzando a largura de `x0` a `x1`, com a
     * faixa entre elas aberta (o concreto não continua), sem linha horizontal longa.
     */
    quebra(x0: number, x1: number, y: number): void;
    /** Linha de ruptura horizontal em zigue-zague entre `x0` e `x1` na altura `y`. */
    ruptura(x0: number, x1: number, y: number, papel?: PapelTraco): Vec2[];
    /** Linha de ruptura vertical em zigue-zague entre `y0` e `y1` na posição `x` (mesmo símbolo da horizontal). */
    rupturaV(x: number, y0: number, y1: number, papel?: PapelTraco): Vec2[];
    /**
     * Título `NOME` com a escala logo abaixo, a partir do canto superior esquerdo em `at`. O título do ELEMENTO (`P1`, `V2`)
     * vai grande, em cor de título e sem sublinhado; o das vistas (`VISTA H`, `SEÇÃO A-A`) é menor e sublinhado.
     */
    titulo(at: Vec2, nome: string, textoEscala: string, opts?: {
        center?: boolean;
        elemento?: boolean;
    }): void;
    caixa(): CaixaDesenho;
    /** Lista de desenho com as camadas na ordem do estilo (concreto, eixos, estribos, barras, formas, cotas, chamadas). */
    /** Caixas de todos os textos já escritos (para os rótulos novos não se sobreporem). */
    caixasDeTexto(): readonly CaixaTextoMm[];
    colideTexto(caixa: CaixaTextoMm, folga?: number): boolean;
    /**
     * Escreve o texto no primeiro candidato cuja caixa não cruza nenhum texto já posto (ou no de menos colisões,
     * quando nenhum está livre). Devolve a caixa escolhida. Útil para chamadas e rótulos de peças com muitos textos.
     */
    textoEmLugar(texto: string, candidatos: readonly Vec2[], opts?: OpcoesTexto, folga?: number): CaixaTextoMm;
    lista(): PlanDrawList;
}
