import { type ArmaduraBarra, type Beam, type BeamType, type NegativaConferida, type PosicaoBarra, type Project, type VaoViga } from '@hestia/model';
import type { Lang } from '../i18n.ts';
import type { PapelTraco, PerfilCor } from './estilo.ts';
import type { OpcoesDetalhe } from './tipos.ts';
import { type ApoioViga, type BarraProjetada, type QuadroViga, type ZonaEstribo } from './vigaDados.ts';
/** Uma posição (N) de barra longitudinal ou de pele pronta para virar uma linha da elevação (tudo em m reais). */
export interface LinhaBarra {
    posicao: PosicaoBarra;
    /** Barras desta linha (mesma face e mesmo trecho). */
    quantidade: number;
    face: 'sup' | 'inf' | 'pele';
    sMin: number;
    sMax: number;
    /** Altura média da barra (m acima da face de baixo). */
    h: number;
    /** Pernas dobradas nas pontas (m); 0 = sem perna. Apontam para dentro da viga. */
    perna0: number;
    perna1: number;
    /** Trecho reto entre as dobras (m), medida do desenho. */
    retoM: number;
    /** Cotas escritas (cm): os trechos do detalhe de dobramento, com `perna0` do lado de `sMin`. `null` = só o detalhe descreve. */
    cotas: {
        reto: number;
        perna0?: number;
        perna1?: number;
    } | null;
    barraProj: BarraProjetada;
}
export interface PosicaoEstribo {
    posicao: PosicaoBarra;
    zonas: ZonaEstribo[];
    modelo: BarraProjetada;
}
export interface CorteViga {
    id: string;
    s: number;
    /** Vão a que o corte pertence (nas vigas com apoios intermediários). */
    vao?: number;
}
export interface ContextoViga {
    beam: Beam;
    tipo: BeamType;
    marca: string;
    /** Marca do título da elevação (com as vigas iguais). */
    tituloMarca: string;
    q: QuadroViga;
    apoios: ApoioViga[];
    /** Apoios intermediários (pilares e vigas de apoio que cruzam o eixo) e os vãos derivados, com os nomes `V1a`, `V1b`. */
    intermediarios: ApoioViga[];
    vaos: VaoViga[];
    /** Negativas lançadas conferidas com os apoios de hoje. */
    negativas: NegativaConferida[];
    barras: BarraProjetada[];
    /** Número da posição (N) de cada barra. */
    numeros: Map<ArmaduraBarra, number>;
    linhas: LinhaBarra[];
    estribos: PosicaoEstribo[];
    cortes: CorteViga[];
    lang: Lang;
    perfil: PerfilCor;
    coresTraco?: Readonly<Partial<Record<PapelTraco, string>>>;
    escalaElevacao: number;
    escalaCorte: number;
    escalaGanchos: number;
    avisos: string[];
}
/** Monta tudo o que os desenhos da viga leem do app; `null` quando o elemento não é uma viga. */
export declare function montarContextoViga(project: Project, beamId: string, opcoes?: OpcoesDetalhe): ContextoViga | null;
