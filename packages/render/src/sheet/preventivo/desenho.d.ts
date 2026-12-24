import { type SheetPoint, type ViewportParts } from '../types.ts';
export declare const TINTA = "#16181c";
export declare const CINZA = "#6b737d";
export declare const CINZA_CLARO = "#cfd4da";
export declare const VERMELHO = "#c0281d";
export declare const VERMELHO_CLARO = "#f1b9b3";
export declare const VERDE = "#14783a";
export declare const AZUL = "#1f5fa8";
export declare const AMARELO = "#f2c200";
export declare const PAPEL = "#ffffff";
/** Espessuras (mm de papel). */
export declare const TRACO_CORTE = 0.4;
export declare const TRACO = 0.25;
export declare const TRACO_FINO = 0.13;
/** Alturas de texto (mm de papel). */
export declare const TEXTO = 2.2;
export declare const TEXTO_GRANDE = 3;
export declare const TEXTO_PEQUENO = 1.7;
export interface Caixa {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}
export interface OpcoesTraco {
    w?: number;
    cor?: string;
    tracejado?: [number, number];
}
export interface OpcoesTexto {
    tamanho?: number;
    cor?: string;
    /** Alinhamento horizontal: 'c' centro, 'e' esquerda (padrão), 'd' direita. */
    alinhar?: 'c' | 'e' | 'd';
    rotacao?: number;
    /** Fundo retangular atrás do texto (cor; nas chamadas fica só no papel, sem contorno). */
    fundo?: string;
}
/** Largura estimada de um texto Helvetica (mm de papel): maiúsculas e dígitos mais largos que minúsculas. */
export declare function larguraTexto(texto: string, tamanho: number): number;
/** Formata uma cota em mm: "1,60 m" a partir de 1 m, "25 cm" abaixo disso, "8 mm" para o muito pequeno. */
export declare function formatarCota(mm: number, dec: ',' | '.'): string;
/** Altura em metros com duas casas ("1,20"), no separador do projeto. */
export declare function formatarMetros(mm: number, dec: ',' | '.'): string;
export declare class Desenho {
    readonly k: number;
    readonly dec: ',' | '.';
    readonly origem: SheetPoint;
    readonly out: ViewportParts;
    /** Caixa do desenho em mm reais (geometria) mais o que o texto ocupa no papel convertido de volta. */
    readonly caixa: Caixa;
    /**
     * @param k mm de papel por mm real (1 / escala)
     * @param origem posição do ponto local (0, 0) no papel
     */
    constructor(k: number, dec?: ',' | '.', origem?: SheetPoint);
    /** Ponto local (mm reais) → papel. */
    P(x: number, y: number): SheetPoint;
    private cobrir;
    linha(x0: number, y0: number, x1: number, y1: number, o?: OpcoesTraco): void;
    poli(pts: ReadonlyArray<readonly [number, number]>, fechada: boolean, o?: OpcoesTraco): void;
    /** Polígono preenchido, com contorno opcional (`borda: false` = sem contorno). */
    area(pts: ReadonlyArray<readonly [number, number]>, cor: string, borda?: OpcoesTraco | false): void;
    /** Retângulo de canto (x, y) com largura `w` e altura `h`. */
    ret(x: number, y: number, w: number, h: number, cor?: string, borda?: OpcoesTraco | false): void;
    /** Pontos de um círculo ou arco (graus, anti-horário). */
    arco(cx: number, cy: number, r: number, a0?: number, a1?: number, passos?: number): Array<[number, number]>;
    circulo(cx: number, cy: number, r: number, cor?: string, borda?: OpcoesTraco | false): void;
    /** Retângulo com cantos arredondados (raio `r` em mm reais). */
    retArredondado(x: number, y: number, w: number, h: number, r: number, cor?: string, borda?: OpcoesTraco | false): void;
    texto(x: number, y: number, txt: string, o?: OpcoesTexto): void;
    /** Texto em várias linhas (separadas por \n), de cima para baixo, a partir de (x, y) em mm reais. */
    bloco(x: number, y: number, txt: string, o?: OpcoesTexto): number;
    /**
     * Texto numa posição em PAPEL relativa a um ponto real: o `rotulo` acompanha o ponto (que muda com a escala) mas mantém
     * a distância e o tamanho do texto no papel.
     */
    rotulo(x: number, y: number, dxPapel: number, dyPapel: number, txt: string, o?: OpcoesTexto): void;
    /** Linha de chamada: do ponto real (x, y) até o texto, deslocado em papel; o texto fica no fim da linha. */
    chamada(x: number, y: number, dxPapel: number, dyPapel: number, txt: string, o?: OpcoesTexto): void;
    /** Pontinho de chamada (círculo cheio de 0,5 mm de papel). */
    ponto(x: number, y: number): void;
    /** Seta cheia: ponta em (x, y), apontando na direção `ang` (graus), comprimento e abertura em mm de papel. */
    seta(x: number, y: number, ang: number, cor?: string, comp?: number, larg?: number): void;
    /**
     * Cota horizontal entre x0 e x1, com a linha em y e o texto acima dela. `ext` (mm reais) leva as linhas de chamada até o
     * objeto (de `yObj` até y), quando dado. O texto é a medida (ou o texto dado) e fica a 0,9 mm de papel da linha.
     */
    cotaH(x0: number, x1: number, y: number, o?: {
        texto?: string;
        yObj0?: number;
        yObj1?: number;
        lado?: 1 | -1;
        tamanho?: number;
    }): void;
    /** Cota vertical entre y0 e y1, com a linha em x e o texto girado ao lado dela (`lado` 1 = texto à direita da linha, -1 = à esquerda). */
    cotaV(y0: number, y1: number, x: number, o?: {
        texto?: string;
        xObj0?: number;
        xObj1?: number;
        lado?: 1 | -1;
        tamanho?: number;
    }): void;
    /** Hachura de 45° no retângulo (x, y, w, h), com `passo` em mm de papel. */
    hachuraRet(x: number, y: number, w: number, h: number, passo?: number, cor?: string, espessura?: number, inverso?: boolean): void;
    /** Retângulo hachurado (corte de alvenaria): fundo branco, contorno e hachura. */
    corteAlvenaria(x: number, y: number, w: number, h: number): void;
    /** Retângulo de concreto: pontos esparsos em grade deslocada (corte de concreto). */
    corteConcreto(x: number, y: number, w: number, h: number): void;
    /** Brita: círculos pequenos deterministas em retângulo. */
    corteBrita(x: number, y: number, w: number, h: number): void;
    /** Solo natural: traços diagonais curtos num retângulo (sem contorno). */
    corteSolo(x: number, y: number, w: number, h: number): void;
    /** Linha do piso acabado com o símbolo de terreno (traços oblíquos abaixo). */
    piso(x0: number, x1: number, y?: number): void;
    /** Eixo (traço e ponto) de x0 a x1 / y0 a y1. */
    eixo(x0: number, y0: number, x1: number, y1: number): void;
    /** Notas em lista, abaixo do desenho (posição em papel: 5 mm abaixo da caixa), alinhadas à esquerda da caixa. */
    notas(linhas: readonly string[], tamanho?: number): void;
    /** Título do quadro (em papel) logo acima do ponto: texto grande e traço sob ele. */
    titulo(x: number, y: number, txt: string): void;
    /** Caixa do desenho vazia (nada desenhado)? */
    get vazio(): boolean;
}
