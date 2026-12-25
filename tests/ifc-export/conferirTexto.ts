/**
 * Conferência rápida (sem Python) do texto IFC contra o que o validador oficial já reprovou: eixos de posicionamento,
 * conjuntos em tipos, painéis de janela, enumerações, `PredefinedType` tipado, conjuntos `Pset_*`, cabeçalho e
 * material único por produto. Devolve uma frase por violação, com o código do item.
 */
import { indiceDoPredefinido, valoresDoEnum } from '../../packages/io/src/ifc/ifcEnums.ts';
import { parseStep, type StepEntity, type StepValue } from '../../packages/io/src/ifcImport/step.ts';
import padrao from '../../scripts/ifc-quality/psets-ifc4.json';

const PSETS: Readonly<Record<string, Readonly<Record<string, string | null>>>> = padrao;

const ORIGEM = /'Hestia - Hestia - \d+\.\d+\.\d+[^'-]*'/;

const refs = (v: StepValue | undefined): number[] => (!v ? [] : v.k === 'ref' ? [v.id] : v.k === 'list' ? v.items.flatMap(refs) : []);
const texto = (v: StepValue | undefined): string => (v?.k === 'str' ? v.v : '');
const enumDe = (v: StepValue | undefined): string | undefined => (v?.k === 'enum' ? v.v : undefined);
const vazio = (v: StepValue | undefined): boolean => !v || v.k === 'null' || v.k === 'derived';

export function conferirTextoIfc(ifc: string): string[] {
  const falhas: string[] = [];
  const cabecalho = ifc.slice(0, ifc.indexOf('DATA;'));
  if (!ORIGEM.test(cabecalho)) falhas.push('A7: OriginatingSystem fora do formato "Empresa - Aplicativo - Versão"');
  const { entities } = parseStep(ifc);
  const todas = [...entities.values()];
  const de = (id: number): StepEntity | undefined => entities.get(id);
  const materiais = new Map<number, number>();
  for (const e of todas) {
    const onde = `#${e.id} ${e.type}`;
    e.args.forEach((a, i) => {
      const valor = enumDe(a);
      const aceitos = valor === undefined ? undefined : valoresDoEnum(e.type, i);
      if (aceitos && !aceitos.includes(valor!)) falhas.push(`A4: ${onde} usa o valor ${valor}, que o esquema não tem`);
    });
    const pre = indiceDoPredefinido(e.type);
    if (pre !== undefined && enumDe(e.args[pre]) === 'USERDEFINED' && vazio(e.args[e.type.endsWith('TYPE') ? 8 : 4]))
      falhas.push(`A5: ${onde} é USERDEFINED sem ObjectType/ElementType`);
    if (e.type === 'IFCAXIS2PLACEMENT3D' && vazio(e.args[1]) !== vazio(e.args[2])) falhas.push(`A1: ${onde} tem só um de Axis e RefDirection`);
    if (e.type === 'IFCRELDEFINESBYPROPERTIES' && refs(e.args[4]).some((id) => de(id)!.type.endsWith('TYPE'))) falhas.push(`A2: ${onde} aponta para um tipo`);
    if (e.type === 'IFCRELASSOCIATESMATERIAL') for (const id of refs(e.args[4])) materiais.set(id, (materiais.get(id) ?? 0) + 1);
    if (!e.type.endsWith('TYPE') && e.args.some((a) => refs(a).some((id) => de(id)?.type === 'IFCWINDOWPANELPROPERTIES')))
      falhas.push(`A3: ${onde} liga IfcWindowPanelProperties fora do tipo da janela`);
    if (e.type === 'IFCRELDEFINESBYTYPE') {
      const tipo = de(refs(e.args[5])[0]!)!;
      const i = indiceDoPredefinido(tipo.type);
      if (i === undefined || enumDe(tipo.args[i]) === 'NOTDEFINED' || vazio(tipo.args[i])) continue;
      for (const id of refs(e.args[4])) {
        const o = de(id)!;
        const j = indiceDoPredefinido(o.type);
        if (j !== undefined && !vazio(o.args[j])) falhas.push(`A5: #${o.id} ${o.type} repete o PredefinedType do tipo`);
      }
    }
    if (e.type === 'IFCPROPERTYSET') falhas.push(...conferirPset(e, de));
  }
  for (const [id, n] of materiais) if (n > 1) falhas.push(`Material: #${id} ${de(id)!.type} tem ${n} associações de material`);
  return falhas;
}

/** `Pset_` é do padrão: nome, propriedades e tipos de dado têm de ser os dele (A6). */
function conferirPset(e: StepEntity, de: (id: number) => StepEntity | undefined): string[] {
  const nome = texto(e.args[2]);
  if (!nome.startsWith('Pset_')) return [];
  const definicao = PSETS[nome];
  if (!definicao) return [`A6: ${nome} não é um conjunto do padrão`];
  const falhas: string[] = [];
  for (const id of refs(e.args[4])) {
    const prop = de(id)!;
    const campo = texto(prop.args[0]);
    if (!(campo in definicao)) {
      falhas.push(`A6: ${nome}.${campo} não é do padrão`);
      continue;
    }
    const esperado = definicao[campo]?.toUpperCase();
    const valor = prop.args[2];
    if (esperado?.startsWith('IFC') && valor?.k === 'type' && valor.name !== esperado) falhas.push(`A6: ${nome}.${campo} sai como ${valor.name}, o padrão pede ${esperado}`);
  }
  return falhas;
}
