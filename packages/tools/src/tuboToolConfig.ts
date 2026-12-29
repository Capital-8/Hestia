import { idTuboDoProjeto } from '@hestia/engine';
import { familiaDaBiblioteca, type Id, type Project } from '@hestia/model';
import { ehFamiliaDeTrechoDeTubo } from './tuboApoio.ts';
import type { ModoCota } from './tuboPrumada.ts';

/** Família de tubo de reserva: usada quando o projeto não tem o tubo real de nenhum domínio (`CONEXOES_POR_DOMINIO`, ficha F1). */
export const FAMILIA_TUBO_PADRAO = 'tubo-padrao';

/** Tubo real do domínio esgoto (ficha F1/F1b): carregado da biblioteca MEP quando o projeto não tem nenhum tubo. */
export const FAMILIA_TUBO_BIBLIOTECA = 'fam_tubo_esgoto';

/**
 * Ajustes da ferramenta que o painel `TuboProperties` edita: DN em mm, altura (z) dos pontos clicados em m e declividade (ficha M2) em %:
 * com valor, o ponto final fica a `declividade` % da distância em planta acima (positiva) ou abaixo (negativa) do inicial. 0 = nível.
 * `modoCota` (ficha B4): como desenhar um trecho entre cotas diferentes com declividade 0 (ver `tuboPrumada.ts`).
 */
export const opcoesTubo: OpcoesTraco = { dn: 50, z: 0, declividade: 0, modoCota: 'subir_primeiro' };

/**
 * Famílias da biblioteca que NÃO são trechos contínuos de tubo: o pontalete de entrada é uma peça vertical acabada (altura própria,
 * abraçadeira) e entra como componente avulso, não pelo traçado da ferramenta Tubo.
 */
export const FAMILIAS_FORA_DO_TRACO_DE_TUBO: ReadonlySet<string> = new Set(['fam_eletroduto_entrada_pontalete']);

/** A família pode ser traçada como trecho contínuo na ferramenta Tubo? (fora as peças acabadas como o pontalete). */
export const ehFamiliaDeTuboContinuo = (id: string): boolean => !FAMILIAS_FORA_DO_TRACO_DE_TUBO.has(id);

/** Ajustes do traçado (o painel edita): `familiaId` só vale para ferramentas com família própria (Eletroduto). */
export interface OpcoesTraco { dn: number; z: number; declividade: number; modoCota: ModoCota; familiaId?: string; /** Eletroduto: mostra bucha/arruela/conector no ponto de ligação com a caixa ou quadro. */ mostrarConexoes?: boolean; /** Ficha M30: vale a declividade padrão do tipo (notas de projeto) no lugar de `declividade`. O painel liga; digitar um valor desliga. */ usarDeclividadePadrao?: boolean; /** Eletroduto (ficha fix-embutido): partindo de um ponto na parede, seguir embutido dentro da espessura. Padrão ligado no Eletroduto. */ embutido?: boolean; /** Duto retangular: largura L (mm) da seção; ausente usa o tipo padrão (300 ou o DN que casa com um tipo). */ dutoLargura?: number; /** Duto retangular: altura A (mm) da seção; ausente usa o tipo padrão (200). */ dutoAltura?: number }

/**
 * O que muda de uma ferramenta de traçado para outra (ficha C3): Tubo e Eletroduto usam o MESMO motor (`TuboTool`). `luvaEmLinha`:
 * trechos em linha reta ganham a luva do tipo (eletroduto vem em varas); `avisosDepois` devolve avisos do projeto já gravado.
 */
export interface ConfigTraco {
  id: string;
  nome: string;
  hint: string;
  opcoes: OpcoesTraco;
  familiaInicial: (fams: Project['componentFamilies'], escolhida: string | undefined) => string;
  luvaEmLinha: boolean;
  /** Ficha C8a: o trecho sai e chega de frente para a direção das entradas de caixa/dispositivo (`tuboCaminho.ts`). */
  respeitaEntradas?: boolean;
  avisosDepois?: (p: Project, ids: Id[]) => string[];
  /** Chave da dica do traçado 3D (padrão `tl_3d_pipe_hint`; o Duto usa `tl_3d_duto_hint`). */
  dica3d?: 'tl_3d_duto_hint';
}

export const CONFIG_TUBO: ConfigTraco = {
  id: 'tubo',
  nome: 'Tubo',
  hint: 'Tubo: clique o ponto inicial e o final (Shift trava no eixo; digite o comprimento e Enter). Esc encerra a cadeia.',
  opcoes: opcoesTubo,
  familiaInicial: (fams, escolhida) => {
    // A escolha da ferramenta Componente (um móvel, um aparelho) fica nas opções: só vale aqui se for um trecho de tubo.
    const f = escolhida === undefined ? undefined : (fams?.[escolhida] ?? familiaDaBiblioteca(escolhida));
    if (escolhida !== undefined && (!f || ehFamiliaDeTrechoDeTubo(f))) return escolhida;
    return idTuboDoProjeto(fams) ?? (fams?.[FAMILIA_TUBO_PADRAO] ? FAMILIA_TUBO_PADRAO : FAMILIA_TUBO_BIBLIOTECA);
  },
  luvaEmLinha: true,
};
