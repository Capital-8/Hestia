/**
 * Dados do cartão de dicas da view Render (W17a) — módulo puro, sem React e sem DOM.
 *
 * As linhas de **Céu e luz do dia** são geradas de `ATALHOS_CEU` (W16c): se a tabela mudar, as
 * teclas mostradas mudam junto. O restante da lista é o que `render/camera/input.ts` implementa de
 * fato (órbita, pan, zoom, voo, atalhos de modo/câmera) e os botões reais do HUD/galeria. Nenhum
 * recurso inventado: item que não existe no código não entra aqui.
 *
 * As descrições são chaves de `editor/i18n/areas/render.ts` (`rv_dicas_*`), presentes nos sete
 * idiomas; a ordem de `gruposDicas` é a ordem de leitura do cartão (determinística).
 */

import type { Dict } from '../../../editor/i18n.ts';
import { ATALHOS_CEU, type AtalhoCeu, type TipoCeu } from '../../../render/camera/atalhosCeu.ts';

/** Chave i18n de uma linha/grupo (restrita ao dicionário real). */
export type ChaveDica = keyof Dict;
export type BotaoRato = 'esquerdo' | 'direito' | 'meio';
export type IdGrupoDicas = 'navegacao' | 'ceu' | 'captura' | 'rapidas';

/** Uma linha do cartão: teclas físicas e/ou botões do rato + descrição curta. */
export interface ItemDica {
  readonly id: string;
  /** Teclas/modificadores, na ordem de exibição (Ctrl, Alt, Shift). */
  readonly teclas: readonly string[];
  /** Botões do rato do gesto, quando houver. */
  readonly botoes?: readonly BotaoRato[];
  readonly descricao: ChaveDica;
}

export interface GrupoDicas {
  readonly id: IdGrupoDicas;
  readonly titulo: ChaveDica;
  readonly itens: readonly ItemDica[];
}

/** Chave i18n de cada tipo de céu (`ATALHOS_CEU` traz o rótulo da HUD, não o da dica). */
const DESCRICAO_CEU: Record<TipoCeu, ChaveDica> = {
  hora: 'rv_dicas_ceu_hora',
  data: 'rv_dicas_ceu_data',
  norte: 'rv_dicas_ceu_norte',
};

/** Modificadores na ordem canônica de exibição (independente da ordem dos campos). */
const MODIFICADORES: ReadonlyArray<{ campo: 'ctrl' | 'alt' | 'shift'; tecla: string }> = [
  { campo: 'ctrl', tecla: 'Ctrl' },
  { campo: 'alt', tecla: 'Alt' },
  { campo: 'shift', tecla: 'Shift' },
];

const BOTAO_RATO: Record<number, BotaoRato> = { 0: 'esquerdo', 1: 'meio', 2: 'direito' };

/** Teclas de um atalho de céu, derivadas dos booleanos da tabela (Ctrl, Alt, Shift). */
export function teclasDoAtalhoCeu(atalho: AtalhoCeu): string[] {
  return MODIFICADORES.filter((modificador) => atalho[modificador.campo]).map((modificador) => modificador.tecla);
}

/** Botão do rato de um atalho de céu; botão desconhecido devolve `undefined`. */
export function botaoDoAtalhoCeu(atalho: AtalhoCeu): BotaoRato | undefined {
  return BOTAO_RATO[atalho.botao];
}

/** Linhas da seção "Céu e luz do dia" geradas da tabela (nunca texto fixo). */
export function linhasCeu(tabela: readonly AtalhoCeu[] = ATALHOS_CEU): ItemDica[] {
  return tabela.map((atalho) => {
    const botao = botaoDoAtalhoCeu(atalho);
    return {
      id: `ceu-${atalho.tipo}`,
      teclas: teclasDoAtalhoCeu(atalho),
      ...(botao ? { botoes: [botao] } : {}),
      descricao: DESCRICAO_CEU[atalho.tipo],
    };
  });
}

