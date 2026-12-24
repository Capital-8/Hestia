import { openingTypeById } from './openingNominal.ts';
import { openingHeight, openingType, wallHeight, wallType } from './queries.ts';
import { expandTagFormat, tagFamilyFor, type TagToken } from './tagFamily.ts';
import { unitsOf } from './units.ts';
import { faixaEstrutural, wallThicknessOf } from './wallType.ts';
import { formatQuantity } from './unitsFormat.ts';
import { posicaoDaChaveDoElemento } from './tabelaFerros.ts';
import { SISTEMAS_PADRAO } from './sistemasPadrao.ts';
import { isSlab, type ElementTag, type Id, type Project } from './types.ts';

const FAMILIAS_MEP_DE_REDE = new Set(['tubulacao', 'conexao_tubo', 'eletroduto', 'duto']);

/** Rótulo curto de instalação: sistema (sigla) + tipo curto + DN; null para as famílias que não são de rede MEP. */
function rotuloCurtoMep(p: Project, e: { familyId?: string; values?: Record<string, unknown> }): string | null {
  const fam = e.familyId ? p.componentFamilies?.[e.familyId] : undefined;
  if (!fam || !fam.categoria || !FAMILIAS_MEP_DE_REDE.has(fam.categoria)) return null;
  const dominio = fam.ligacoes?.find((l) => l.dominio)?.dominio;
  const sigla = SISTEMAS_PADRAO.find((x) => x.dominio === dominio)?.sigla ?? '';
  const texto = `${fam.id ?? ''} ${fam.nome ?? ''}`.toLowerCase();
  let curto = '';
  if (/prumada/.test(texto)) curto = 'Prumada';
  else if (/juncao|junção/.test(texto)) curto = 'Junção 45°';
  else if (/\bte\b|tê/.test(texto)) curto = 'Tê';
  else if (/reducao|redução|bucha/.test(texto)) curto = 'Redução';
  else if (/joelho|curva/.test(texto)) curto = /45/.test(texto) ? 'Joelho 45°' : 'Joelho 90°';
  else if (/luva/.test(texto)) curto = 'Luva';
  else if (/tampao|tampão|cap/.test(texto)) curto = 'Tampão';
  else if (/duto/.test(texto)) curto = 'Duto';
  else if (/tubo|eletroduto/.test(texto)) curto = 'Tubo';
  else curto = (fam.nome ?? '').trim().split(/\s+/)[0] ?? '';
  const dn = e.values?.DN;
  const partes = [sigla, curto, typeof dn === 'number' ? `DN ${Math.round(dn)}` : ''].filter((t) => t !== '');
  return partes.length > 0 ? partes.join(' ') : null;
}

/** Trecho de tubo mais curto que isto (mm) não leva etiqueta automática: é pedaço entre peças. */
const TRECHO_SEM_ETIQUETA_MM = 300;

/**
 * A etiqueta automática desta peça informa algo? Numa rede, só o trecho (sistema e DN) e a redução (mudança de DN) informam;
 * joelho, tê, junção, luva e tampão repetem o DN do tubo ao lado. A etiqueta manual continua valendo em qualquer peça.
 */
export function etiquetaAutomaticaInforma(p: Project, e: { familyId?: string; values?: Record<string, unknown> }): boolean {
  const fam = e.familyId ? p.componentFamilies?.[e.familyId] : undefined;
  if (!fam) return true;
  if (fam.categoria === 'conexao_tubo') return /reducao|redução|bucha/i.test(`${fam.id} ${fam.nome ?? ''}`);
  if (fam.categoria !== 'tubulacao') return true;
  const L = e.values?.L;
  return typeof L !== 'number' || L >= TRECHO_SEM_ETIQUETA_MM;
}

