import { comprimentoDoCircuito, fiacaoDoProjeto, ROTULO_PAPEL_CONDUTOR, type CondutorDoProjeto } from '@hestia/engine';
import { consultarCircuitos, isComponent, ROTULO_TIPO_CIRCUITO, type Component, type Id } from '@hestia/model';
import { gid, storeyOf, type IfcCtx } from './ifcCtx.ts';
import { localPlacement } from './ifcSolids.ts';
import { recolocarSob } from './ifcRecolocar.ts';
import { SISTEMA_IFC } from './ifcPortas.ts';
import { addPropertySet, type PropInput, type PropValue } from './ifcProperties.ts';
import { en, list, OMIT, ref, stepString } from './ifcStep.ts';

/*
 * Sistemas, circuitos e caixas no IFC (ficha M80). Quem abre o arquivo em outro programa vê os sistemas (Água fria, Esgoto...), os
 * circuitos elétricos e a caixa de cada dispositivo. Tudo agrupa produtos que `addComponents` já escreveu, na ordem estável do id; o
 * mesmo projeto dá o mesmo texto. Sem sistema, sem circuito e sem dispositivo em caixa nada é escrito aqui (o arquivo fica idêntico).
 *
 * - Sistema (`SistemaMep` com pelo menos um componente conectado nele): `IFCDISTRIBUTIONSYSTEM` com `PredefinedType` pelo domínio (a
 *   mesma tabela das portas, `SISTEMA_IFC`, para o sistema e as suas portas dizerem o mesmo) e UM `IFCRELASSIGNSTOGROUP` com todos os produtos.
 * - Circuito: `IFCDISTRIBUTIONCIRCUIT` (`Name` = nome, `Description` = rótulo do tipo, `ObjectType` = nome do quadro), um
 *   `IFCRELASSIGNSTOGROUP` com os produtos dos pontos e o `Hestia_Circuito` (potência total, tensão, comprimento e quadro).
 * - Condutor (fiação derivada dos circuitos e dos comandos de luz): `IFCCABLESEGMENT` (`CONDUCTORSEGMENT`), um por condutor do circuito, no
 *   grupo do circuito e contido no pavimento do quadro, com o `Hestia_Condutor` (papel, seção, cor, comprimento com sobra e os trechos
 *   de eletroduto por onde passa). Sem geometria: o condutor é a lista de trechos, não um sólido. Sem circuito com condutor nada é escrito.
 * - Dispositivo com `caixaId`: `IFCRELAGGREGATES` caixa → dispositivo, com a colocação relativa à da caixa (OJP001) e
 *   sem contenção própria no pavimento: aninhado e contido ao mesmo tempo não é aceito (SPS005), e sem contenção o
 *   elemento tem de estar decomposto (SPS007).
 */

const PSET_CIRCUITO = 'Hestia_Circuito';
const PSET_CONDUTOR = 'Hestia_Condutor';

const porId = (a: { id: string }, b: { id: string }): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** `IFCRELASSIGNSTOGROUP` único de um grupo (atributos IFC4: GlobalId, OwnerHistory, Name, Description, RelatedObjects, RelatedObjectsType, RelatingGroup). */
function atribuir(c: IfcCtx, chave: string, grupo: number, produtos: readonly number[]): void {
  c.w.add('IFCRELASSIGNSTOGROUP', [gid(chave), OMIT, OMIT, OMIT, list(produtos.map(ref)), OMIT, ref(grupo)]);
}

/** Produtos IFC dos componentes que participam do sistema (qualquer ligação gravada com o `sistemaId`), sem repetir, em ordem de id. */
function produtosDoSistema(c: IfcCtx, sistemaId: Id, produtos: ReadonlyMap<string, number>): number[] {
  const out = new Set<number>();
  for (const comp of Object.values(c.p.elements).filter(isComponent).sort(porId)) {
    if (!Object.values(comp.ligacoes ?? {}).some((l) => l.sistemaId === sistemaId)) continue;
    const produto = produtos.get(comp.id);
    if (produto !== undefined) out.add(produto);
  }
  return [...out];
}

function addSistemas(c: IfcCtx, produtos: ReadonlyMap<string, number>): void {
  const sistemas = Object.values(c.p.sistemasMep ?? {}).sort(porId);
  for (const s of sistemas) {
    const membros = produtosDoSistema(c, s.id, produtos);
    if (membros.length === 0) continue;
    const grupo = c.w.add('IFCDISTRIBUTIONSYSTEM', [gid(`sistema:${s.id}`), OMIT, stepString(s.nome), OMIT, OMIT, OMIT, en(SISTEMA_IFC[s.dominio] ?? 'NOTDEFINED')]);
    atribuir(c, `sistema:${s.id}:membros`, grupo, membros);
    if (c.buildingId !== undefined) c.w.add('IFCRELSERVICESBUILDINGS', [gid(`sistema:${s.id}:predio`), OMIT, OMIT, OMIT, ref(grupo), list([ref(c.buildingId)])]);
  }
}

