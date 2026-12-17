import { tipoDaFamiliaDeTubo } from '@hestia/engine';
import { isComponent, type Component, type Familia, type Project, type ProjectStore } from '@hestia/model';
import { textoDaTroca, trocarBitolaDoTubo, trocarDnDaPeca, type AmbienteTroca } from '@hestia/tools';

/*
 * Troca de bitola pelo painel de propriedades (fase 3, ficha B3): para QUALQUER tubo (família com tipo de tubulação, ou a
 * família genérica da biblioteca), editar o DN (pelo tipo da família ou pelo parâmetro `DN`) chama o planejador e o aplicador do motor
 * de rede, em vez de só gravar o valor: as conexões do tubo são trocadas, ganham redução ou saem com alerta. Para PEÇA em linha
 * (registro, tê, joelho) o DN também passa pelo motor (`trocarDnDaPeca`): o tubo mantém o DN, a peça muda e entram as reduções dos dois
 * lados. Qualquer outra família segue o caminho de sempre (`tratado: false`).
 */

/** Resultado da tentativa: `tratado` = o painel não deve gravar nada por conta própria; `recusa` = motivo (nada mudou); `mensagem` = texto de status. */
export interface ResultadoDaTrocaNoPainel {
  tratado: boolean;
  recusa?: string;
  mensagem: string;
}

const NAO_TRATADO: ResultadoDaTrocaNoPainel = { tratado: false, mensagem: '' };

const ambienteDe = (store: ProjectStore): AmbienteTroca => ({ project: () => store.project, exec: (c) => store.exec(c), transaction: (rotulo, fn) => store.transaction(rotulo, fn) });

/** Família de tubo/eletroduto: a categoria manda; família antiga sem categoria ainda é reconhecida pelo tipo de tubulação. */
export function ehFamiliaDeTuboParaBitola(p: Project, familiaId: string): boolean {
  const familia = p.componentFamilies?.[familiaId];
  if (!familia) return tipoDaFamiliaDeTubo(familiaId) !== undefined;
  return familia.categoria === 'tubulacao' || familia.categoria === 'eletroduto' || tipoDaFamiliaDeTubo(familiaId) !== undefined;
}

/** O componente único da seleção, se for tubo de família com tipo de tubulação. */
export function tuboComTipoDeTubulacao(p: Project, componentes: readonly Component[]): Component | null {
  const c = componentes.length === 1 ? componentes[0] : undefined;
  return c && isComponent(p.elements[c.id]) && tipoDaFamiliaDeTubo(c.familyId) !== undefined ? c : null;
}

/** O componente único da seleção, se for tubo/eletroduto de QUALQUER família (inclusive a genérica da biblioteca). */
export function tuboDaSelecao(p: Project, componentes: readonly Component[]): Component | null {
  const c = componentes.length === 1 ? componentes[0] : undefined;
  return c && isComponent(p.elements[c.id]) && ehFamiliaDeTuboParaBitola(p, c.familyId) ? c : null;
}

/**
 * Tipo que o campo "Tipo" deve mostrar para um tubo: o tipo cujo DN é o DN ATUAL da instância (valor próprio ou tipo), e não
 * "Padrão da família" quando o trecho foi criado sem tipo (é o que a ferramenta Ligar faz). `null` para seleção que não é um tubo.
 */
export function tipoQueMostraODn(p: Project, familia: Familia, componentes: readonly Component[]): string | null {
  const c = componentes.length === 1 ? componentes[0] : undefined;
  if (!c || !isComponent(p.elements[c.id]) || !ehFamiliaDeTuboParaBitola(p, c.familyId)) return null;
  const dn = dnDaInstancia(familia, c);
  if (dn === null) return c.typeId;
  return familia.tipos.find((t) => t.valores.DN === dn)?.id ?? c.typeId;
}

/** O componente único da seleção, se for peça de conexão com `DN` próprio (registro em linha, tê, joelho; nunca tubo). */
export function pecaComDn(p: Project, componentes: readonly Component[]): Component | null {
  const c = componentes.length === 1 ? componentes[0] : undefined;
  if (!c || !isComponent(p.elements[c.id])) return null;
  const fam = p.componentFamilies?.[c.familyId];
  if (!fam || fam.categoria === 'tubulacao' || fam.categoria === 'eletroduto') return null;
  if ((fam.ligacoes?.length ?? 0) === 0) return null;
  const temDn = fam.parametros.some((q) => q.id === 'DN') || fam.tipos.some((t) => typeof t.valores.DN === 'number');
  return temDn ? c : null;
}

/** DN (mm) que o tipo `typeId` da família define (`null` = padrão da família); `null` se não define. */
export function dnDoTipo(familia: Familia, typeId: string | null): number | null {
  const dn = familia.tipos.find((t) => t.id === (typeId ?? familia.tipoPadrao))?.valores.DN;
  return typeof dn === 'number' ? dn : null;
}

/** DN atual da instância: valor próprio, senão o do tipo. */
function dnDaInstancia(familia: Familia, c: Component): number | null {
  return typeof c.values?.DN === 'number' ? c.values.DN : dnDoTipo(familia, c.typeId);
}

/** Troca o DN do tubo ou da peça única da seleção para `novoDn`; seleção que não é tratada segue o painel (NAO_TRATADO). */
export function trocarDnPeloPainel(store: ProjectStore, componentes: readonly Component[], novoDn: number): ResultadoDaTrocaNoPainel {
  if (!Number.isFinite(novoDn)) return NAO_TRATADO;
  const tubo = tuboDaSelecao(store.project, componentes);
  if (tubo) {
    const r = trocarBitolaDoTubo(ambienteDe(store), tubo.id, novoDn);
    if (!r.ok) return { tratado: true, recusa: r.recusa, mensagem: textoDaTroca(r) };
    return { tratado: true, mensagem: [`Bitola do tubo trocada para DN ${novoDn}.`, ...r.mensagens].join(' ') };
  }
  const peca = pecaComDn(store.project, componentes);
  if (!peca) return NAO_TRATADO;
  const r = trocarDnDaPeca(ambienteDe(store), peca.id, novoDn);
  if (!r.ok) return { tratado: true, recusa: r.recusa, mensagem: r.recusa ?? '' };
  return { tratado: true, mensagem: [`DN da peça trocado para DN ${novoDn}.`, ...r.mensagens].join(' ') };
}

/** Mesma troca, a partir do tipo escolhido no seletor: só age quando o tipo muda o DN do tubo ou da peça. */
export function trocarTipoPeloPainel(store: ProjectStore, componentes: readonly Component[], familia: Familia, typeId: string | null): ResultadoDaTrocaNoPainel {
  const dn = dnDoTipo(familia, typeId);
  if (dn === null) return NAO_TRATADO;
  const tubo = tuboDaSelecao(store.project, componentes);
  if (tubo) {
    const atual = tubo.values?.DN ?? dnDoTipo(familia, tubo.typeId);
    return atual === dn ? NAO_TRATADO : trocarDnPeloPainel(store, componentes, dn);
  }
  const peca = pecaComDn(store.project, componentes);
  if (peca) {
    const atual = dnDaInstancia(familia, peca);
    return atual === dn ? NAO_TRATADO : trocarDnPeloPainel(store, componentes, dn);
  }
  return NAO_TRATADO;
}
