import { type ArmaduraBarra, type Beam, type BeamType, type Column, type Project } from '@hestia/model';
/**
 * Leitura dos dados do app para o desenho da viga: quadro de projeção (mundo para s ao longo do eixo, n lateral e h acima
 * da face de baixo), apoios, barras projetadas e zonas de estribo. Nada aqui calcula armadura: só reposiciona as barras
 * que o gerador do app já produziu.
 */
export interface PontoVista {
    /** Posição ao longo do eixo (m, 0 no apoio inicial). */
    s: number;
    /** Deslocamento lateral (m, positivo à esquerda do sentido a para b). */
    n: number;
    /** Altura acima da face de baixo da viga (m). */
    h: number;
}
export interface QuadroViga {
    L: number;
    z0: number;
    altura: number;
    proj: (p: readonly [number, number, number]) => PontoVista;
}
export declare function quadroDaViga(project: Project, beam: Beam, tipo: BeamType): QuadroViga;
export interface ApoioViga {
    /** Pilar ou viga de apoio (as pontas são sempre pilares quando há pilar sob a ponta). */
    tipo?: 'pilar' | 'viga';
    /** Posição do eixo do apoio ao longo da viga (m). */
    s: number;
    /** Largura do apoio ao longo da viga (m). */
    larguraM: number;
    nome: string;
}
/** Pilares que apoiam as pontas da viga (o mais próximo de cada ponta, se a ponta cai na pegada dele). */
export declare function colunasDeApoio(project: Project, beam: Beam): [Column | null, Column | null];
/** Apoios da viga com a largura do pilar medida ao longo do eixo; vigas sem pilar na ponta não têm apoio nela. */
export declare function apoiosDaViga(project: Project, beam: Beam, L: number): ApoioViga[];
export interface BarraProjetada {
    barra: ArmaduraBarra;
    pts: PontoVista[];
}
export declare function projetarBarras(q: QuadroViga, barras: readonly ArmaduraBarra[]): BarraProjetada[];
/** Ponto (n, h) em que a barra cruza o plano de corte em `s`; `null` se a barra não passa por ele. */
export declare function cruzamentoNoCorte(b: BarraProjetada, s: number): {
    n: number;
    h: number;
} | null;
export interface ZonaEstribo {
    /** Número de estribos da zona. */
    n: number;
    sIni: number;
    sFim: number;
    /** Espaçamento medido entre estribos (m); 0 com um só estribo. */
    passoM: number;
    barras: BarraProjetada[];
}
/** Agrupa estribos (ordenados por s) em zonas de espaçamento constante. */
export declare function zonasDeEstribo(estribos: readonly BarraProjetada[]): ZonaEstribo[];
/**
 * Espaçamento nominal (cm) a escrever na faixa de uma zona de estribos: o da regra quando o passo medido fica a menos
 * de 10% dele; senão (zona com espaçamento próprio) o passo medido arredondado a 0,5 cm. Só apresenta o que o app gerou.
 */
export declare function espacamentoNominalCm(z: ZonaEstribo, regraCm: number | undefined): number | undefined;
/** Apoios intermediários (pilares e vigas de apoio que cruzam o eixo), no formato dos apoios do desenho. */
export declare function apoiosIntermediariosDoDesenho(project: Project, beam: Beam): ApoioViga[];
