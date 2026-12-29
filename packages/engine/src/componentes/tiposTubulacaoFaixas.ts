import { notaDe, type Project } from '@hestia/model';
import { catalogoDaSerie, familiaDaPecaNoCatalogo } from './catalogoConexoes.ts';
import { CONEXOES_POR_DOMINIO, type RegrasConexao } from './conexoesAutomaticas.ts';
import { reaplicarTipo, type PlanoTrocaPeca } from './trocaPeca.ts';
import { sobreporRegras } from './tiposTubulacaoEdicao.ts';
import { tipoDaFamiliaDeTubo, type FaixaDeDn, type TipoTubulacao } from './tiposTubulacao.ts';

/*
 * Preferência de roteamento por faixa de DN e declividade padrão por tipo (ficha M30). Funções puras: o projeto `p` traz as edições do
 * usuário (`Project.tiposTubulacaoEdicoes`) e as notas (`Project.notasProjeto`); sem `p` valem só os padrões da tabela de tipos.
 */

type ProjetoLeve = Pick<Project, 'tiposTubulacaoEdicoes' | 'notasProjeto'>;

/** A faixa que contém o DN (mm, intervalo fechado); a primeira em caso de sobreposição (a edição do projeto não admite sobreposição). */
export function faixaDoDn(faixas: readonly FaixaDeDn[] | undefined, dn: number): FaixaDeDn | undefined {
  return faixas?.find((f) => dn >= f.dnMin && dn <= f.dnMax);
}

/** Troca a luva das regras pela alternativa do catálogo quando a série não vende a pedida nessa bitola. */
function comLuvaDoCatalogo(regras: RegrasConexao | null, tuboId: string, dn: number): RegrasConexao | null {
  if (!regras || regras.luva === '') return regras;
  const escolhida = familiaDaPecaNoCatalogo(catalogoDaSerie(tuboId), 'luva', [dn], regras.luva);
  return escolhida === null || escolhida === regras.luva ? regras : { ...regras, luva: escolhida };
}

/**
 * Regras de conexão do trecho de tubo `tuboId` com DN `dn` (mm): as do tipo (com as edições do projeto) e, por cima, as da faixa que
 * contém o DN. `null` se o tipo é sem conexões; sem tipo, as fixas do domínio. Texto vazio na faixa = o tipo não oferece essa peça nesse DN.
 */
export function regrasDoTuboParaDn(tuboId: string, dominio: string, dn: number, p?: ProjetoLeve): RegrasConexao | null {
  const tipo = tipoDaFamiliaDeTubo(tuboId, p);
  if (tipo?.semConexoes) return null;
  if (!tipo) return CONEXOES_POR_DOMINIO[dominio] ?? null;
  const faixa = faixaDoDn(tipo.faixas, dn);
  return comLuvaDoCatalogo(faixa ? sobreporRegras(tipo.regras, faixa.regras) : tipo.regras, tuboId, dn);
}

/**
 * Regras para o traçado com conexões na ferramenta Tubo (ficha 031): num tipo `semConexoes` (corrugado flexível), usa as regras
 * rígidas da biblioteca quando existem; nos demais é o próprio `regrasDoTuboParaDn`.
 */
export function regrasDeTracadoDoTuboParaDn(tuboId: string, dominio: string, dn: number, p?: ProjetoLeve): RegrasConexao | null {
  const tipo = tipoDaFamiliaDeTubo(tuboId, p);
  if (!tipo?.semConexoes) return regrasDoTuboParaDn(tuboId, dominio, dn, p);
  const base = tipo.regrasRigidas;
  if (!base) return null;
  const faixa = faixaDoDn(tipo.faixas, dn);
  return comLuvaDoCatalogo(faixa ? sobreporRegras(base, faixa.regras) : base, tuboId, dn);
}

/**
 * Declividade padrão (%, com sinal do traçado: negativa desce) do tipo para o DN `dn`, ou `null` se o tipo não declara.
 * Ordem: edição do projeto, nota de projeto do tipo (`declividadeNota`), valor fixo da tabela.
 */
export function declividadeDoTipo(tipo: TipoTubulacao | undefined, dn: number, p?: ProjetoLeve): number | null {
  if (!tipo) return null;
  const editada = p?.tiposTubulacaoEdicoes?.[tipo.id]?.declividadePadrao;
  if (editada !== undefined) return editada;
  if (tipo.declividadeNota) {
    const nota = p ? notaDe(p, tipo.declividadeNota.chave(dn)) : Number.NaN;
    if (Number.isFinite(nota)) return tipo.declividadeNota.sinal * Math.abs(nota);
  }
  return tipo.declividadePadrao ?? null;
}

/** Declividade padrão (%) do trecho de tubo `tuboId` com DN `dn`; `null` se o tipo não tem (água fria, eletroduto, famílias sem tipo). */
export function declividadePadraoDoTubo(tuboId: string, dn: number, p?: ProjetoLeve): number | null {
  return declividadeDoTipo(tipoDaFamiliaDeTubo(tuboId, p), dn, p);
}

/**
 * Plano para aplicar as regras do tipo do tubo `tuboId` (com as edições do projeto) em toda a rede ligada: cada conexão passa para a peça
 * que o tipo indica para a função dela (`reaplicarTipo`, ficha M10). Puro: quem chama executa os comandos do plano numa transação.
 */
export function reaplicarTipoNaRede(p: Project, tuboId: string): PlanoTrocaPeca {
  const tipo = tipoDaFamiliaDeTubo(tuboId, p);
  return reaplicarTipo(p, tipo?.id);
}