/** `IFCCABLESEGMENT` de um condutor do circuito (sem geometria), contido no pavimento do quadro; devolve o id STEP ou `undefined` sem pavimento. */
function addCondutor(c: IfcCtx, cond: CondutorDoProjeto, quadroId: Id | undefined, produtos: ReadonlyMap<string, number>): number | undefined {
  const quadro = quadroId !== undefined ? c.p.elements[quadroId] : undefined;
  if (!isComponent(quadro)) return undefined;
  const st = storeyOf(c, quadro.levelId);
  if (!st) return undefined;
  const nome = `${ROTULO_PAPEL_CONDUTOR[cond.papel]} ${cond.secaoMm2} mm² ${cond.corNome}`; // units-ok: seção do condutor
  const place = localPlacement(c.w, st.place, [quadro.x, quadro.y, quadro.z]);
  const produto = c.w.add('IFCCABLESEGMENT', [gid(`condutor:${cond.id}`), OMIT, stepString(nome), OMIT, stepString(`Condutor ${cond.papel}`), ref(place), OMIT, OMIT, en('CONDUCTORSEGMENT')]);
  st.contained.push(produto);
  const circuito = c.p.circuitosEletricos?.[cond.circuitoId];
  const props: Array<[string, PropInput]> = [
    ['Circuito', circuito?.nome ?? cond.circuitoId],
    ['Papel', cond.papel],
    ['SecaoMm2', { ifc: 'IFCREAL', value: cond.secaoMm2 }],
    ['Cor', cond.corNome],
    ['Trechos', cond.trechoIds.filter((id) => produtos.has(id)).join(', ')],
  ];
  // Medidas positivas (m): comprimento zero (peça sem pontas) não é escrito.
  if (cond.comprimentoM > 0) props.push(['Comprimento', { ifc: 'IFCPOSITIVELENGTHMEASURE', value: cond.comprimentoM }], ['ComprimentoComSobra', { ifc: 'IFCPOSITIVELENGTHMEASURE', value: cond.comprimentoComSobraM }]);
  if (cond.comandoId !== undefined) props.push(['Comando', cond.comandoId]);
  addPropertySet(c, `pset:condutor:${cond.id}`, PSET_CONDUTOR, props, produto);
  return produto;
}

function addCircuitos(c: IfcCtx, produtos: ReadonlyMap<string, number>): void {
  const consulta = consultarCircuitos(c.p);
  const nomesDosQuadros = new Map(consulta.quadros.map((q) => [q.id, q.nome] as const));
  const fiacao = fiacaoDoProjeto(c.p);
  for (const circ of [...consulta.circuitos].sort(porId)) {
    const membros = circ.pontos.flatMap((pt) => { const id = produtos.get(pt.componenteId); return id === undefined ? [] : [id]; });
    if (membros.length === 0) continue;
    for (const cond of fiacao.condutores) {
      if (cond.circuitoId !== circ.id) continue;
      const id = addCondutor(c, cond, circ.quadroId, produtos);
      if (id !== undefined) membros.push(id);
    }
    const quadro = circ.quadroId !== undefined ? nomesDosQuadros.get(circ.quadroId) ?? circ.quadroId : undefined;
    const grupo = c.w.add('IFCDISTRIBUTIONCIRCUIT', [gid(`circuito:${circ.id}`), OMIT, stepString(circ.nome), stepString(ROTULO_TIPO_CIRCUITO[circ.tipo]), quadro !== undefined ? stepString(quadro) : OMIT, OMIT, en('ELECTRICAL')]);
    atribuir(c, `circuito:${circ.id}:membros`, grupo, [...new Set(membros)]);
    if (c.buildingId !== undefined) c.w.add('IFCRELSERVICESBUILDINGS', [gid(`circuito:${circ.id}:predio`), OMIT, OMIT, OMIT, ref(grupo), list([ref(c.buildingId)])]);
    const props: Array<[string, PropValue]> = [['PotenciaTotalVA', circ.totalVA], ['Tensao', circ.tensao]];
    const comprimento = circ.quadroId !== undefined ? comprimentoDoCircuito(c.p, circ).comprimentoM : null;
    if (comprimento !== null) props.push(['Comprimento', comprimento]);
    if (quadro !== undefined) props.push(['Quadro', quadro]);
    addPropertySet(c, `pset:circuito:${circ.id}`, PSET_CIRCUITO, props, grupo);
  }
}

/** Dispositivos (instâncias com `caixaId`) de cada caixa: um `IFCRELAGGREGATES` por caixa. */
function addCaixas(c: IfcCtx, produtos: ReadonlyMap<string, number>): void {
  const comCaixa = Object.values(c.p.elements).filter((e): e is Component => isComponent(e) && e.caixaId !== undefined).sort(porId);
  const porCaixa = new Map<Id, number[]>();
  const agregados = new Set<number>();
  for (const d of comCaixa) {
    const dispositivo = produtos.get(d.id);
    const caixa = d.caixaId === undefined || d.caixaId === d.id ? undefined : produtos.get(d.caixaId);
    if (dispositivo === undefined || caixa === undefined || !recolocarSob(c.w, dispositivo, caixa)) continue;
    agregados.add(dispositivo);
    const lista = porCaixa.get(d.caixaId!);
    if (lista) lista.push(dispositivo);
    else porCaixa.set(d.caixaId!, [dispositivo]);
  }
  for (const [caixaId, dispositivos] of [...porCaixa].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    c.w.add('IFCRELAGGREGATES', [gid(`caixa:${caixaId}`), OMIT, OMIT, OMIT, ref(produtos.get(caixaId)!), list(dispositivos.map(ref))]);
  }
  for (const st of c.storeys.values()) {
    const ficam = st.contained.filter((id) => !agregados.has(id));
    st.contained.splice(0, st.contained.length, ...ficam);
  }
}

/** Escreve sistemas, circuitos e caixas depois das portas e das conexões. `produtos`: id do componente → id STEP do produto. */
export function addSistemasECircuitos(c: IfcCtx, produtos: ReadonlyMap<string, number>): void {
  addSistemas(c, produtos);
  addCircuitos(c, produtos);
  addCaixas(c, produtos);
}
