import { LIMITES, LIMITES_CORPO, ID_QUADRO_ELETRICO, corposDosModulosDoQuadro, corposDoInteriorQuadroConfiguravel, disporModulosQuadro, filtrarCorposInteriorLegado, problemaDaMalha, subdividir, tentar, triangulosDaMalha, type Corpo, type Env, type Familia, type FormaCorpo, type InteriorInstanciaQuadro, type ModuloQuadro, type OpcoesModulosDin, type Perfil } from '@hestia/model';
import { resolverCaminho } from './corposCaminho.ts';
import { resolverLigacoes } from './corposLigacoes.ts';
import { corposDaPlaca, type OpcoesPlacaCorpos } from './placaCorpos.ts';
import { malhaDosCorpos, marcarDetalhePequenoReduzido } from './corposMalha.ts';
import { resolverPerfil } from './corposPerfil.ts';
import { comporEspelho, resolverDeformadores, resolverEspelhoParaCopia, resolverMatriz } from './resolverTransformacoes.ts';
import type { CaminhoResolvido, CorpoResolvido, FormaCorpoResolvida, LigacaoResolvida, PerfilResolvido } from './corposTipos.ts';
import type { DeformadorResolvido, TransformacaoResolvida } from './transformacoesTipos.ts';
import type { ErroResolucao } from './pecas.ts';

/*
 * Resolução dos CORPOS e LIGAÇÕES da família dentro de `resolverFamilia` (ficha A7, CONTRATO §2 e §3). Texto em mm e graus;
 * saída em metros e radianos. Nunca lança: cada problema vira um `ErroResolucao` com `onde` (`corpos[id].forma.perfil`) e o
 * corpo ou a ligação afetada fica de fora. Sem corpos e sem ligações, devolve listas vazias e nenhum erro.
 *
 * Caixa dos corpos (decisão da A7): a caixa envolvente sai da malha dos corpos SÓLIDOS, que já inclui revolução, varredura e
 * transição com a posição final. É mais cara que a caixa dos pontos do perfil, mas não erra o toro nem o cotovelo. Os cortes
 * (`vazio`/`furar`) ficam de fora (`semCortes`): são internos ao sólido e não mudam os extremos, e o CSG é a parte cara — o
 * desenho fino ainda o faz em `malhaDosCorpos`. Corpos vazios (fantasmas) não entram na caixa.
 */

/** Caixa envolvente dos corpos sólidos, em metros, no sistema da família. */
export interface CaixaCorpos {
  min: [number, number, number];
  max: [number, number, number];
}

export interface ResultadoCorposDaFamilia {
  corpos: CorpoResolvido[];
  ligacoes: LigacaoResolvida[];
  caixaCorpos: CaixaCorpos | null;
  erros: ErroResolucao[];
}

/** mm arredondado a 1 µm (3 casas), como o resolvedor de peças. */
const mm3 = (v: number): number => Math.round(v * 1000) / 1000;
/** mm → m arredondado a 1 µm (6 casas). */
const metros = (v: number): number => Math.round(v * 1000) / 1e6;
/** Segmentos padrão de revolução por volta completa (CONTRATO §2.3). */
const SEGMENTOS_VOLTA = 32;

const ehVerdadeiro = (v: unknown): boolean => (typeof v === 'string' ? v !== '' : Boolean(v));

/** Avalia uma fórmula como número (mm). Erro vai para `erros` com `onde` e devolve `null`. */
function numero(src: string, env: Env, onde: string, erros: ErroResolucao[]): number | null {
  const r = tentar(src, env);
  if (!r.ok) { erros.push({ onde, mensagem: r.erro.message }); return null; }
  if (typeof r.valor !== 'number' || !Number.isFinite(r.valor)) { erros.push({ onde, mensagem: 'a fórmula não resulta em número' }); return null; }
  return mm3(r.valor);
}

/** Como `numero`, mas exige valor > 0. */
function positivo(src: string, env: Env, onde: string, erros: ErroResolucao[]): number | null {
  const v = numero(src, env, onde, erros);
  if (v === null) return null;
  if (!(v > 0)) { erros.push({ onde, mensagem: 'precisa ser maior que 0' }); return null; }
  return v;
}

