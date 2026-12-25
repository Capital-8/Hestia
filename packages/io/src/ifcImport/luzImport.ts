import { CHAVES_LUZ, familiaDaBiblioteca, LUZ_LIMITES, type Component, type Familia } from '@hestia/model';
import { levelAt } from './genericImport.ts';
import { guid } from './mappingUtil.ts';
import type { Ctx } from './mapping.ts';
import { propertiesOf } from './psets.ts';
import type { StepEntity } from './step.ts';
import { placementDoProduto } from './reconhecerEletricaGeometria.ts';

/*
 * `IfcLightFixture` (IFC4) volta como INSTÂNCIA de família da categoria Iluminação (`LUMINARIA §5 L6`).
 *
 * Dois caminhos, na ordem:
 * 1. Extensão Hestia (`Hestia_Element`): a instância volta exata — família, tipo, posição, rotação e `values`.
 *    Se a família não estiver no projeto, ela é reinjetada da biblioteca quando o id for conhecido.
 * 2. IFC de outro programa: `PredefinedType`/nome escolhem a família de Iluminação mais próxima (spot, plafon,
 *    pendente, arandela, piso, painel, fita ou lustre), a posição/rotação vêm do `IfcLocalPlacement` e a fotometria
 *    das propriedades (`LuminousFlux`, `ColorTemperature`, `BeamAngle`, `CastsShadow`).
 *
 * `IfcFurniture` e as demais classes continuam no caminho genérico de sempre (`addGenericObjects`).
 */

type Valor = string | number | boolean;

/** Propriedades lidas do produto e do tipo, por nome (a primeira definição vence). */
function propsOf(ctx: Ctx, e: StepEntity): Map<string, Valor> {
  const map = new Map<string, Valor>();
  for (const prop of propertiesOf(ctx.f, e, ctx.typeOf.get(e.id))) {
    if (typeof prop.value === 'string' || typeof prop.value === 'number' || typeof prop.value === 'boolean') map.set(prop.name, prop.value);
  }
  return map;
}

const numero = (props: Map<string, Valor>, nome: string): number | null => {
  const v = props.get(nome);
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
};

const texto = (props: Map<string, Valor>, nome: string): string => {
  const v = props.get(nome);
  return typeof v === 'string' ? v.trim() : '';
};