/** Valores dos parâmetros de um elemento, já formatados: a matéria-prima do modelo de rótulo da família. */
export function elementTagValues(p: Project, hostId: Id, withUnit = false): Partial<Record<TagToken, string>> {
  const e = p.elements[hostId];
  if (!e) return {};
  const levelId = 'levelId' in e
    ? e.levelId
    : e.kind === 'door' || e.kind === 'window'
      ? (() => { const host = p.elements[e.hostId]; return host && 'levelId' in host ? host.levelId : null; })()
      : null;
  const componentFamily = e.kind === 'component' ? p.componentFamilies?.[e.familyId] : undefined;
  const type = e.kind === 'wall' ? p.wallTypes[e.typeId]
    : e.kind === 'door' || e.kind === 'window' ? openingTypeById(p, e.typeId)
    : e.kind === 'floor' ? p.floorTypes[e.typeId]
    : e.kind === 'slab' ? p.slabTypes[e.typeId]
    : e.kind === 'ceiling' ? p.ceilingTypes[e.typeId]
    : e.kind === 'roof' ? p.roofTypes[e.typeId]
    : e.kind === 'stair' ? p.stairTypes[e.typeId]
    : e.kind === 'ramp' ? p.rampTypes[e.typeId]
    : e.kind === 'column' ? p.columnTypes?.[e.typeId]
    : e.kind === 'beam' ? p.beamTypes?.[e.typeId]
    : e.kind === 'footing' ? p.footingTypes?.[e.typeId]
    : undefined;
  const units = unitsOf(p);
  const opening = e.kind === 'door' || e.kind === 'window';
  const curtoMep = e.kind === 'component' ? rotuloCurtoMep(p, e) : null;
  return {
    type: curtoMep ?? componentFamily?.nome ?? ((type && 'code' in type ? type.code : '') || (type && 'name' in type ? type.name : '') || e.kind),
    name: curtoMep ?? (e.kind === 'room' ? e.name : componentFamily?.nome ?? (type && 'name' in type ? type.name : e.kind)),
    // Marca estrutural (`marca`) entra no token {mark}; portas, janelas e componentes continuam com `mark`.
    // Pano de laje dividida pelas vigas: vale a marca estrutural (LJ), a mesma do detalhe e da tabela.
    mark: isSlab(e) && e.grupoLancamento !== undefined && e.marca ? e.marca
      : 'mark' in e && typeof e.mark === 'string' && e.mark !== '' ? e.mark : 'marca' in e && typeof e.marca === 'string' ? e.marca : '',
    level: p.levels.find((l) => l.id === levelId)?.name ?? '',
    width: opening ? formatQuantity(units, 'length', openingType(p, e).width, { withUnit })
      : e.kind === 'wall' ? formatQuantity(units, 'smallLength', wallThicknessOf(wallType(p, e)), { withUnit, trim: true })
      : e.kind === 'column' || e.kind === 'beam' || e.kind === 'footing'
        ? (type && 'width' in type ? formatQuantity(units, 'smallLength', type.width, { withUnit, trim: true }) : '')
        : '',
    height: opening ? formatQuantity(units, 'length', openingHeight(openingType(p, e), e), { withUnit })
      : e.kind === 'wall' ? formatQuantity(units, 'length', wallHeight(p, e), { withUnit })
      : e.kind === 'room' ? formatQuantity(units, 'length', e.ceilingHeight ?? p.defaults.wallHeight, { withUnit })
      // seção da peça: a altura de viga e pilar é `depth`; a da sapata, a espessura
      : e.kind === 'beam' || e.kind === 'column'
        ? (type && 'depth' in type ? formatQuantity(units, 'smallLength', type.depth, { withUnit, trim: true }) : '')
        : e.kind === 'footing'
          ? (type && 'thickness' in type ? formatQuantity(units, 'smallLength', type.thickness, { withUnit, trim: true }) : '')
          : e.kind === 'slab'
            ? (type && 'layers' in type ? formatQuantity(units, 'smallLength', faixaEstrutural(type).espessura, { withUnit, decimals: 1 }) : '')
            : '',
  };
}

/**
 * Valor associativo de uma etiqueta: o modelo da família (ou o `property` antigo) preenchido com os parâmetros do
 * elemento, resolvido de novo a cada quadro do projeto.
 */
export function elementTagText(p: Project, tag: ElementTag): string {
  if (!p.elements[tag.hostId]) return '';
  // Chamada de armadura: o texto é a chamada da posição N (quantidade, bitola, espaçamento e comprimento em cm),
  // resolvida do modelo pelo dono e pela chave estável; a família de etiqueta não interfere.
  if (tag.armadura) return posicaoDaChaveDoElemento(p, tag.hostId, tag.armadura.chave)?.chamada ?? '';
  const family = tagFamilyFor(p.settings, tag);
  return expandTagFormat(family.format, elementTagValues(p, tag.hostId, !tag.familyId));
}