const CATEGORIAS_DETALHE_REDUZIDO = new Set(['dispositivo_eletrico', 'luminaria', 'eletroduto']);

/** Elétricas, preventivo e quadro aceitam a redução de detalhe pequeno; móveis e demais famílias preservam a malha exata. */
function reduzirDetalhePequenoDaFamilia(f: Pick<Familia, 'id' | 'categoria'>): boolean {
  return f.id.startsWith('fam_inc_') || f.id.startsWith('fam_quadro') || CATEGORIAS_DETALHE_REDUZIDO.has(f.categoria ?? '');
}

/**
 * Resultado com erro de fórmula já registrado em `erros` não gera uma segunda mensagem genérica: o gerador só acrescenta
 * a sua quando nenhuma fórmula falhou durante a chamada.
 */
function perfilDoCorpo(perfil: Perfil, env: Env, onde: string, erros: ErroResolucao[], reduzirPequenos: boolean): PerfilResolvido | null {
  const antes = erros.length;
  const r = resolverPerfil(perfil, (expr) => numero(expr, env, onde, erros) ?? Number.NaN, { reduzirPequenos });
  if (r.ok) return r.perfil;
  if (erros.length === antes) erros.push({ onde, mensagem: r.erro });
  return null;
}

/** Matriz de rotação `R = Rz · Ry · Rx` (graus, ordem `[rx, ry, rz]`), 9 números por linha. */
function matrizRotacao(graus: readonly [number, number, number]): number[] {
  const [rx, ry, rz] = graus.map((g) => (g * Math.PI) / 180);
  const [cx, sx] = [Math.cos(rx!), Math.sin(rx!)];
  const [cy, sy] = [Math.cos(ry!), Math.sin(ry!)];
  const [cz, sz] = [Math.cos(rz!), Math.sin(rz!)];
  const Rx = [1, 0, 0, 0, cx, -sx, 0, sx, cx];
  const Ry = [cy, 0, sy, 0, 1, 0, -sy, 0, cy];
  const Rz = [cz, -sz, 0, sz, cz, 0, 0, 0, 1];
  const mul = (a: number[], b: number[]): number[] =>
    Array.from({ length: 9 }, (_, k) => {
      const i = Math.floor(k / 3);
      const j = k % 3;
      return (a[i * 3]! * b[j]! + a[i * 3 + 1]! * b[3 + j]! + a[i * 3 + 2]! * b[6 + j]!);
    });
  // Arredonda a 1e-12 para tirar ruído de ponto flutuante (cos 90° etc.) e o zero negativo.
  return mul(Rz, mul(Ry, Rx)).map((v) => Math.round(v * 1e12) / 1e12 + 0);
}

interface MalhaEditavelResolvida {
  largura: number;
  profundidade: number;
  altura: number;
  subdivisao: number;
  posicoes: number[];
  normais: number[];
  indices: number[];
  porMaterial?: Array<{ material: string; indices: number[] }>;
}

/**
 * Memória da triangulação de cada forma `malhaEditavel` por objeto `forma`: o histórico imutável da família preserva a
 * mesma referência das formas que não mudaram, então inserir/mover um corpo não re-triangula os outros. A chave inclui
 * as medidas resolvidas (fórmulas podem mudar sem trocar a forma) e a subdivisão.
 */
const MALHAS_EDITAVEIS = new WeakMap<object, MalhaEditavelResolvida>();