/** Registro Hestia do componente (JSON do `Hestia_Element`), quando o arquivo é do Hestia. */
function hestiaRecord(props: Map<string, Valor>): Record<string, unknown> | null {
  const raw = props.get('HestiaJSON');
  if (typeof raw !== 'string') return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && (parsed as { kind?: unknown }).kind === 'component' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Palavras do nome/tipo que identificam a família de iluminação de catálogo (ordem: a mais específica vence). */
const PALAVRAS: ReadonlyArray<readonly [RegExp, string]> = [
  [/lustre|chandelier/i, 'fam_luz_lustre'],
  [/arandela|sconce|aplique/i, 'fam_luz_arandela'],
  [/pendente|pendant|suspens/i, 'fam_luz_pendente'],
  [/painel|panel|troffer/i, 'fam_luz_painel_led'],
  [/fita|strip|linear|tape/i, 'fam_luz_fita_led'],
  [/piso|floor|uplight/i, 'fam_luz_piso'],
  [/spot|downlight|embutir|recessed|trilho|track/i, 'fam_luz_spot_embutir'],
  [/plafon|plafonnier|ceiling|sobrepor/i, 'fam_luz_plafon'],
];

/** Forma/tipo declarados nas propriedades → família de catálogo. */
function porForma(props: Map<string, Valor>): string | null {
  const forma = texto(props, 'Shape').toLowerCase();
  if (forma === 'linha') return 'fam_luz_fita_led';
  if (forma === 'retangulo') return 'fam_luz_painel_led';
  if (forma === 'esfera') return 'fam_luz_lustre';
  if (forma === 'disco') return 'fam_luz_plafon';
  const tipo = texto(props, 'LightType').toLowerCase();
  if (tipo === 'spot') return 'fam_luz_spot_embutir';
  if (tipo === 'area') return 'fam_luz_plafon';
  if (tipo === 'pontual' || tipo === 'hemisferica') return 'fam_luz_pendente';
  return null;
}

/** Família de catálogo mais próxima: id da extensão, depois nome/forma/tipo e, por fim, o `PredefinedType`. */
function escolherFamilia(ctx: Ctx, e: StepEntity, props: Map<string, Valor>, record: Record<string, unknown> | null): Familia {
  const candidatos: string[] = [];
  if (record && typeof record.familyId === 'string') candidatos.push(record.familyId);
  candidatos.push(texto(props, 'Familia'), texto(props, 'Reference'));
  for (const id of candidatos) {
    if (!id) continue;
    const doProjeto = ctx.p.componentFamilies?.[id];
    if (doProjeto?.luz) return doProjeto;
    const daBiblioteca = familiaDaBiblioteca(id);
    if (daBiblioteca?.luz) return daBiblioteca;
  }
  const nomes = [record && typeof record.familyId === 'string' ? record.familyId : '', texto(props, 'Familia'), texto(props, 'Reference'), ctx.f.text(e, 2), ctx.f.text(e, 4), ctx.f.text(ctx.typeOf.get(e.id), 2)].join(' ');
  for (const [re, id] of PALAVRAS) if (re.test(nomes)) return familiaDaBiblioteca(id)!;
  const forma = porForma(props);
  if (forma) return familiaDaBiblioteca(forma)!;
  const pre = ctx.f.enum(e, 8);
  if (pre === 'DIRECTIONSOURCE') return familiaDaBiblioteca('fam_luz_spot_embutir')!;
  if (pre === 'SECURITYLIGHTING') return familiaDaBiblioteca('fam_luz_arandela')!;
  return familiaDaBiblioteca('fam_luz_plafon')!;
}

/** Garante a família no projeto (cópia da biblioteca), para a instância resolver geometria e fotometria. */
function garantirFamilia(ctx: Ctx, familia: Familia): void {
  ctx.p.componentFamilies ??= {};
  if (!ctx.p.componentFamilies[familia.id]) ctx.p.componentFamilies[familia.id] = structuredClone(familia);
}

/** Valores `luz.*` a partir das propriedades IFC (lm, K, ângulo do feixe e sombra), dentro das faixas do modelo. */
function valoresDaFotometria(props: Map<string, Valor>): Component['values'] {
  const values: Record<string, Valor> = {};
  const fluxo = numero(props, 'LuminousFlux');
  if (fluxo !== null && fluxo > 0 && fluxo <= LUZ_LIMITES.fluxoLmMax) values[CHAVES_LUZ.fluxoLm] = fluxo;
  const kelvin = numero(props, 'ColorTemperature');
  if (kelvin !== null && kelvin >= LUZ_LIMITES.kelvinMin && kelvin <= LUZ_LIMITES.kelvinMax) values[CHAVES_LUZ.kelvin] = kelvin;
  const externo = numero(props, 'BeamAngle');
  const interno = numero(props, 'InnerBeamAngle');
  if (externo !== null && externo > 0 && externo <= LUZ_LIMITES.conesGrausMax) {
    values[CHAVES_LUZ.coneExterno] = externo;
    if (interno !== null && interno > 0 && interno < externo) values[CHAVES_LUZ.coneInterno] = interno;
  }
  const sombra = props.get('CastsShadow');
  if (typeof sombra === 'boolean') values[CHAVES_LUZ.sombra] = sombra;
  return Object.keys(values).length > 0 ? values : undefined;
}

/** `values` de um registro Hestia: só os escalares que o modelo aceita. */
function valoresDoRegistro(valores: unknown): Component['values'] {
  if (!valores || typeof valores !== 'object') return undefined;
  const out: Record<string, Valor> = {};
  for (const [chave, valor] of Object.entries(valores as Record<string, unknown>)) {
    if (typeof valor === 'string' || typeof valor === 'number' || typeof valor === 'boolean') out[chave] = valor;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Tipo da família: o do registro quando existe nela; senão o padrão da família. */
function tipoDaFamilia(familia: Familia, record: Record<string, unknown> | null): string | null {
  const doRegistro = record && typeof record.typeId === 'string' ? record.typeId : undefined;
  if (doRegistro && familia.tipos.some((t) => t.id === doRegistro)) return doRegistro;
  return familia.tipoPadrao ?? familia.tipos[0]?.id ?? null;
}

/** Instância da família de Iluminação a partir do produto IFC (família/tipo podem vir de uma escolha do usuário). */
export function componenteDeLuz(
  ctx: Ctx,
  e: StepEntity,
  forcar?: { familia: Familia; typeId?: string | null },
  propsLidas?: Map<string, Valor>,
): Component {
  const props = propsLidas ?? propsOf(ctx, e);
  const record = hestiaRecord(props);
  const familia = forcar?.familia ?? escolherFamilia(ctx, e, props, record);
  garantirFamilia(ctx, familia);

  const nivel = levelAt(ctx, placementDoProduto(ctx.f, e).o.z);
  const nivelDoRegistro = record && typeof record.levelId === 'string' && ctx.levels.some((l) => l.id === record.levelId) ? record.levelId : null;
  const levelId = nivelDoRegistro ?? nivel.id;

  const base = record ? record : null;
  const x = base && typeof base.x === 'number' && Number.isFinite(base.x) ? base.x : null;
  const y = base && typeof base.y === 'number' && Number.isFinite(base.y) ? base.y : null;
  const z = base && typeof base.z === 'number' && Number.isFinite(base.z) ? base.z : null;
  const rot = base && typeof base.rotation === 'number' && Number.isFinite(base.rotation) ? base.rotation : null;
  const mat = placementDoProduto(ctx.f, e);
  const nivelDaCota = levelAt(ctx, mat.o.z);

  const valuesRegistro = valoresDoRegistro(base?.values);
  const valuesFotometria = valoresDaFotometria(props);
  const values = valuesRegistro ?? valuesFotometria;

  const idRegistro = base && typeof base.id === 'string' && base.id.trim() ? base.id : null;
  const id = idRegistro && ctx.p.elements[idRegistro] === undefined ? idRegistro : `lu_${guid(ctx.f, e)}`;
  const order = base && typeof base.order === 'number' && Number.isFinite(base.order) ? base.order : ctx.order++;

  const tipoForcado = forcar?.typeId && familia.tipos.some((t) => t.id === forcar.typeId) ? forcar.typeId : null;
  return {
    id,
    kind: 'component',
    familyId: familia.id,
    typeId: tipoForcado ?? tipoDaFamilia(familia, base),
    levelId,
    order,
    x: x ?? mat.o.x,
    y: y ?? mat.o.y,
    z: z ?? mat.o.z - nivelDaCota.elevation,
    rotation: rot ?? Math.atan2(mat.x.y, mat.x.x),
    mirrored: base !== null && base.mirrored === true,
    ...(values === undefined ? {} : { values }),
    mark: base && typeof base.mark === 'string' ? base.mark : ctx.f.text(e, 7).trim(),
  };
}

/** `IfcLightFixture` do arquivo vira componente; o resto do arquivo segue o caminho de sempre. */
export function addLightFixtures(ctx: Ctx): void {
  for (const e of ctx.f.byType('IFCLIGHTFIXTURE')) {
    if (ctx.handled.has(e.id)) continue;
    const comp = componenteDeLuz(ctx, e);
    ctx.p.elements[comp.id] = comp;
    ctx.handled.add(e.id);
    if (comp.order + 1 > ctx.order) ctx.order = comp.order + 1;
    ctx.count('luminarias');
  }
}
