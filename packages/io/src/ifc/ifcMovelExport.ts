import type { Material } from '@hestia/model';
import { gid, optStr, storeyOf, type IfcCtx } from './ifcCtx.ts';
import { faceSetOf, tessellatedShape } from './ifcGeneric.ts';
import { addPropertySet } from './ifcProperties.ts';
import { addSurfaceStyle } from './ifcStyles.ts';
import { localPlacement } from './ifcSolids.ts';
import { list, OMIT, ref, stepString } from './ifcStep.ts';
import type { IfcMovelGeo, IfcMovelMaterialGeo, IfcMovelParteGeo } from './ifcTypes.ts';

/*
 * Móvel exportado do editor de móveis no IFC4: um `IFCFURNITURE` pai com o nome do móvel e as peças como partes
 * (`IFCRELAGGREGATES`), cada parte com a sua malha (`IFCTRIANGULATEDFACESET`, uma face set por material quando há
 * material por face) e o seu material da biblioteca (`IFCMATERIAL` + `IFCSTYLEDITEM` + `IFCRELASSOCIATESMATERIAL`).
 * Reaproveita o escritor STEP e os auxiliares do exportador do projeto; o `Hestia_Movel` do pai leva nome e contagem.
 */

interface MaterialEscrito {
  entidade: number;
  estilo: number;
  nome: string;
}