function formaDoCorpo(forma: FormaCorpo, env: Env, id: string, erros: ErroResolucao[], reduzirPequenos: boolean): FormaCorpoResolvida | null {
  const onde = (campo: string): string => `corpos[${id}].forma.${campo}`;
  switch (forma.tipo) {
    case 'extrusao': {
      const perfil = perfilDoCorpo(forma.perfil, env, onde('perfil'), erros, reduzirPequenos);
      const comprimento = positivo(forma.comprimento, env, onde('comprimento'), erros);
      const arr = forma.arredondarArestas === undefined ? 0 : numero(forma.arredondarArestas, env, onde('arredondarArestas'), erros);
      const ch = forma.chanfrarArestas === undefined ? 0 : numero(forma.chanfrarArestas, env, onde('chanfrarArestas'), erros);
      if (perfil === null || comprimento === null || arr === null || ch === null) return null;
      if (arr < 0 || ch < 0) {
        erros.push({ onde: onde(arr < 0 ? 'arredondarArestas' : 'chanfrarArestas'), mensagem: 'medida não pode ser negativa' });
        return null;
      }
      return {
        tipo: 'extrusao',
        perfil,
        comprimento: metros(comprimento),
        ...(arr > 0 ? { arredondarArestas: metros(arr) } : {}),
        ...(ch > 0 ? { chanfrarArestas: metros(ch) } : {}),
      };
    }
    case 'revolucao': {
      const perfil = perfilDoCorpo(forma.perfil, env, onde('perfil'), erros, reduzirPequenos);
      const angulo = numero(forma.angulo, env, onde('angulo'), erros);
      if (perfil === null || angulo === null) return null;
      if (!(angulo > 0 && angulo <= 360)) { erros.push({ onde: onde('angulo'), mensagem: 'ângulo precisa estar entre 0 e 360 graus' }); return null; }
      let segmentos = Math.max(1, Math.round((SEGMENTOS_VOLTA * angulo) / 360));
      if (forma.segmentos !== undefined) {
        const s = numero(forma.segmentos, env, onde('segmentos'), erros);
        if (s === null) return null;
        segmentos = Math.round(s);
      }
      if (segmentos < 1 || segmentos > LIMITES_CORPO.segmentosCirculo) {
        erros.push({ onde: onde('segmentos'), mensagem: `segmentos deve estar entre 1 e ${LIMITES_CORPO.segmentosCirculo}` });
        return null;
      }
      const afastamento = forma.afastamento === undefined ? 0 : numero(forma.afastamento, env, onde('afastamento'), erros);
      if (afastamento === null) return null;
      return {
        tipo: 'revolucao',
        perfil,
        angulo: (angulo * Math.PI) / 180,
        segmentos,
        afastamento: metros(afastamento),
        centradoNoEixo: forma.perfil.tipo !== 'poligono',
      };
    }
    case 'varredura': {
      const perfil = perfilDoCorpo(forma.perfil, env, onde('perfil'), erros, reduzirPequenos);
      if (perfil === null) return null;
      const antes = erros.length;
      const r = resolverCaminho(forma.caminho, (e) => numero(e, env, onde('caminho'), erros));
      if (!r.ok) {
        if (erros.length === antes) erros.push({ onde: onde('caminho'), mensagem: r.erro });
        return null;
      }
      const caminho: CaminhoResolvido = r.caminho;
      return { tipo: 'varredura', perfil, caminho };
    }
    case 'varreduraMesclada': {
      const perfilA = perfilDoCorpo(forma.perfilA, env, onde('perfilA'), erros, reduzirPequenos);
      const perfilB = perfilDoCorpo(forma.perfilB, env, onde('perfilB'), erros, reduzirPequenos);
      if (perfilA === null || perfilB === null) return null;
      const antes = erros.length;
      const r = resolverCaminho(forma.caminho, (e) => numero(e, env, onde('caminho'), erros));
      if (!r.ok) {
        if (erros.length === antes) erros.push({ onde: onde('caminho'), mensagem: r.erro });
        return null;
      }
      const caminho: CaminhoResolvido = r.caminho;
      return { tipo: 'varreduraMesclada', perfilA, perfilB, caminho };
    }
    case 'transicao': {
      const perfilA = perfilDoCorpo(forma.perfilA, env, onde('perfilA'), erros, reduzirPequenos);
      const perfilB = perfilDoCorpo(forma.perfilB, env, onde('perfilB'), erros, reduzirPequenos);
      const comprimento = positivo(forma.comprimento, env, onde('comprimento'), erros);
      if (perfilA === null || perfilB === null || comprimento === null) return null;
      let desvio: [number, number] = [0, 0];
      if (forma.desvio !== undefined) {
        const du = numero(forma.desvio[0], env, onde('desvio[0]'), erros);
        const dv = numero(forma.desvio[1], env, onde('desvio[1]'), erros);
        if (du === null || dv === null) return null;
        desvio = [metros(du), metros(dv)];
      }
      return { tipo: 'transicao', perfilA, perfilB, comprimento: metros(comprimento), desvio };
    }
    case 'malhaEditavel': {
      const largura = positivo(forma.largura, env, onde('largura'), erros);
      const profundidade = positivo(forma.profundidade, env, onde('profundidade'), erros);
      const altura = positivo(forma.altura, env, onde('altura'), erros);
      if (largura === null || profundidade === null || altura === null) return null;
      const controle = { vertices: forma.vertices, faces: forma.faces, ...(forma.vincos !== undefined ? { vincos: forma.vincos } : {}), ...(forma.materiais !== undefined ? { materiais: forma.materiais } : {}) };
      const motivo = problemaDaMalha(controle, forma.subdivisao ?? 0);
      if (motivo !== null) {
        erros.push({ onde: onde('vertices'), mensagem: motivo });
        return null;
      }
      const larguraM = metros(largura);
      const profundidadeM = metros(profundidade);
      const alturaM = metros(altura);
      const subdivisao = forma.subdivisao ?? 0;
      const guardada = MALHAS_EDITAVEIS.get(forma);
      const geometria = guardada !== undefined
        && guardada.largura === larguraM
        && guardada.profundidade === profundidadeM
        && guardada.altura === alturaM
        && guardada.subdivisao === subdivisao
        ? guardada
        : (() => {
            const final = subdividir(controle, subdivisao);
            const tri = triangulosDaMalha(final, [larguraM, profundidadeM, alturaM]);
            let porMaterial: Array<{ material: string; indices: number[] }> | undefined;
            if (final.materiais !== undefined) {
              const grupos = new Map<string, number[]>();
              tri.faceDoTriangulo.forEach((face, t) => {
                const mat = final.materiais![face] ?? '';
                const lista = grupos.get(mat) ?? [];
                lista.push(tri.indices[t * 3]!, tri.indices[t * 3 + 1]!, tri.indices[t * 3 + 2]!);
                grupos.set(mat, lista);
              });
              porMaterial = [...grupos].map(([material, indices]) => ({ material, indices }));
            }
            const nova: MalhaEditavelResolvida = {
              largura: larguraM,
              profundidade: profundidadeM,
              altura: alturaM,
              subdivisao,
              posicoes: tri.positions,
              normais: tri.normals,
              indices: tri.indices,
              ...(porMaterial !== undefined ? { porMaterial } : {}),
            };
            MALHAS_EDITAVEIS.set(forma, nova);
            return nova;
          })();
      if (geometria.indices.length / 3 > LIMITES_CORPO.triangulosPorCorpo) {
        erros.push({ onde: onde('vertices'), mensagem: `a malha passa de ${LIMITES_CORPO.triangulosPorCorpo} triângulos` });
        return null;
      }
      return {
        tipo: 'malha',
        largura: larguraM,
        profundidade: profundidadeM,
        altura: alturaM,
        posicoes: geometria.posicoes,
        normais: geometria.normais,
        indices: geometria.indices,
        // Posições já em metros: base = medida final, o estiramento fica como identidade.
        dimensaoBase: [larguraM, profundidadeM, alturaM],
        normaisProntas: true,
        ...(geometria.porMaterial !== undefined ? { porMaterial: geometria.porMaterial } : {}),
      };
    }
    case 'malha': {
      const largura = positivo(forma.largura, env, onde('largura'), erros);
      const profundidade = positivo(forma.profundidade, env, onde('profundidade'), erros);
      const altura = positivo(forma.altura, env, onde('altura'), erros);
      if (largura === null || profundidade === null || altura === null) return null;
      if (forma.posicoes.length < 9 || forma.indices.length < 3 || forma.dimensaoBase.some((d) => !(d > 0))) {
        erros.push({ onde: onde('posicoes'), mensagem: 'malha importada inválida' });
        return null;
      }
      return {
        tipo: 'malha',
        largura: metros(largura),
        profundidade: metros(profundidade),
        altura: metros(altura),
        posicoes: forma.posicoes,
        ...(forma.normais ? { normais: forma.normais } : {}),
        indices: forma.indices,
        dimensaoBase: forma.dimensaoBase,
        ...(forma.ancoras ? { ancoras: forma.ancoras } : {}),
      };
    }
  }
}

