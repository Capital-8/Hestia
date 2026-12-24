import { type DetalhePlanta, type ResolucaoFamilia } from '@hestia/engine';
import { type Component, type ConjuntoSimbolos, type Id, type Lang, type ModoPlantaPlaca, type Project } from '@hestia/model';
export { estiloDoSistema } from './planEstiloSistema.ts';
import type { Espessura, FillOp, LabelOp, PlanTheme, StrokeOp } from './types.ts';
import { type EtiquetasMep } from '@hestia/model';
import { type EtiquetaMep } from './planEtiquetasMep.ts';
/** Abaixo desta largura de tela (px) o tubo vira linha simples; é uma regra de desenho, não de norma. */
export declare const LARGURA_MIN_PX = 4;
/** Traçado do eletroduto no piso na planta, na prancha e na impressão (exportado como DASHED no DXF da prancha). */
export declare const TRACEJADO_ELETRODUTO_PISO: [number, number];
export interface OpcoesTubo {
    /** Zoom da vista (px/m); ausente = escala adequada (duas linhas, sem eixo). */
    zoom?: number;
    /** Registra o limiar de zoom consultado (a chave da geometria passa a depender dele). */
    limiar?: (z: number) => void;
    /** Rótulo curto (DN e declividade) sobre o tubo. Desligado por padrão. */
    rotulo?: boolean;
    /** Etiquetas MEP ligadas (ficha F8). Com alguma ligada, o `rotulo` antigo não vale. */
    etiquetas?: EtiquetasMep;
    /** Escala do papel (1:N) para o texto da etiqueta em mm de papel. */
    escala?: number;
    /** Nome do sistema do tubo (árvore de sistemas), quando há. */
    sistema?: string;
    /** Prumada: o rótulo dela já diz tudo do trecho vertical, que não leva outra etiqueta. */
    prumadaRotulada?: boolean;
    /** Onde as etiquetas entram (a colisão é resolvida por quem junta a planta); ausente = saem em `labels`. */
    sink?: EtiquetaMep[];
    /** Conjunto de símbolos ativo desta vista; ausente = os símbolos das famílias. */
    conjuntoSimbolos?: ConjuntoSimbolos;
    /** Planta da vista (para o número da chamada da placa seguir a legenda da mesma vista). */
    planId?: Id;
    /** Opção da vista para as placas: face rebatida no plano (padrão) ou símbolo com código. */
    modoPlaca?: ModoPlantaPlaca;
    /** Idioma dos textos padrão das placas e das chamadas. */
    lang?: Lang;
    /** Prancha/PDF: placas sempre completas, sem a versão simplificada da tela afastada. */
    placaCompleta?: boolean;
    /** Família é eletroduto elétrico (categoria `eletroduto` na disciplina elétrica); ausente = deduz pela categoria resolvida. */
    eletrodutoEletrico?: boolean;
    /** Quadro da vista em metros do modelo (prancha/PDF): a anotação procura área livre já dentro dele. */
    quadro?: {
        minX: number;
        minY: number;
        maxX: number;
        maxY: number;
    };
    /** Espessura e cor da linha das instalações na tabela de penas; ausente = projeto sem a tabela. */
    penaRede?: Espessura & {
        color?: string;
    };
    /** Projeto da vista (para a geometria compartilhada das conexões); ausente = só tubos pelo caminho de corpos. */
    projeto?: Project;
    /** Trecho secundário de um percurso já anotado: não repete o rótulo do tubo (um por percurso). */
    semEtiquetaTubo?: boolean;
}
/** Contadores para os testes de fluidez: cálculos e acertos do desenho do tubo (classificação inclusa no mesmo cálculo). */
export declare function estatisticasTuboPlanta(): {
    calculos: number;
    acertos: number;
};
export declare function zerarEstatisticasTuboPlanta(): void;
/**
 * Fills, traços e textos do tubo/conexão na planta, ou `null` se o componente não é de corpos circulares tubo/conexão
 * (sem peças de marcenaria, sem corpo fora desses papéis). A classificação do eletroduto no piso entra no mesmo cálculo
 * guardado em cache do desenho.
 */
export declare function tuboNaPlanta(c: Component, res: Pick<ResolucaoFamilia, 'corpos' | 'pecas' | 'ligacoes'> & {
    categoria?: string;
}, theme: PlanTheme, detalhe: DetalhePlanta, sombreado: boolean, aramado: boolean, opc?: OpcoesTubo): {
    fills: FillOp[];
    strokes: StrokeOp[];
    labels: LabelOp[];
} | null;
