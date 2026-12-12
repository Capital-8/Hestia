import type { Familia } from '../tipos.ts';
import type { Ligacao } from '../tiposLigacao.ts';
import { familiaCaixa, ligacoesLaterais, paredeRetangular, parametrosCaixa, simboloPlanta, TABELAS_CAIXA, tiposCaixa, verificacoesCaixa } from './caixasHidroApoio.ts';
import { FAMILIA_RALO_SECO } from './caixasHidroRalo.ts';
import { SISTEMA_PLUVIAL } from './tuboPluvialApoio.ts';

/*
 * Famílias extras de águas pluviais (ficha M33), derivadas das caixas e ralos hidrossanitários (ficha F3) sem copiar geometria:
 * a caixa de areia reaproveita a caixa de inspeção quadrada e o ralo pluvial reaproveita o ralo seco, trocando só o domínio e o
 * sistema das ligações. Medidas em mm, as mesmas das famílias de origem (CONFERIR dimensões).
 */

/** Ligação existente reetiquetada para o domínio pluvial. */
const paraPluvial = (l: Ligacao): Ligacao => ({ ...l, dominio: 'pluvial', sistema: SISTEMA_PLUVIAL });

/** Caixa de areia pluvial: a caixa quadrada, com entrada e saída no domínio pluvial. */
export const FAMILIA_PLUVIAL_CAIXA_AREIA: Familia = familiaCaixa({
  id: 'fam_pluvial_caixa_areia',
  nome: 'Caixa de areia pluvial',
  descricao: 'Caixa de areia de águas pluviais de planta quadrada: parede, fundo e tampa; entrada e saída laterais no DN do tipo, no domínio pluvial. CONFERIR dimensões.',
  parametros: parametrosCaixa(),
  tipos: tiposCaixa(),
  tipoPadrao: 'dn100',
  corpos: paredeRetangular(),
  ligacoes: ligacoesLaterais().map(paraPluvial),
  simbolos: [simboloPlanta('quadrado')],
  verificacoes: verificacoesCaixa(),
  tabelas: TABELAS_CAIXA,
});

/** Ralo pluvial de piso: o ralo seco, com a saída no domínio pluvial (as entradas laterais são do ralo hidrossanitário). */
export const FAMILIA_PLUVIAL_RALO: Familia = {
  ...FAMILIA_RALO_SECO,
  id: 'fam_pluvial_ralo',
  nome: 'Ralo pluvial de piso',
  descricao: 'Ralo pluvial de piso: cuba cilíndrica com grelha maciça e saída vertical no fundo, no DN do tipo, no domínio pluvial. CONFERIR dimensões.',
  ligacoes: (FAMILIA_RALO_SECO.ligacoes ?? []).filter((l) => l.id === 'saida').map(paraPluvial),
};