function materialDoCorpo(c: Corpo, env: Env): string | null {
  if (c.material === undefined) return null;
  const v = env[c.material];
  return typeof v === 'string' ? v : c.material;
}

/** Um corpo já com `i`/`n` no ambiente: quadro, forma e atributos. Erro de qualquer parte descarta o corpo. */
function corpoUnico(
  c: Corpo,
  nome: string,
  indice: number,
  env: Env,
  erros: ErroResolucao[],
  transformacao?: TransformacaoResolvida,
  deformar?: DeformadorResolvido[],
  reduzirPequenos = false,
): CorpoResolvido | null {
  const onde = (campo: string): string => `corpos[${c.id}].quadro.${campo}`;
  const origem = c.quadro.origem.map((s, k) => numero(s, env, onde(`origem[${k}]`), erros));
  const graus = (c.quadro.rotacao ?? ['0', '0', '0']).map((s, k) => numero(s, env, onde(`rotacao[${k}]`), erros));
  const forma = formaDoCorpo(c.forma, env, c.id, erros, reduzirPequenos);
  if (origem.includes(null) || graus.includes(null) || forma === null) return null;
  const [ox, oy, oz] = origem as [number, number, number];
  const [rx, ry, rz] = graus as [number, number, number];
  return {
    id: c.id,
    nome,
    indice,
    papel: c.papel,
    forma,
    origem: [metros(ox), metros(oy), metros(oz)],
    rotacao: matrizRotacao([rx, ry, rz]),
    vazio: c.vazio === true,
    ...(c.vazioHospedeiro === true ? { vazioHospedeiro: true } : {}),
    ...(c.furar !== undefined && c.furar.length > 0 ? { furar: [...c.furar] } : {}),
    material: materialDoCorpo(c, env),
    detalhe3d: c.detalhe3d !== undefined ? [...c.detalhe3d] : null,
    ...(c.variarVeio !== undefined ? { variarVeio: c.variarVeio } : {}),
    vistas: c.vistas !== undefined ? [...c.vistas] : null,
    grupo: c.grupo ?? null,
    ...(deformar !== undefined && deformar.length > 0 ? { deformar } : {}),
    ...(transformacao !== undefined ? { transformacao } : {}),
  };
}

