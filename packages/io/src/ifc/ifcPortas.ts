import { isComponent, levelElevation, pontoNoMundo, type Component, type Project } from '@hestia/model';
import type { LigacaoResolvida, ResolucaoFamilia } from '@hestia/engine';
import { gid, type IfcCtx, type IfcStorey } from './ifcCtx.ts';
import { addPropertySet, type PropValue } from './ifcProperties.ts';
import { localPlacement } from './ifcSolids.ts';
import { en, list, OMIT, ref, stepString } from './ifcStep.ts';

/*
 * Portas de ligação (ficha E2, CONTRATO §3 e §6): cada `LigacaoResolvida` da família vira um `IFCDISTRIBUTIONPORT` ligado ao
 * produto por `IFCRELNESTS` (IFC4), e cada par de ligações conectadas (`Component.ligacoes`) vira um `IFCRELCONNECTSPORTS`,
 * uma vez por par. Família sem ligação não gera nada aqui. Porta só sai quando a ligação existe fisicamente no produto:
 * domínio hidráulico em classe elétrica/alarme (detector, acionador, bloco de emergência) não vira porta.
 */

/** Nome do property set das portas e dos produtos com ligações (tipo: o que vem da família; instância: as conexões). */
const PSET_FAMILIA = 'Hestia_Familia';

/** Fluxo da ligação → `FlowDirection`: `entrada` recebe o fluxo no corpo (SINK), `saida` entrega (SOURCE). CONFERIR: sentido. */
const FLUXO_IFC: Record<LigacaoResolvida['fluxo'], string> = {
  entrada: 'SINK',
  saida: 'SOURCE',
  ambos: 'SOURCEANDSINK',
};

/**
 * Domínio → `SystemType` (`IfcDistributionSystemEnum` do IFC4; eletroduto e eletrocalha caem em ELECTRICAL; estrutural não
 * tem sistema e sai NOTDEFINED).
 */
export const SISTEMA_IFC: Record<LigacaoResolvida['dominio'], string> = {
  agua_fria: 'DOMESTICCOLDWATER',
  agua_quente: 'DOMESTICHOTWATER',
  esgoto: 'SEWAGE',
  ventilacao: 'VENT',
  pluvial: 'RAINWATER',
  gas: 'GAS',
  incendio: 'FIREPROTECTION',
  eletrica_forca: 'ELECTRICAL',
  eletrica_dados: 'DATA',
  eletroduto: 'ELECTRICAL',
  eletrocalha: 'ELECTRICAL',
  ar_insuflamento: 'VENTILATION',
  ar_retorno: 'VENTILATION',
  refrigerante: 'REFRIGERATION',
  estrutural: 'NOTDEFINED',
};

/**
 * Domínio → `PredefinedType` da porta (`IfcDistributionPortTypeEnum` do IFC4 só tem cabo, leito de cabo, duto e tubo): é o
 * MEIO da ligação. O sistema fica em `SystemType` (`SISTEMA_IFC`) e o domínio exato em `Dominio` no `Hestia_Familia`.
 */
export const PREDEFINIDO_DA_PORTA: Record<LigacaoResolvida['dominio'], string> = {
  agua_fria: 'PIPE',
  agua_quente: 'PIPE',
  esgoto: 'PIPE',
  ventilacao: 'PIPE',
  pluvial: 'PIPE',
  gas: 'PIPE',
  incendio: 'PIPE',
  eletrica_forca: 'CABLE',
  eletrica_dados: 'CABLE',
  eletroduto: 'CABLECARRIER',
  eletrocalha: 'CABLECARRIER',
  ar_insuflamento: 'DUCT',
  ar_retorno: 'DUCT',
  refrigerante: 'PIPE',
  estrutural: 'NOTDEFINED',
};

/** Chave da porta de uma ligação de uma instância: `componenteId|ligacaoId`. */
export const chaveDaPorta = (componenteId: string, ligacaoId: string): string => `${componenteId}|${ligacaoId}`;

/** Domínios de rede hidráulica/gás: só fazem sentido em produto que os conduz (tubo, conexão, aparelho, reservatório...). */
const DOMINIO_HIDRAULICO = new Set<LigacaoResolvida['dominio']>([
  'agua_fria',
  'agua_quente',
  'esgoto',
  'ventilacao',
  'pluvial',
  'gas',
  'incendio',
]);

/** Classes que podem ter porta hidráulica; as demais (alarme, sensor, luminária, tomada...) só recebem portas elétricas. */
const CLASSE_COM_PORTA_HIDRAULICA = new Set([
  'IFCPUMP',
  'IFCBOILER',
  'IFCSOLARDEVICE',
  'IFCVALVE',
  'IFCFLOWMETER',
  'IFCFLOWTERMINAL',
  'IFCSANITARYTERMINAL',
  'IFCTANK',
  'IFCWASTETERMINAL',
  'IFCSTACKTERMINAL',
  'IFCPIPESEGMENT',
  'IFCPIPEFITTING',
  'IFCFIRESUPPRESSIONTERMINAL',
]);

/**
 * A porta de rede existe fisicamente no produto? Ligação elétrica e de eletroduto é sempre física; ligação hidráulica só
 * quando a classe do produto a conduz. Assim um detector ou um acionador com uma ligação hidráulica herdada de dados
 * antigos não ganha porta de água, mas as portas de reserva das caixas e dos dispositivos continuam saindo.
 */
export function portaFisica(classe: string, dominio: LigacaoResolvida['dominio']): boolean {
  return !DOMINIO_HIDRAULICO.has(dominio) || CLASSE_COM_PORTA_HIDRAULICA.has(classe);
}

