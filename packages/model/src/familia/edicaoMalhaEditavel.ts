import { idLivre } from './edicaoApoio.ts';
import { editarCorpo, adicionarCorpo, criarCorpoPadrao } from './edicaoCorpos.ts';
import { LIMITE_FACES_CONTROLE, caixaControle, malhaDeTriangulos, problemaDaMalha, type MalhaControle } from './malhaEditavel.ts';
import type { Familia } from './tipos.ts';
import type { Corpo, FormaCorpo } from './tiposCorpo.ts';

/*
 * Operações de FAMÍLIA sobre corpos de malha editável (etapa C). Mesmo contrato de `edicaoCorpos.ts`: puras sobre o rascunho,
 * `null` em sucesso ou o motivo em português; com erro a família fica como estava. A interface chama estas funções dentro de
 * `executar`, então cada gesto vira UM passo de desfazer.
 */

export type FormaMalhaEditavel = Extract<FormaCorpo, { tipo: 'malhaEditavel' }>;

function corpoEditavel(f: Familia, id: string): { corpo: Corpo; forma: FormaMalhaEditavel } | string {
  const corpo = f.corpos?.find((c) => c.id === id);
  if (corpo === undefined) return `corpo “${id}” não existe`;
  if (corpo.forma.tipo !== 'malhaEditavel') return 'este corpo não é uma malha editável; use “Converter para editável”';
  return { corpo, forma: corpo.forma };
}

/** Grava a malha de controle (vértices, faces, vincos) e, se vier, o nível de subdivisão. A confirmação é a validação do corpo. */
export function gravarMalhaEditavel(f: Familia, corpoId: string, malha: MalhaControle, subdivisao?: number): string | null {
  const achado = corpoEditavel(f, corpoId);
  if (typeof achado === 'string') return achado;
  const nivel = subdivisao ?? achado.forma.subdivisao ?? 0;
  const motivo = problemaDaMalha(malha, nivel);
  if (motivo !== null) return motivo;
  const forma: FormaMalhaEditavel = {
    ...achado.forma,
    vertices: malha.vertices.slice(),
    faces: malha.faces.map((x) => x.slice()),
    subdivisao: nivel,
  };
  if (malha.vincos !== undefined && Object.keys(malha.vincos).length > 0) forma.vincos = { ...malha.vincos };
  else delete forma.vincos;
  if (malha.materiais !== undefined && malha.materiais.some((x) => x !== '')) forma.materiais = malha.materiais.slice();
  else delete forma.materiais;
  if (nivel === 0) delete forma.subdivisao;
  return editarCorpo(f, corpoId, { forma });
}

/** Malha de controle do corpo editável (cópia), ou `null` se o corpo não for editável. */
export function malhaDoCorpoEditavel(corpo: Corpo | undefined): MalhaControle | null {
  if (corpo === undefined || corpo.forma.tipo !== 'malhaEditavel') return null;
  const forma = corpo.forma;
  return {
    vertices: forma.vertices.slice(),
    faces: forma.faces.map((x) => x.slice()),
    ...(forma.vincos !== undefined ? { vincos: { ...forma.vincos } } : {}),
    ...(forma.materiais !== undefined ? { materiais: forma.materiais.slice() } : {}),
  };
}

/** Cria um corpo de malha editável (cubo de 400 mm) pronto para esculpir; devolve o id novo via `saida`. */
export function adicionarMalhaEditavel(f: Familia, opcoes: { movel?: boolean; saida?: { id: string } } = {}): string | null {
  const ids = new Set<string>([...f.pecas.map((p) => p.id), ...(f.aninhados ?? []).map((a) => a.id), ...(f.corpos ?? []).map((c) => c.id)]);
  const id = idLivre('malha', [...ids]);
  const corpo = criarCorpoPadrao('malhaEditavel', id, { movel: opcoes.movel === true });
  const erro = adicionarCorpo(f, corpo);
  if (erro === null && opcoes.saida !== undefined) opcoes.saida.id = id;
  return erro;
}

/**
 * Peça de chapa → corpo de malha editável, no mesmo lugar e com a mesma aparência (material, repetição, condição, grupo).
 * Fica a caixa da peça (3 fórmulas de medida mantidas: mudar L/A/P continua esticando). Recusa peça da caixaria (é refeita a
 * cada compilação), contorno livre e chapa inclinada. Materiais por face, fita e usinagens não passam para a malha.
 */