/** Divide o corpo de malha editável com materiais por face em um corpo por material; os demais passam direto. */
function separarPorMaterial(corpo: CorpoResolvido, env: Env): CorpoResolvido[] {
  const f = corpo.forma;
  if (f.tipo !== 'malha' || f.porMaterial === undefined) return [corpo];
  const { porMaterial, ...resto } = f;
  return porMaterial.map(({ material, indices }) => {
    const resolvido = material === '' ? corpo.material : typeof env[material] === 'string' ? (env[material] as string) : material;
    return { ...corpo, material: resolvido, forma: { ...resto, indices } };
  });
}

/** `repetir`, `matriz` e `espelho` do corpo (mesma regra da `Peca`): devolve um corpo por cópia válida. */
function corposDoItem(c: Corpo, env: Env, erros: ErroResolucao[], reduzirPequenos: boolean): CorpoResolvido[] {
  const numeroLocal = (src: string, onde: string): number | null => numero(src, env, onde, erros);
  const matriz = c.matriz === undefined ? null : resolverMatriz(c.matriz, { env, numero: numeroLocal }, `corpos[${c.id}].matriz`);
  if (c.matriz !== undefined && matriz === null) return [];
  const espelho = c.espelho === undefined ? null : resolverEspelhoParaCopia(c.espelho, { env, numero: numeroLocal }, `corpos[${c.id}].espelho`);
  if (c.espelho !== undefined && espelho === null) return [];

  let n = 1;
  if (matriz === null && c.repetir !== undefined) {
    const r = numero(c.repetir, env, `corpos[${c.id}].repetir`, erros);
    if (r === null) return [];
    n = Math.max(0, Math.min(LIMITES.repeticao, Math.floor(r)));
  }
  const total = matriz === null ? n : matriz.quantidade;
  const saida: CorpoResolvido[] = [];
  for (let i = 1; i <= total; i++) {
    const e: Env = c.repetir !== undefined || matriz !== null ? { ...env, i, n: total } : env;
    if (c.quando !== undefined) {
      const q = tentar(c.quando, e);
      if (!q.ok) { erros.push({ onde: `corpos[${c.id}].quando`, mensagem: q.erro.message }); continue; }
      if (!ehVerdadeiro(q.valor)) continue;
    }
    const nome = (c.repetir !== undefined || matriz !== null) && total > 1 ? `${c.nome} ${i}` : c.nome;
    const transformacao = matriz === null ? undefined : matriz.transformacao(i);
    let defs: DeformadorResolvido[] | undefined;
    if (c.deformar !== undefined) {
      const resolvidos = resolverDeformadores(c.deformar, { env: e, numero: (src, onde) => numero(src, e, onde, erros) }, `corpos[${c.id}].deformar`);
      if (resolvidos === null) continue;
      defs = resolvidos;
    }
    const unico = corpoUnico(c, nome, i, e, erros, transformacao, defs, reduzirPequenos);
    if (unico === null) continue;
    // Malha editável com material por face: um corpo por material (mesma geometria, mesma biblioteca de materiais).
    for (const corpo of separarPorMaterial(unico, e)) {
      saida.push(corpo);
      if (espelho !== null) {
        saida.push({ ...corpo, nome: `${corpo.nome} (espelhada)`, transformacao: comporEspelho(transformacao, espelho) });
      }
    }
  }
  return saida;
}