/** Ponto local da família (m) no mundo, com a elevação do nível e a inclinação/espelho da instância. */
function noMundo(p: Project, comp: Component, local: readonly [number, number, number]): [number, number, number] {
  const alvo = { ...comp, z: levelElevation(p, comp.levelId) + comp.z };
  const m = pontoNoMundo(alvo, { x: local[0], y: local[1], z: local[2] });
  return [m.x, m.y, m.z];
}

/** Direção local (sentido para fora) no mundo: a diferença entre a transformada de `local` e a da origem da família. */
function direcaoNoMundo(p: Project, comp: Component, direcao: readonly [number, number, number]): [number, number, number] {
  const a = noMundo(p, comp, direcao);
  const b = noMundo(p, comp, [0, 0, 0]);
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

/** Propriedades da porta: as de tipo (vêm da família; medidas em mm) e a direção no mundo. */
function propriedadesDaPorta(lig: LigacaoResolvida, direcao: readonly [number, number, number]): Array<[string, PropValue]> {
  const props: Array<[string, PropValue]> = [
    ['Dominio', lig.dominio],
    ['Secao', lig.secao],
    ['Fluxo', lig.fluxo],
    ['DirecaoX', direcao[0]],
    ['DirecaoY', direcao[1]],
    ['DirecaoZ', direcao[2]],
  ];
  if (lig.sistema) props.push(['Sistema', lig.sistema]);
  if (lig.diametro > 0) props.push(['Diametro', lig.diametro * 1000]);
  if (lig.largura > 0) props.push(['Largura', lig.largura * 1000]);
  if (lig.altura > 0) props.push(['Altura', lig.altura * 1000]);
  for (const [nome, valor] of Object.entries(lig.propriedades)) {
    if (Number.isFinite(valor)) props.push([nome, valor]);
  }
  return props;
}

/**
 * Portas de uma instância: um `IFCDISTRIBUTIONPORT` por ligação resolvida e física, na colocação do pavimento (cota local).
 * As portas do produto vão juntas em um único `IFCRELNESTS` (IFC4), que é o vínculo recomendado porta↔elemento; as portas
 * também vão para `portas` (por `chaveDaPorta`), para o `IFCRELCONNECTSPORTS`.
 * Atributos da porta (IFC4): GlobalId, OwnerHistory, Name, Description, ObjectType, ObjectPlacement, Representation,
 * FlowDirection, PredefinedType (domínio) e SystemType.
 */
export function addPortas(
  c: IfcCtx,
  comp: Component,
  res: ResolucaoFamilia,
  st: IfcStorey,
  produto: number,
  portas: Map<string, number>,
  classe: string,
): void {
  const familia = c.p.componentFamilies?.[comp.familyId];
  const ids: number[] = [];
  for (const lig of res.ligacoes ?? []) {
    if (!portaFisica(classe, lig.dominio)) continue;
    const [x, y, z] = noMundo(c.p, comp, lig.posicao);
    const place = localPlacement(c.w, st.place, [x, y, z - st.elev]);
    const porta = c.w.add('IFCDISTRIBUTIONPORT', [
      gid(`porta:${comp.id}:${lig.id}`),
      OMIT,
      stepString(lig.nome),
      OMIT,
      OMIT,
      ref(place),
      OMIT,
      en(FLUXO_IFC[lig.fluxo]),
      en(PREDEFINIDO_DA_PORTA[lig.dominio]),
      en(SISTEMA_IFC[lig.dominio]),
    ]);
    ids.push(porta);
    const direcao = direcaoNoMundo(c.p, comp, lig.direcao);
    addPropertySet(c, `pset:porta:${comp.id}:${lig.id}`, PSET_FAMILIA, propriedadesDaPorta(lig, direcao), porta);
    portas.set(chaveDaPorta(comp.id, lig.id), porta);
  }
  if (ids.length > 0) {
    // IfcRelNests(GlobalId, OwnerHistory, Name, Description, RelatingObject, RelatedObjects): o produto aninha as portas.
    c.w.add('IFCRELNESTS', [gid(`portas:${comp.id}`), OMIT, OMIT, OMIT, ref(produto), list(ids.map(ref))]);
  }
  if (ids.length > 0 && familia) {
    const conexoes = Object.keys(comp.ligacoes ?? {}).length;
    addPropertySet(
      c,
      `pset:familia:${comp.id}`,
      PSET_FAMILIA,
      [['Categoria', familia.categoria], ['Ligacoes', ids.length], ['Conexoes', conexoes]],
      produto,
    );
  }
}

/**
 * `IFCRELCONNECTSPORTS` de cada par de portas conectadas (`Component.ligacoes`, simétrico): uma relação por par, mesmo que a
 * conexão esteja escrita nos dois lados. Par com alguma porta ausente (instância sem pavimento) não sai.
 */
export function addConexoesDePortas(c: IfcCtx, portas: ReadonlyMap<string, number>): void {
  const feitas = new Set<string>();
  const instancias = Object.values(c.p.elements).filter(isComponent).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const comp of instancias) {
    for (const [ligacaoId, cx] of Object.entries(comp.ligacoes ?? {})) {
      const par = [chaveDaPorta(comp.id, ligacaoId), chaveDaPorta(cx.componenteId, cx.ligacaoId)].sort();
      const [chaveA, chaveB] = par;
      if (chaveA === undefined || chaveB === undefined) continue;
      const chave = `${chaveA}~${chaveB}`;
      if (feitas.has(chave)) continue;
      const a = portas.get(chaveA);
      const b = portas.get(chaveB);
      if (a === undefined || b === undefined) continue;
      feitas.add(chave);
      c.w.add('IFCRELCONNECTSPORTS', [gid(`conexao:${chave}`), OMIT, OMIT, OMIT, ref(a), ref(b), OMIT]);
    }
  }
}
