import { type ArmaduraBarra, type Id, type PosicaoBarra, type Project } from '@hestia/model';
import type { Lang } from '../i18n.ts';
import { type PerfilCor } from './estilo.ts';
import { type FormaTrechos } from './formaTrechos.ts';
import type { DesenhoDetalhe } from './tipos.ts';
/**
 * Detalhe de dobramento de UMA posição de armadura: a barra desenvolvida no plano da dobra, em verdadeira grandeza
 * (nunca a projeção de uma vista), com a cota de cada trecho em cm, o ângulo de cada dobra, o raio, e embaixo a soma
 * dos trechos que fecha com o comprimento total. Em escala própria quando os trechos curtos ainda ficam legíveis; senão
 * os comprimentos são comprimidos (SEM ESCALA) e só os ângulos são reais.
 */
export declare function desenharDetalheDobramento(posicao: PosicaoBarra, barra: ArmaduraBarra, lang: Lang, perfil: PerfilCor, negativa?: boolean, variosPassos?: boolean, tirante?: boolean, escalaForcada?: number): DesenhoDetalhe | null;
/** As barras de cada posição (chave) do elemento. */
export declare function barrasPorPosicao(project: Project, elementoId: Id): Map<string, ArmaduraBarra[]>;
/**
 * Um detalhe de dobramento para cada posição distinta do elemento (reta, com dobra, estribo, gancho, desvio, pé de
 * arranque), agrupado junto da tabela de ferros. A tabela de ferros do app é a fonte: nada é recalculado aqui.
 */
export declare function desenhosDeDobramento(project: Project, elementoId: Id, lang: Lang, perfil: PerfilCor, negativas?: ReadonlySet<string>, escalaForma?: number): DesenhoDetalhe[];
export type { FormaTrechos };
/** Estribo retangular fechado por dois ganchos: ponta, quatro lados e ponta, com os ganchos a 135° ou 180°. */
export declare function ehEstriboComGanchos(f: FormaTrechos): boolean;