/** Linhas fixas de navegação — cada uma corresponde a um ramo real de `input.ts`. */
const ITENS_NAVEGACAO: readonly ItemDica[] = [
  { id: 'nav-orbita', teclas: [], botoes: ['esquerdo'], descricao: 'rv_dicas_nav_orbita' },
  { id: 'nav-olhar', teclas: [], botoes: ['esquerdo', 'direito'], descricao: 'rv_dicas_nav_olhar' },
  { id: 'nav-pan', teclas: [], botoes: ['direito', 'meio'], descricao: 'rv_dicas_nav_pan' },
  { id: 'nav-roda', teclas: [], descricao: 'rv_dicas_nav_roda' },
  { id: 'nav-setas', teclas: ['←', '↑', '↓', '→'], descricao: 'rv_dicas_nav_setas' },
  { id: 'nav-zoom', teclas: ['+', '−'], descricao: 'rv_dicas_nav_zoom' },
  { id: 'nav-modos', teclas: ['1', '2'], descricao: 'rv_dicas_nav_modos' },
  { id: 'nav-wasd', teclas: ['W', 'A', 'S', 'D'], descricao: 'rv_dicas_nav_wasd' },
  { id: 'nav-qe', teclas: ['Q', 'E'], descricao: 'rv_dicas_nav_qe' },
  { id: 'nav-velocidade', teclas: ['Shift', 'Alt'], descricao: 'rv_dicas_nav_velocidade' },
  { id: 'nav-enquadrar', teclas: ['F'], descricao: 'rv_dicas_nav_enquadrar' },
  { id: 'nav-home', teclas: ['Home'], descricao: 'rv_dicas_nav_home' },
  { id: 'nav-escapar', teclas: ['Esc'], descricao: 'rv_dicas_nav_escapar' },
];

/** Linhas fixas de captura/galeria — só os atalhos e botões que existem no HUD. */
const ITENS_CAPTURA: readonly ItemDica[] = [
  { id: 'captura-imagem', teclas: ['Ctrl', 'Enter'], descricao: 'rv_dicas_captura_imagem' },
  { id: 'captura-galeria', teclas: ['G'], descricao: 'rv_dicas_captura_galeria' },
  { id: 'captura-pausa', teclas: ['P'], descricao: 'rv_dicas_captura_pausa' },
  { id: 'captura-pasta', teclas: [], descricao: 'rv_dicas_captura_pasta' },
];

/** Dicas rápidas verdadeiras para o código atual (exposição, painel e pasta de saída). */
const ITENS_RAPIDAS: readonly ItemDica[] = [
  { id: 'rapida-exposicao', teclas: [], descricao: 'rv_dicas_rapida_exposicao' },
  { id: 'rapida-ceu', teclas: [], descricao: 'rv_dicas_rapida_ceu' },
  { id: 'rapida-saida', teclas: [], descricao: 'rv_dicas_rapida_saida' },
  { id: 'rapida-galeria', teclas: [], descricao: 'rv_dicas_rapida_galeria' },
];

/**
 * Grupos do cartão, na ordem de leitura. A tabela de céu é injetável para o teste provar que a
 * dica acompanha `ATALHOS_CEU` em vez de repetir texto.
 */
export function gruposDicas(tabela: readonly AtalhoCeu[] = ATALHOS_CEU): GrupoDicas[] {
  return [
    { id: 'navegacao', titulo: 'rv_dicas_grupo_navegacao', itens: ITENS_NAVEGACAO },
    { id: 'ceu', titulo: 'rv_dicas_grupo_ceu', itens: linhasCeu(tabela) },
    { id: 'captura', titulo: 'rv_dicas_grupo_captura', itens: ITENS_CAPTURA },
    { id: 'rapidas', titulo: 'rv_dicas_grupo_rapidas', itens: ITENS_RAPIDAS },
  ];
}

/** Todas as chaves i18n usadas pelo cartão (grupos + itens), sem repetição. */
export function chavesDicas(grupos: readonly GrupoDicas[] = gruposDicas()): ChaveDica[] {
  const chaves = new Set<ChaveDica>();
  for (const grupo of grupos) {
    chaves.add(grupo.titulo);
    for (const item of grupo.itens) chaves.add(item.descricao);
  }
  return [...chaves];
}
