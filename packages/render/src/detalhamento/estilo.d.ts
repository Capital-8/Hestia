/**
 * Estilo único do detalhamento estrutural (só apresentação): corpo de texto, espessuras de linha em mm de papel, cores
 * (com variante monocromática) e formatação de números. Todo desenho do gerador (viga agora; pilar, sapata etc. nas
 * próximas fases) lê as medidas daqui: nenhuma espessura, corpo de texto ou decimal literal fora deste arquivo.
 */
import type { Lang } from '../i18n.ts';
/** Perfil de cor: `mono` = tinta preta única (prancha/PDF); `cor` = uma cor por papel (tela). */
export type PerfilCor = 'mono' | 'cor';
/** Papéis de traço do detalhamento; também servem de `role` dos traços e definem a ordem das camadas. */
export type PapelTraco = 'contorno-concreto' | 'estribo' | 'estribo-corte' | 'barra-interna' | 'barra-pele' | 'eixo' | 'barra'
/** Família de armadura com cor própria: arranque da fundação (a continuidade/transpasse usa o papel 'barra'). */
 | 'barra-arranque'
/** Armadura negativa da viga (sobre apoio) e tirante do bloco: famílias com cor própria. */
 | 'barra-negativa' | 'barra-tirante' | 'forma' | 'cota' | 'lider' | 'simbolo-corte' | 'titulo' | 'tabela';
/** Da camada de baixo para a de cima: o concreto vem antes das barras, e cotas/chamadas por último. */
export declare const ORDEM_CAMADAS: readonly PapelTraco[];
export declare const ESTILO_DESENHO_DETALHAMENTO: {
    /** Corpo do texto em mm de papel: um só para chamadas e cotas (>= 2,0 mm); título 1,6 vez maior. */
    readonly texto: {
        readonly corpoMm: 3.4;
        readonly tituloMm: 7;
        readonly subtituloMm: 4.6;
        readonly notaMm: 2.8;
    };
    /** Espessura de cada papel de linha, em mm de papel (a barra é sempre mais grossa que o contorno do concreto). */
    readonly linhaMm: {
        'contorno-concreto': number;
        estribo: number;
        'estribo-corte': number;
        'barra-interna': number;
        'barra-pele': number;
        eixo: number;
        barra: number;
        'barra-arranque': number;
        'barra-negativa': number;
        'barra-tirante': number;
        forma: number;
        cota: number;
        lider: number;
        'simbolo-corte': number;
        titulo: number;
        tabela: number;
    };
    /** Eixo traço-ponto (mm de papel): traço, vão, ponto, vão. */
    readonly tracoPontoMm: {
        readonly traco: 6;
        readonly vao: 1.4;
        readonly ponto: 0.5;
    };
    /** Marca de cota (barra inclinada) e dimensões fixas dos símbolos, em mm de papel. */
    readonly simbolo: {
        readonly tiqueCotaMm: 1.3;
        readonly setaMm: 1.8;
        readonly marcaCorteMm: 4.5;
        readonly ancoragemMm: 1.2;
        readonly pontoMinMm: 0.65;
        readonly barraSecaoMinMm: 0.4;
        readonly rupturaMm: 1.6;
        readonly extensaoCotaMm: 1.2;
    };
    /** Casas decimais: cotas e comprimentos em cm inteiros, sem unidade; bitola com 1 casa e ponto decimal. */
    readonly decimais: {
        readonly cotaCm: 0;
        readonly bitola: 1;
    };
    /** Fator médio de largura de um caractere em relação ao corpo (para estimar caixas de texto). */
    readonly larguraCaractere: 0.56;
};
/** Cores por papel; o concreto é sempre claro e sólido (nunca hachura). */
export interface PaletaDetalhe {
    papel: string;
    concreto: string;
    contorno: string;
    barra: string;
    barraInterna: string;
    estribo: string;
    estriboCorte: string;
    pele: string;
    cota: string;
    texto: string;
    eixo: string;
    lider: string;
    /** Cor do título do elemento e das vistas. */
    titulo: string;
    /** Barra que vem de outro lance/elemento (continuação): contorno só, sem preenchimento. */
    continuacao: string;
    /** Arranque da fundação (a continuidade/transpasse tem a cor da barra do pilar). */
    arranque: string;
    /** Negativa da viga e tirante do bloco. */
    negativa: string;
    tirante: string;
}
export declare const PALETAS: Record<PerfilCor, PaletaDetalhe>;
export declare function corDoPapel(p: PaletaDetalhe, papel: PapelTraco): string;
/** Metros reais (ou qualquer unidade de 1 m) para cm inteiros, o formato das cotas ("609", "29"). */
export declare const cmDe: (m: number) => number;
/** Texto de cota em cm, sem unidade e sem separador decimal. */
export declare const textoCota: (m: number) => string;
/** Símbolo decimal do idioma: vírgula, exceto em inglês (o mesmo critério das chamadas da tabela de ferros). */
export declare const simboloDecimal: (lang?: Lang) => "," | ".";
/** Cota de trecho em cm: inteiro, ou com meio centímetro no símbolo decimal do idioma. */
export declare const textoTrecho: (cm: number, lang?: Lang) => string;
/** Número com `casas` casas fixas e o símbolo decimal do idioma. */
export declare const numeroNoIdioma: (v: number, casas: number, lang?: Lang) => string;
/** Bitola com 1 casa ("ø10.0" ou "ø10,0" conforme o idioma), igual ao da chamada de barra da tabela de ferros. */
export declare const textoBitola: (bitolaMm: number, lang?: Lang) => string;
/** Espaçamento em cm: inteiro quando fecha, senão até 2 casas sem zeros à direita. */
export declare const textoEspacamento: (cm: number, lang?: Lang) => string;
/** Altura x largura da seção em cm inteiros ("15 x 60", largura primeiro, como nas folhas de projeto). */
export declare const textoSecao: (larguraM: number, alturaM: number) => string;
/** Largura estimada de um texto, em mm de papel. */
export declare const larguraTextoMm: (texto: string, corpoMm: number) => number;
/** Cota de forma desdobrada em cm sem unidade: inteiro quando fecha, senão 1 casa ("9.5"), nunca arredondada. */
export declare const textoCotaMm: (mm: number, lang?: Lang) => string;
