import type { IfcCtx } from './ifcCtx.ts';
import { list, OMIT, ref } from './ifcStep.ts';
import { estiloDoMaterialDoProjeto } from './ifcStyles.ts';

/*
 * Cor por peça na vista declarada: a representação de estilo do material não faz parte dela, então a cor vai num
 * `IfcStyledItem` em cada item de geometria (inclusive os de dentro de um item mapeado). Quem já tem estilo por peça fica
 * como está; os demais recebem a cor do material associado ao produto (ou ao seu tipo). Em conjunto de camadas vale a
 * primeira camada, a da face externa.
 */

interface Registro {
  tipo: string;
  args: string[];
}

/** Argumentos de primeiro nível de um registro STEP. */
function argumentos(s: string): string[] {
  const out: string[] = [];
  let nivel = 0;
  let aspas = false;
  let ini = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "'") aspas = !aspas;
    else if (aspas) continue;
    else if (ch === '(') nivel++;
    else if (ch === ')') nivel--;
    else if (ch === ',' && nivel === 0) {
      out.push(s.slice(ini, i));
      ini = i + 1;
    }
  }
  out.push(s.slice(ini));
  return out;
}

const INTERESSE = /^#(\d+)=(IFC[A-Z0-9]+)\((.*)\);$/;
/** Listas grandes de pontos e índices não entram na leitura: não apontam para material nem para representação. */
const SEM_LEITURA = new Set(['IFCCARTESIANPOINTLIST3D', 'IFCCARTESIANPOINTLIST2D', 'IFCCARTESIANPOINT', 'IFCPROPERTYSINGLEVALUE']);
/** Itens de linha (eixo, contorno) não têm superfície a colorir. */
const SEM_COR = new Set(['IFCINDEXEDPOLYCURVE', 'IFCGEOMETRICCURVESET', 'IFCGEOMETRICSET']);

const refs = (s: string | undefined): number[] => (s ? [...s.matchAll(/#(\d+)/g)].map((m) => Number(m[1])) : []);

export function addCoresPorPeca(c: IfcCtx): void {
  const doProjeto = new Map([...c.materials].map(([materialId, entidade]) => [entidade, materialId] as const));
  const estiloDaEntidade = (entidade: number): number | undefined => {
    const materialId = doProjeto.get(entidade);
    return materialId === undefined ? c.estiloDoMaterial?.get(entidade) : estiloDoMaterialDoProjeto(c, materialId);
  };
  const linhas = new Map<number, string>();
  const associacoes: Registro[] = [];
  const definicoesDeTipo: Registro[] = [];
  const estilizados = new Set<number>();
  for (const linha of c.w.written) {
    const m = INTERESSE.exec(linha);
    if (!m || SEM_LEITURA.has(m[2]!)) continue;
    const tipo = m[2]!;
    linhas.set(Number(m[1]), linha);
    if (tipo === 'IFCRELASSOCIATESMATERIAL') associacoes.push({ tipo, args: argumentos(m[3]!) });
    else if (tipo === 'IFCRELDEFINESBYTYPE') definicoesDeTipo.push({ tipo, args: argumentos(m[3]!) });
    else if (tipo === 'IFCSTYLEDITEM') estilizados.add(refs(m[3]!.slice(0, m[3]!.indexOf(',')))[0] ?? 0);
  }
  const ler = (id: number): Registro | undefined => {
    const linha = linhas.get(id);
    const m = linha === undefined ? null : INTERESSE.exec(linha);
    return m ? { tipo: m[2]!, args: argumentos(m[3]!) } : undefined;
  };
  /** `IfcMaterial` que dá a cor: o próprio, ou o do primeiro constituinte do conjunto. */
  const materialBase = (id: number): number => {
    const r = ler(id);
    if (r?.tipo !== 'IFCMATERIALCONSTITUENTSET') return id;
    const primeiro = ler(refs(r.args[2])[0] ?? 0);
    return refs(primeiro?.args[2])[0] ?? id;
  };

  const materialDoProduto = new Map<number, number>();
  for (const a of associacoes) {
    const material = materialBase(refs(a.args[5])[0] ?? 0);
    for (const alvo of refs(a.args[4])) materialDoProduto.set(alvo, material);
  }
  for (const d of definicoesDeTipo) {
    const material = materialDoProduto.get(refs(d.args[5])[0] ?? 0);
    if (material === undefined) continue;
    for (const alvo of refs(d.args[4])) if (!materialDoProduto.has(alvo)) materialDoProduto.set(alvo, material);
  }

  const colorir = (item: number, material: number): void => {
    const r = ler(item);
    if (!r || SEM_COR.has(r.tipo)) return;
    if (r.tipo === 'IFCMAPPEDITEM') {
      const mapa = ler(refs(r.args[0])[0] ?? 0);
      const rep = ler(refs(mapa?.args[1])[0] ?? 0);
      for (const sub of refs(rep?.args[3])) colorir(sub, material);
      return;
    }
    if (estilizados.has(item)) return;
    const estilo = estiloDaEntidade(material);
    if (estilo === undefined) return;
    estilizados.add(item);
    c.w.add('IFCSTYLEDITEM', [ref(item), list([ref(estilo)]), OMIT]);
  };
  for (const [produto, material] of [...materialDoProduto].sort(([a], [b]) => a - b)) {
    const forma = ler(refs(ler(produto)?.args[6])[0] ?? 0);
    if (forma?.tipo !== 'IFCPRODUCTDEFINITIONSHAPE') continue;
    for (const rep of refs(forma.args[2])) for (const item of refs(ler(rep)?.args[3])) colorir(item, material);
  }
}