/** Caixa envolvente dos vértices da malha (x, y, z por vértice, em m). */
function caixaDaMalha(posicoes: readonly number[]): CaixaCorpos | null {
  if (posicoes.length < 3) return null;
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 2 < posicoes.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = posicoes[i + k];
      if (v === undefined) continue;
      min[k] = Math.min(min[k]!, v);
      max[k] = Math.max(max[k]!, v);
    }
  }
  return { min, max };
}

/** Corpos dos módulos DIN da instância (um por módulo), só com o interior visível, o espelho aberto e a família do quadro. */
function corposDosModulosDaInstancia(
  f: Familia,
  env: Env,
  modulos: readonly ModuloQuadro[] | undefined,
  trilhosConfig?: InteriorInstanciaQuadro['trilhosQuadro'],
): Corpo[] {
  if (!modulos || modulos.length === 0 || f.id !== ID_QUADRO_ELETRICO) return [];
  const num = (v: unknown, padrao: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : padrao);
  const interior = env.mostrarInterior === true || num(env.anguloPorta, 0) > 0;
  const espelhoAberto = env.mostrarInterior === true || num(env.anguloEspelho, 0) > 0;
  if (!interior || !espelhoAberto) return [];
  const L = num(env.L, 400);
  const A = num(env.A, 500);
  const P = num(env.P, 120);
  const modulosDIN = num(env.modulosDIN, 12);
  const trilhos = trilhosConfig ? Math.max(1, trilhosConfig.length) : num(env.trilhos, modulosDIN >= 36 ? 2 : 1);
  const posicoesPorTrilho = trilhosConfig
    ? Math.max(1, ...trilhosConfig.map((t) => Math.max(0, Math.round(t.comprimentoModulos))))
    : num(env.posicoesPorTrilho, Math.ceil(modulosDIN / Math.max(1, trilhos)));
  const hInst = num(env.hInst, 1500);
  const yMm = env.montagem === 'sobrepor' ? -P : 0;
  const corBruta = env.alavancaCor;
  const alavancaCor = corBruta === 'preto' || corBruta === 'cinza' ? corBruta : 'vermelho';
  const alavancaPosicao = env.alavancaPosicao === 'ligada' ? 'ligada' : 'desligada';
  const dpsFalha = env.dpsFalha === true;
  const faseBruta = typeof env.fase === 'string' ? env.fase : 'R';
  const fase = faseBruta === 'S_branco' || faseBruta === 'S_preto' || faseBruta === 'T_marrom' || faseBruta === 'T_azul' ? faseBruta : 'R';
  const opcoes: OpcoesModulosDin = { alavancaCor, alavancaPosicao, dpsFalha, fase, yMm, zMm: hInst - A / 2 };
  return corposDosModulosDoQuadro(disporModulosQuadro(modulos, {
    L, A, P, trilhos, posicoesPorTrilho,
    ...(trilhosConfig ? { trilhosConfig } : {}),
  }), opcoes);
}

