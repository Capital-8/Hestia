import { TIPOS_TUBULACAO, type TipoTubulacao } from '@hestia/engine';
import { familiaDaBiblioteca } from '@hestia/model';
import { TuboTool, type ConfigTraco, type OpcoesTraco } from './tuboTool.ts';
import type { ToolEnv } from './types.ts';

/*
 * Ferramenta Bandeja (ficha M53): o MESMO motor de traçado do Tubo e do Eletroduto (`TuboTool`), configurado para o primeiro tipo
 * de eletrocalha (`TIPOS_ELETROCALHA`, via `TIPOS_TUBULACAO`) (a M30 define as regras: reta, curva 90° e tê). Cliques sucessivos desenham a linha; cada mudança de
 * direção ganha curva, cada derivação ganha tê, partir de uma ponta aberta liga na peça. Larguras e cota vêm da barra de opções
 * (`opcoesBandeja`): aqui o campo `dn` do motor carrega a LARGURA da bandeja (mm), a bitola do tipo; a altura segue o tipo.
 * Sem tipo de eletrocalha registrado (M30 ausente), o motor não acha regras e o traçado é recusado com a explicação padrão.
 */

/** Família da bandeja reta (a mesma da biblioteca de eletrocalhas). */
export const FAMILIA_BANDEJA = 'fam_eletrocalha_reta';

/** Largura (mm) inicial: a primeira bitola do primeiro tipo de eletrocalha; 100 mm se o tipo ainda não existe. */
export function larguraInicialDaBandeja(): number {
  return tipoDeEletrocalha()?.bitolas?.[0] ?? 100;
}

/** Primeiro tipo de tubulação de eletrocalha (o que a M30 registra); `undefined` enquanto ele não existe. */
export function tipoDeEletrocalha(): TipoTubulacao | undefined {
  return TIPOS_TUBULACAO.find((t) => /eletrocalha/.test(t.id) || String(t.dominio) === 'eletrocalha');
}

/** A família é o trecho reto de algum tipo de eletrocalha. */
function ehFamiliaDeBandeja(id: string | undefined): id is string {
  return id !== undefined && TIPOS_TUBULACAO.some((t) => String(t.dominio) === 'eletrocalha' && t.regras.tubo === id);
}

/** Ajustes que a barra de opções edita: largura (mm), cota (m, 0 = a do ponto) e modo de cota. */
export const opcoesBandeja: OpcoesTraco = { dn: larguraInicialDaBandeja(), z: 0, declividade: 0, modoCota: 'subir_primeiro', familiaId: FAMILIA_BANDEJA };

export const CONFIG_BANDEJA: ConfigTraco = {
  id: 'bandeja',
  nome: 'Bandeja',
  hint: 'Bandeja: clique o ponto inicial e o seguinte (cada mudança de direção ganha curva; clique numa bandeja para derivar com tê; Shift trava no eixo). Esc encerra a cadeia.',
  opcoes: opcoesBandeja,
  familiaInicial: (fams, escolhida) => {
    // Só famílias de eletrocalha: a escolha que ficou de outra ferramenta (família conhecida que não é trecho dela) não vale aqui.
    if (ehFamiliaDeBandeja(escolhida)) return escolhida;
    if (escolhida !== undefined && !fams?.[escolhida] && !familiaDaBiblioteca(escolhida)) return escolhida;
    return ehFamiliaDeBandeja(opcoesBandeja.familiaId) ? opcoesBandeja.familiaId : FAMILIA_BANDEJA;
  },
  luvaEmLinha: false,
  respeitaEntradas: true,
};

export class BandejaTool extends TuboTool {
  constructor(env: ToolEnv, cfg: ConfigTraco = CONFIG_BANDEJA) {
    super(env, cfg);
  }
}
