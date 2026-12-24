import type { Project } from '@hestia/model';
import type { DesenhoDetalhe } from './tipos.ts';
import { type ContextoPilar } from './pilarContexto.ts';
import type { LancePilha } from './pilarPilha.ts';
import { type JanelaPilar } from './pilarRecorte.ts';
/**
 * Vista lateral do pilar por lances (H olhando pelo lado da largura em u, B pelo lado em v): toda a pilha na mesma
 * elevação, com o corpo cinza de cada lance, as barras como linhas grossas, os estribos como
 * traços curtos, os níveis nomeados com triângulo e cota, o pé-direito de cada lance e, à direita, as chamadas verticais.
 * Usa o mesmo eixo vertical do desenho dos lances (y = cota acima da base do lance mais baixo).
 */
export declare function desenharElevacaoPilha(project: Project, pilha: readonly LancePilha[], ctxs: readonly ContextoPilar[], vista: 'H' | 'B', rec: {
    alvo: number;
    numero: number;
    comFundacao: boolean;
    marcaBase?: string;
}, janela: JanelaPilar): DesenhoDetalhe;
