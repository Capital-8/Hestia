import { gruposDeFios, numeracaoDosFios, numeracaoDosCircuitos, type Component, type Project } from '@hestia/model';
import type { useT } from '../../editor/i18n.ts';
import { NOME_DA_FASE } from './esquema.ts';
import type { Esquema } from './esquemaTipos.ts';
import { decimais } from './numero.ts';

/* A lista de fios como se usa na obra: numerada, separada por assunto e por circuito, com os pentes como uma peça. */

type Traduzir = ReturnType<typeof useT>['t'];

export interface GrupoDaLista {
  chave: string;
  titulo: string;
  linhas: Array<{ ligacaoId: string; texto: string }>;
}

/** `esquema` já com os nomes dos bornes. */
export function listaDeFios(p: Project, c: Component, esquema: Esquema, t: Traduzir): GrupoDaLista[] {
  const numero = numeracaoDosFios(p, c);
  const circuitos = numeracaoDosCircuitos(p, c);
  const porId = new Map((c.ligacoesQuadro ?? []).map((l) => [l.id, l]));
  const nome = (id: string): string => esquema.terminais.get(id)?.nome ?? id;
  const linha = (id: string) => {
    const l = porId.get(id)!;
    return { ligacaoId: id, texto: `${numero.get(id)} · ${nome(l.origem)} → ${nome(l.destino)} · ${decimais(l.secaoMm2, t)} mm²` }; // units-ok: seção em mm² é unidade fixa de bitola; o separador vem de decimais()
  };
  const grupos: GrupoDaLista[] = gruposDeFios(p, c).map((g) => ({
    chave: g.circuitoId ?? g.tipo,
    titulo: g.tipo === 'chegada' ? t('qmj_fios_chegada') : g.tipo === 'alimentacao' ? t('qmj_fios_alimentacao')
      : `${circuitos.get(g.circuitoId!) ?? ''} · ${p.circuitosEletricos?.[g.circuitoId!]?.nome ?? g.circuitoId}`,
    linhas: g.ligacoes.map(linha),
  }));
  const pentes = esquema.pentes.map((barra) => {
    const nomes = barra.dentes.map((d) => nome(d.pontoId));
    const entrada = barra.dentes.find((d) => d.alimentador);
    const feed = entrada && numero.has(entrada.ligacaoId) ? t('qmj_fios_entra', { n: numero.get(entrada.ligacaoId)! }) : t('qmj_fios_sem_entrada');
    const elo = barra.dentes.find((d) => !d.alimentador && !numero.has(d.ligacaoId))?.ligacaoId ?? barra.dentes[0]!.ligacaoId;
    return { ligacaoId: elo, texto: `${t('qmj_fios_pente_linha', { fase: NOME_DA_FASE[barra.funcao] ?? '', nomes: nomes.join(', ') })} · ${feed}` };
  });
  if (pentes.length > 0) {
    const depois = grupos.findIndex((g) => g.chave !== 'chegada' && g.chave !== 'alimentacao');
    grupos.splice(depois < 0 ? grupos.length : depois, 0, { chave: 'pentes', titulo: t('qmj_fios_pentes'), linhas: pentes });
  }
  return grupos;
}