/** Resolve corpos e ligações da família. `env` é o ambiente final de `resolverFamilia` (parâmetros e derivados já avaliados). */
export function resolverCorposDaFamilia(
  f: Familia,
  env: Env,
  opcoesPlaca: OpcoesPlacaCorpos = {},
  modulosQuadro?: readonly ModuloQuadro[],
  interiorQuadro?: InteriorInstanciaQuadro,
  fluxoCorpos?: readonly Corpo[],
): ResultadoCorposDaFamilia {
  const erros: ErroResolucao[] = [];
  const reduzirPequenos = reduzirDetalhePequenoDaFamilia(f);
  const declarados = f.corpos ?? [];
  if (declarados.length > LIMITES_CORPO.corpos) erros.push({ onde: 'corpos', mensagem: `a família passa de ${LIMITES_CORPO.corpos} corpos` });
  let corpos: CorpoResolvido[] = [];
  for (const c of declarados.slice(0, LIMITES_CORPO.corpos)) corpos.push(...corposDoItem(c, env, erros, reduzirPequenos));
  if (interiorQuadro) corpos = filtrarCorposInteriorLegado(corpos, interiorQuadro);
  for (const c of corposDosModulosDaInstancia(f, env, modulosQuadro, interiorQuadro?.trilhosQuadro)) corpos.push(...corposDoItem(c, env, erros, reduzirPequenos));
  // Geometria própria do interior configurável (trilhos, barramentos, isoladores e fios): só com a porta aberta.
  if (interiorQuadro && f.id === ID_QUADRO_ELETRICO) {
    const interiorAberto = env.mostrarInterior === true || (typeof env.anguloPorta === 'number' && env.anguloPorta > 0) || (typeof env.anguloPorta === 'string' && Number(env.anguloPorta) > 0);
    if (interiorAberto) for (const c of corposDoInteriorQuadroConfiguravel(f, env, modulosQuadro, interiorQuadro)) corpos.push(...corposDoItem(c, env, erros, reduzirPequenos));
  }
  corpos.push(...corposDaPlaca(f, env, opcoesPlaca));
  // Fluxo dos circuitos do quadro (ficha elet-quadro-fluxo): cabos e trajeto externo já resolvidos no modelo.
  if (fluxoCorpos && fluxoCorpos.length > 0) for (const c of fluxoCorpos) corpos.push(...corposDoItem(c, env, erros, reduzirPequenos));

  if (reduzirPequenos) marcarDetalhePequenoReduzido(corpos);

  let caixaCorpos: CaixaCorpos | null = null;
  if (corpos.length > 0) {
    const malha = malhaDosCorpos(corpos, { semCortes: true, reduzirPequenos });
    for (const mensagem of malha.erros) erros.push({ onde: 'corpos', mensagem });
    caixaCorpos = caixaDaMalha(malha.solidas.positions);
  }

  const ligacoes = resolverLigacoes(f, env);
  for (const d of ligacoes.diagnosticos) erros.push({ onde: d.onde, mensagem: d.mensagem });
  return { corpos, ligacoes: ligacoes.ligacoes, caixaCorpos, erros };
}