export function converterPecaEmEditavel(f: Familia, pecaId: string): string | null {
  const indice = f.pecas.findIndex((p) => p.id === pecaId);
  const peca = f.pecas[indice];
  if (peca === undefined) return `peça “${pecaId}” não existe`;
  if (f.caixaria !== undefined && pecaId.startsWith('cx_')) return 'esta peça é gerada pela caixaria; desvincule-a antes de converter';
  if (peca.contorno !== undefined) return 'peça com contorno livre ainda não converte; use uma peça retangular';
  if (peca.inclinacao !== undefined && peca.inclinacao.trim() !== '' && peca.inclinacao.trim() !== '0') return 'peça inclinada ainda não converte';
  const [t0, t1] = peca.tamanho;
  const dimensoes: [string, string, string] =
    peca.eixo === 'z' ? [t0, t1, peca.espessura] : peca.eixo === 'x' ? [peca.espessura, t0, t1] : [t0, peca.espessura, t1];
  const caixa = caixaControle();
  const corpo: Corpo = {
    id: peca.id,
    nome: peca.nome,
    papel: 'corpo',
    quadro: { origem: [peca.origem[0], peca.origem[1], peca.origem[2]] },
    forma: { tipo: 'malhaEditavel', largura: dimensoes[0], profundidade: dimensoes[1], altura: dimensoes[2], vertices: caixa.vertices, faces: caixa.faces },
  };
  const material = peca.aparencia ?? peca.material ?? peca.chapa;
  if (material !== undefined) corpo.material = material;
  if (peca.vazio === true) corpo.vazio = true;
  if (peca.repetir !== undefined) corpo.repetir = peca.repetir;
  if (peca.matriz !== undefined) corpo.matriz = peca.matriz;
  if (peca.espelho !== undefined) corpo.espelho = peca.espelho;
  if (peca.deformar !== undefined) corpo.deformar = peca.deformar;
  if (peca.quando !== undefined) corpo.quando = peca.quando;
  if (peca.detalhe3d !== undefined) corpo.detalhe3d = peca.detalhe3d;
  if (peca.grupo !== undefined) corpo.grupo = peca.grupo;
  // Ensaio numa cópia rasa (lista de corpos própria): só grava na família real se o corpo for aceito.
  const copia: Familia = { ...f, pecas: f.pecas.filter((p) => p.id !== pecaId), corpos: [...(f.corpos ?? [])] };
  const erro = adicionarCorpo(copia, corpo);
  if (erro !== null) return erro;
  f.pecas.splice(indice, 1);
  return adicionarCorpo(f, corpo);
}

/**
 * Corpo paramétrico (extrusão, revolução, varredura, malha importada…) → malha editável. A forma passa a ser a malha que o
 * corpo gerava com as medidas de AGORA (`posicoesM` e `indices`, em metros, no quadro do corpo): os parâmetros da forma antiga
 * deixam de valer, mas quadro, material e demais campos ficam. O caminho de volta não existe (desfazer restaura).
 */
export function converterCorpoEmEditavel(f: Familia, corpoId: string, posicoesM: readonly number[], indices: readonly number[]): string | null {
  const corpo = f.corpos?.find((c) => c.id === corpoId);
  if (corpo === undefined) return `corpo “${corpoId}” não existe`;
  if (corpo.forma.tipo === 'malhaEditavel') return 'este corpo já é uma malha editável';
  let min: [number, number, number] = [Infinity, Infinity, Infinity];
  let max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 2 < posicoesM.length; i += 3) {
    min = [Math.min(min[0], posicoesM[i]!), Math.min(min[1], posicoesM[i + 1]!), Math.min(min[2], posicoesM[i + 2]!)];
    max = [Math.max(max[0], posicoesM[i]!), Math.max(max[1], posicoesM[i + 1]!), Math.max(max[2], posicoesM[i + 2]!)];
  }
  if (!Number.isFinite(min[0] + max[0])) return 'o corpo não gerou malha para converter';
  const extMm = [0, 1, 2].map((i) => Math.max(1, Math.round((max[i]! - min[i]!) * 1000 * 1000) / 1000)) as [number, number, number];
  const malha = malhaDeTriangulos(posicoesM, indices, [extMm[0] / 1000, extMm[1] / 1000, extMm[2] / 1000]);
  if (malha === null) return 'o corpo não gerou malha para converter';
  if (malha.faces.length > LIMITE_FACES_CONTROLE) return `a malha tem ${malha.faces.length} faces (limite ${LIMITE_FACES_CONTROLE}); reduza os segmentos antes de converter`;
  const forma: FormaMalhaEditavel = {
    tipo: 'malhaEditavel',
    largura: String(extMm[0]),
    profundidade: String(extMm[1]),
    altura: String(extMm[2]),
    vertices: malha.vertices,
    faces: malha.faces,
  };
  const patch: Partial<Omit<Corpo, 'id'>> = { forma, estofado: undefined };
  return editarCorpo(f, corpoId, patch);
}