const corFallback = (cor: string): string => (/^#[0-9a-fA-F]{6}$/.test(cor.trim()) ? cor.trim() : '#b0b0b0');

function materialParaModelo(m: IfcMovelMaterialGeo): Material {
  return {
    id: m.id,
    name: m.nome || m.id,
    color: corFallback(m.cor),
    hatch: 'solid',
    gloss: Number.isFinite(m.gloss) ? Math.min(1, Math.max(0, m.gloss ?? 0.25)) : 0.25,
    opacity: Number.isFinite(m.opacity) ? Math.min(1, Math.max(0, m.opacity ?? 1)) : 1,
    cost: 0,
    unit: 'm2',
  };
}

function escreverMaterial(c: IfcCtx, m: IfcMovelMaterialGeo, cache: Map<string, MaterialEscrito>): MaterialEscrito {
  const chave = `${m.id}|${m.nome}|${m.cor}|${m.opacity ?? 1}|${m.gloss ?? 0.25}`;
  const existente = cache.get(chave);
  if (existente !== undefined) return existente;
  const w = c.w;
  const nome = m.nome || m.id;
  const entidade = w.add('IFCMATERIAL', [stepString(nome), OMIT, OMIT]);
  const estilo = addSurfaceStyle(c, materialParaModelo(m));
  // Caminho canônico da aparência do material no IFC4 (o mesmo de `ifcStyles.addMaterialStyle`).
  const item = w.add('IFCSTYLEDITEM', [OMIT, list([ref(estilo)]), OMIT]);
  const rep = w.add('IFCSTYLEDREPRESENTATION', [ref(c.ctx), stepString('Style'), stepString('Style'), list([ref(item)])]);
  w.add('IFCMATERIALDEFINITIONREPRESENTATION', [stepString(nome), OMIT, list([ref(rep)]), ref(entidade)]);
  const registro: MaterialEscrito = { entidade, estilo, nome };
  cache.set(chave, registro);
  return registro;
}

/** Material de reserva para uma parte sem material resolvido (cinza neutro, nunca deixa a parte sem associação). */
const MATERIAL_RESERVA: IfcMovelMaterialGeo = { id: 'sem_material', nome: 'Sem material', cor: '#b0b0b0', gloss: 0.25, opacity: 1 };

function partesDaMalha(parte: IfcMovelParteGeo): Array<{ materialId: string; indices: number[] }> {
  const total = Math.floor(parte.indices.length / 3);
  const grupos = parte.grupos.length > 0 ? parte.grupos : [{ start: 0, count: parte.indices.length, materialId: '' }];
  const saida: Array<{ materialId: string; indices: number[] }> = [];
  for (const g of grupos) {
    const inicio = Math.max(0, Math.min(total, Math.floor(g.start / 3)));
    const fim = Math.max(inicio, Math.min(total, Math.floor((g.start + g.count) / 3)));
    if (fim <= inicio) continue;
    const indices: number[] = [];
    for (let t = inicio; t < fim; t++) indices.push(parte.indices[t * 3]!, parte.indices[t * 3 + 1]!, parte.indices[t * 3 + 2]!);
    saida.push({ materialId: g.materialId, indices });
  }
  return saida;
}

function associarMateriais(c: IfcCtx, chave: string, produto: number, materiais: readonly MaterialEscrito[]): void {
  if (materiais.length === 0) return;
  const w = c.w;
  const refs = materiais.map((m) => ref(m.entidade));
  const relacionado =
    refs.length === 1
      ? refs[0]!
      : ref(
          w.add('IFCMATERIALCONSTITUENTSET', [
            stepString(chave),
            OMIT,
            list(
              materiais.map((m, i) =>
                ref(w.add('IFCMATERIALCONSTITUENT', [stepString(m.nome), OMIT, refs[i]!, OMIT, OMIT])),
              ),
            ),
          ]),
        );
  w.add('IFCRELASSOCIATESMATERIAL', [gid(`mat:movel:${chave}`), OMIT, OMIT, OMIT, list([ref(produto)]), relacionado]);
}

/** Uma parte do móvel: produto `IFCFURNITURE` filho com a malha e os materiais (por peça ou por face). */
function escreverParte(
  c: IfcCtx,
  movel: IfcMovelGeo,
  parte: IfcMovelParteGeo,
  elev: number,
  parentPlace: number,
  materialPorId: ReadonlyMap<string, IfcMovelMaterialGeo>,
  cache: Map<string, MaterialEscrito>,
): number | null {
  const w = c.w;
  const grupos = partesDaMalha(parte);
  if (grupos.length === 0) return null;
  const items: number[] = [];
  const materiais: MaterialEscrito[] = [];
  const vistos = new Set<string>();
  for (const grupo of grupos) {
    const faceSet = faceSetOf(w, { positions: parte.positions, indices: grupo.indices }, elev);
    if (faceSet === null) continue;
    items.push(faceSet);
    const dados = materialPorId.get(grupo.materialId) ?? MATERIAL_RESERVA;
    const escrito = escreverMaterial(c, dados, cache);
    w.add('IFCSTYLEDITEM', [ref(faceSet), list([ref(escrito.estilo)]), OMIT]);
    const chaveMat = `${escrito.entidade}`;
    if (!vistos.has(chaveMat)) {
      vistos.add(chaveMat);
      materiais.push(escrito);
    }
  }
  if (items.length === 0) return null;
  const shape = tessellatedShape(w, c.ctx, items.length === 1 ? items[0]! : items);
  const place = localPlacement(w, parentPlace, [0, 0, 0]);
  const produto = w.add('IFCFURNITURE', [
    gid(`movel:${movel.id}:peca:${parte.id}`),
    OMIT,
    stepString(parte.nome),
    OMIT,
    stepString('Peca do movel'),
    ref(place),
    ref(shape),
    optStr(parte.id),
    OMIT,
  ]);
  associarMateriais(c, `${movel.id}:${parte.id}`, produto, materiais);
  addPropertySet(c, `pset:movel:${movel.id}:${parte.id}`, 'Hestia_Peca', [
    ['Id', parte.id],
    ['Nome', parte.nome],
    ['Material', materiais[0]?.nome ?? ''],
  ], produto);
  return produto;
}

/** Móveis exportados: pai `IFCFURNITURE` contido no pavimento, partes agregadas por `IFCRELAGGREGATES`. */
export function addMoveisExportados(c: IfcCtx, moveis: readonly IfcMovelGeo[] | undefined): void {
  if (moveis === undefined || moveis.length === 0) return;
  const cache = new Map<string, MaterialEscrito>();
  for (const movel of moveis) {
    const nivelId = movel.levelId ?? c.p.levels[0]?.id;
    const st = nivelId === undefined ? undefined : storeyOf(c, nivelId);
    if (st === undefined) continue;
    const w = c.w;
    const parentPlace = localPlacement(w, st.place, [0, 0, 0]);
    const pai = w.add('IFCFURNITURE', [
      gid(`movel:${movel.id}`),
      OMIT,
      stepString(movel.nome || movel.id),
      OMIT,
      stepString(movel.familyId ?? 'Movel'),
      ref(parentPlace),
      OMIT,
      optStr(movel.id),
      OMIT,
    ]);
    st.contained.push(pai);
    const materialPorId = new Map(movel.materiais.map((m) => [m.id, m] as const));
    const partesIds: number[] = [];
    for (const parte of movel.partes) {
      const produto = escreverParte(c, movel, parte, st.elev, parentPlace, materialPorId, cache);
      if (produto !== null) partesIds.push(produto);
    }
    if (partesIds.length > 0) {
      w.add('IFCRELAGGREGATES', [gid(`agg:movel:${movel.id}`), OMIT, OMIT, OMIT, ref(pai), list(partesIds.map(ref))]);
    }
    addPropertySet(c, `pset:movel:${movel.id}`, 'Hestia_Movel', [
      ['Nome', movel.nome || movel.id],
      ['Familia', movel.familyId ?? ''],
      ['Partes', partesIds.length],
    ], pai);
  }
}

/** Nome do arquivo IFC do móvel: mantém o nome dado e troca a extensão por `.ifc`. */
export function nomeArquivoIfcMovel(nome: string): string {
  const base = nome.trim().replace(/[\\/:*?"<>|]+/g, '-').replace(/\.ifc$/i, '') || 'movel';
  return `${base}.ifc`;
}
