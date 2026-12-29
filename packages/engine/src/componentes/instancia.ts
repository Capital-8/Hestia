import { caixaLocalDaPlaca, ehFamiliaPlacaParametrica, isComponent, levelAbove, levelElevation, matrizDoComponente, PARAM_ORIENTACAO_CAIXA, portasDosCircuitosDoQuadro, valoresComModoDaPlaca, valoresComTipicosDoQuadro, type Component, type Familia, type Project, type Valor, numeracaoDosCircuitos } from '@hestia/model';
import { convexHull, ringArea, union, v2, type MultiPolygon, type Vec2 } from '@hestia/geom';
import type { Malha, MalhasDasPecas } from './malha.ts';
import { malhaDasPecas } from './malha.ts';
import { recortarMalhaPorVazios } from './corposMalha.ts';
import { resolverFamilia } from './resolver.ts';
import { fluxoDoComponente3d } from './quadroFluxo3d.ts';
import type { PecaResolvida, ResolucaoFamilia } from './pecas.ts';

/*
 * Componente colocado no projeto (ADR 0049 §3.1): da INSTÂNCIA (`Component`) à geometria no mundo. FICHA E8-motor: implementar as quatro
 * funções abaixo. Testes em `instancia.test.ts`. Puras e numéricas (metros). Mundo = `R(rotation) · E · local + (x, y)` no plano, com `E`
 * espelhando o eixo X local quando `mirrored`, e altura Z = `levelElevation(p, c.levelId) + c.z + z local` (`levelElevation` de `@hestia/model`).
 */

/** Biblioteca vazia fixa: `WeakMap` precisa de um objeto estável quando o projeto não tem `componentFamilies`. */
const SEM_FAMILIAS: Record<string, Familia> = {};
/** Memória por `p.componentFamilies`: uma edição imutável do projeto troca o objeto e invalida sozinha. */
const MEMORIA = new WeakMap<object, Map<string, ResolucaoFamilia>>();
/**
 * Memória por CONTEÚDO da família (sem aninhados, cuja resolução depende da biblioteca do projeto). Projetos e testes que
 * clonam a mesma família em objetos diferentes (abrir, duplicar, desenhar cena de outro nível) reaproveitam a mesma
 * resolução — e, com ela, a malha dos corpos guardada pelo render. A chave é a família inteira serializada + tipo + valores:
 * qualquer edição troca o conteúdo e invalida; nada é indexado só por id. Teto pequeno, com descarte do mais antigo.
 */
const RESOLUCOES_POR_CONTEUDO = new Map<string, ResolucaoFamilia>();
const TETO_RESOLUCOES_POR_CONTEUDO = 128;
/** Assinatura estável de uma família (objeto imutável; calculada uma vez por referência). */
const ASSINATURAS_DE_FAMILIA = new WeakMap<Familia, string>();
function assinaturaDaFamilia(f: Familia): string {
  let s = ASSINATURAS_DE_FAMILIA.get(f);
  if (s === undefined) { s = JSON.stringify(f); ASSINATURAS_DE_FAMILIA.set(f, s); }
  return s;
}
/** Abaixo disso (m2) o anel é degenerado e sai da pegada. */
const AREA_MINIMA = 1e-9;

function chaveDosValores(values: Component['values']): string {
  if (!values) return '[]';
  const nomes = Object.keys(values).sort();
  return JSON.stringify(nomes.map((nome) => [nome, values[nome]]));
}

/** Assinatura estável dos módulos DIN da instância (para a memória de resolução e o cache por conteúdo). */
function chaveDosModulos(modulos: Component['modulos']): string {
  return modulos && modulos.length > 0 ? JSON.stringify(modulos) : '';
}

/** Assinatura por objeto do componente para o interior configurável (trilhos/barramentos/ligações/pentes/cores). */
const ASSINATURA_INTERIOR = new WeakMap<Component, string>();
function chaveDoInterior(c: Component): string {
  if (c.trilhosQuadro === undefined && c.barramentosQuadro === undefined && c.ligacoesQuadro === undefined && c.fiosQuadro === undefined && c.fios === undefined && c.configFiacaoQuadro === undefined && c.pentesQuadro === undefined && c.coresLigacoesQuadro === undefined) return '';
  const guardada = ASSINATURA_INTERIOR.get(c);
  if (guardada !== undefined) return guardada;
  const s = JSON.stringify([c.trilhosQuadro, c.barramentosQuadro, c.ligacoesQuadro, c.fiosQuadro, c.fios, c.configFiacaoQuadro, c.pentesQuadro, c.coresLigacoesQuadro]);
  ASSINATURA_INTERIOR.set(c, s);
  return s;
}

/** Entrada de eletroduto e número de cada circuito, para a fiação do quadro (só com o interior à vista). */
function marcasDaFiacao(p: Project, c: Component, valores: Component['values']): { portasCircuitos?: Record<string, string>; rotulosCircuitos?: Record<string, string> } {
  const aberto = valores?.mostrarInterior === true || Number(valores?.anguloPorta ?? 0) > 0;
  if (!aberto || !(c.modulos ?? []).some((m) => m.circuitoId !== undefined)) return {};
  // O mesmo número das etiquetas, do desenho e do diagrama: a posição do disjuntor no trilho.
  const numeros = Object.fromEntries([...numeracaoDosCircuitos(p, c)].map(([id, n]) => [id, String(n)]));
  return { portasCircuitos: portasDosCircuitosDoQuadro(p, c), rotulosCircuitos: numeros };
}

function interiorDaInstancia(c: Component) {
  if (c.trilhosQuadro === undefined && c.barramentosQuadro === undefined && c.ligacoesQuadro === undefined && c.fiosQuadro === undefined && c.fios === undefined && c.configFiacaoQuadro === undefined && c.pentesQuadro === undefined && c.coresLigacoesQuadro === undefined) return undefined;
  return {
    ...(c.trilhosQuadro !== undefined ? { trilhosQuadro: c.trilhosQuadro } : {}),
    ...(c.barramentosQuadro !== undefined ? { barramentosQuadro: c.barramentosQuadro } : {}),
    ...(c.ligacoesQuadro !== undefined ? { ligacoesQuadro: c.ligacoesQuadro } : {}),
    ...(c.fiosQuadro !== undefined ? { fiosQuadro: c.fiosQuadro } : {}),
    ...(c.fios !== undefined ? { fios: c.fios } : {}),
    ...(c.configFiacaoQuadro !== undefined ? { configFiacaoQuadro: c.configFiacaoQuadro } : {}),
    ...(c.pentesQuadro !== undefined ? { pentesQuadro: c.pentesQuadro } : {}),
    ...(c.coresLigacoesQuadro !== undefined ? { coresLigacoesQuadro: c.coresLigacoesQuadro } : {}),
  };
}

function valorBrutoDoParametro(familia: Familia, c: Component, id: string): Valor | undefined {
  const param = familia.parametros.find((q) => q.id === id);
  if (!param) return undefined;
  const tipo = c.typeId === null ? undefined : familia.tipos.find((t) => t.id === c.typeId);
  return c.values?.[id] ?? tipo?.valores[id] ?? param.padrao;
}

/**
 * Valores da instância com a restrição de topo por nível aplicada (0.2.9): quando a família declara `restricaoTopo` e
 * o modo escolhido é o de nível, a altura total vira a distância entre a base da instância e o nível de topo explícito
 * (`Component.topLevelId`) ou o imediatamente acima, mais a folga (`Component.topOffset` ou o parâmetro da família).
 * Sem nível de topo (ou sem altura positiva), valem os valores gravados, como antes.
 */
export function valoresDoComponente(p: Project, c: Component, familia: Familia | undefined = p.componentFamilies?.[c.familyId]): Component['values'] {
  if (!familia?.restricaoTopo) return c.values;
  const topo = familia.restricaoTopo;
  if (String(valorBrutoDoParametro(familia, c, topo.parametro)) !== topo.valorNivel) return c.values;
  const topoId = c.topLevelId ?? levelAbove(p, c.levelId)?.id ?? null;
  const lvTopo = topoId === null ? undefined : p.levels.find((l) => l.id === topoId);
  const lvBase = p.levels.find((l) => l.id === c.levelId);
  if (!lvTopo || !lvBase) return c.values;
  let offsetM: number;
  if (c.topOffset !== undefined) {
    offsetM = c.topOffset;
  } else {
    const bruto = topo.offsetParametro === undefined ? undefined : valorBrutoDoParametro(familia, c, topo.offsetParametro);
    const mm = typeof bruto === 'number' ? bruto : typeof bruto === 'string' && bruto.trim() !== '' ? Number(bruto) : Number.NaN;
    offsetM = Number.isFinite(mm) ? mm / 1000 : (topo.offsetPadraoMm ?? 0) / 1000;
  }
  const alturaM = lvTopo.elevation + offsetM - (lvBase.elevation + c.z);
  if (!(alturaM > 0)) return c.values;
  const alturaMm = Math.round(alturaM * 1e6) / 1000;
  return { ...(c.values ?? {}), [topo.alturaParametro]: alturaMm };
}

/**
 * Orientação efetiva de uma peça vinculada a uma caixa (ficha elet-caixa-encaixe): se a peça tem `caixaId` (ou
 * hospedeiro-tipo-componente) apontando para uma caixa com o parâmetro `orientacao`, a peça segue a orientação da caixa
 * (campo aditivo, sem bump de esquema). Sem vínculo ou sem o parâmetro, vale o valor da própria peça.
 */
function orientacaoVinculadaA(p: Project, c: Component): Valor | undefined {
  const alvoId = c.caixaId ?? (c.hospedeiro?.tipo === 'componente' ? c.hospedeiro.id : undefined);
  if (alvoId === undefined || alvoId === c.id) return undefined;
  const alvo = p.elements[alvoId];
  if (!isComponent(alvo)) return undefined;
  const f = p.componentFamilies?.[alvo.familyId];
  if (!f || !f.parametros.some((q) => q.id === PARAM_ORIENTACAO_CAIXA)) return undefined;
  const tipo = alvo.typeId === null ? undefined : f.tipos.find((t) => t.id === alvo.typeId);
  return alvo.values?.[PARAM_ORIENTACAO_CAIXA] ?? tipo?.valores[PARAM_ORIENTACAO_CAIXA] ?? f.parametros.find((q) => q.id === PARAM_ORIENTACAO_CAIXA)?.padrao;
}

/**
 * Resolve a família da instância com o tipo (`c.typeId`, `null` = padrão da família), os valores da instância (`c.values`, em mm) e as
 * famílias do projeto como biblioteca (para aninhados). Família ausente em `p.componentFamilies`: devolve `{ pecas: [], ferragens: [], env: {},
 * erros: [{ onde: 'familia', mensagem: 'Família do componente não existe no projeto.' }] }` (nunca lança). Memoize: a MESMA referência de
 * resultado enquanto `p.componentFamilies`, a família, o tipo e os valores forem os mesmos (use um `WeakMap` por `p.componentFamilies`;
 * uma edição imutável da família ou do projeto invalida sozinha).
 */
export function resolverComponente(p: Project, c: Component): ResolucaoFamilia {
  const biblioteca = p.componentFamilies ?? SEM_FAMILIAS;
  let porChave = MEMORIA.get(biblioteca);
  if (!porChave) { porChave = new Map<string, ResolucaoFamilia>(); MEMORIA.set(biblioteca, porChave); }
  const familia = biblioteca[c.familyId];
  // Placa sem `modo` gravado (projeto antigo) resolve `figura`, como antes; o padrão novo vale só para placa criada agora.
  const valoresBrutos = valoresComModoDaPlaca(familia, c.typeId, valoresDoComponente(p, c, familia));
  const orientacaoDaCaixa = familia?.parametros.some((q) => q.id === PARAM_ORIENTACAO_CAIXA) ? orientacaoVinculadaA(p, c) : undefined;
  const valoresComOrientacao = orientacaoDaCaixa === undefined ? valoresBrutos : { ...(valoresBrutos ?? {}), [PARAM_ORIENTACAO_CAIXA]: orientacaoDaCaixa };
  const valores = valoresComOrientacao?.modulosDIN !== undefined
    ? valoresComTipicosDoQuadro(familia, { typeId: c.typeId, values: valoresComOrientacao })
    : valoresComOrientacao;
  const lang = p.lang ?? 'pt';
  const tetoMm = Math.round(p.defaults.wallHeight * 1000 * 1000) / 1000;
  const modulosChave = chaveDosModulos(c.modulos);
  let interior = interiorDaInstancia(c);
  const marcas = interior ? marcasDaFiacao(p, c, valores) : {};
  if (interior) interior = { ...interior, ...marcas };
  const interiorChave = `${chaveDoInterior(c)}${marcas.portasCircuitos ? JSON.stringify(marcas) : ''}`;
  // Fluxo dos circuitos do quadro (ficha elet-quadro-fluxo): só é construído com o interior aberto e a opção ligada.
  const fluxo = fluxoDoComponente3d(p, c);
  const fluxoChave = fluxo.chave;
  const chave = `${c.familyId}|${c.typeId ?? ''}|${lang}|${tetoMm}|${chaveDosValores(valores)}|${modulosChave}|${interiorChave}|${fluxoChave}`;
  const guardada = porChave.get(chave);
  if (guardada) return guardada;
  // Família sem aninhados resolve só pelo próprio conteúdo: reaproveita entre projetos com cópias iguais (abrir, duplicar,
  // cenas de níveis diferentes). A chave inclui o conteúdo inteiro, o tipo e os valores — edição muda a chave. Com fluxo de
  // circuito (depende das ligações e dos pontos do projeto) a resolução fica só na memória do projeto.
  const porConteudo = familia && familia.aninhados.length === 0 && fluxoChave === ''
    ? `${assinaturaDaFamilia(familia)}|${c.typeId ?? ''}|${lang}|${tetoMm}|${chaveDosValores(valores)}|${modulosChave}|${interiorChave}`
    : null;
  const doConteudo = porConteudo === null ? undefined : RESOLUCOES_POR_CONTEUDO.get(porConteudo);
  if (doConteudo) {
    porChave.set(chave, doConteudo);
    return doConteudo;
  }
  const resultado: ResolucaoFamilia = familia
    ? resolverFamilia(familia, {
      tipoId: c.typeId ?? undefined,
      valores,
      biblioteca: (id) => biblioteca[id],
      lang,
      tetoMm,
      ...(c.modulos ? { modulosQuadro: c.modulos } : {}),
      ...(interior !== undefined ? { interiorQuadro: interior } : {}),
      ...(fluxo.corpos.length > 0 ? { fluxoCorpos: fluxo.corpos } : {}),
    })
    : { pecas: [], ferragens: [], env: {}, erros: [{ onde: 'familia', mensagem: 'Família do componente não existe no projeto.' }] };
  porChave.set(chave, resultado);
  if (porConteudo !== null) {
    RESOLUCOES_POR_CONTEUDO.set(porConteudo, resultado);
    if (RESOLUCOES_POR_CONTEUDO.size > TETO_RESOLUCOES_POR_CONTEUDO) {
      const maisAntigo = RESOLUCOES_POR_CONTEUDO.keys().next().value;
      if (maisAntigo !== undefined) RESOLUCOES_POR_CONTEUDO.delete(maisAntigo);
    }
  }
  return resultado;
}

/** Parte linear da transformação da instância (rotação e espelho), reutilizada por vértices e normais. */
interface Transformacao {
  cos: number;
  sen: number;
  x: number;
  y: number;
  espelha: boolean;
}

function transformacaoDe(c: Component): Transformacao {
  return { cos: Math.cos(c.rotation), sen: Math.sin(c.rotation), x: c.x, y: c.y, espelha: c.mirrored };
}

/** Ponto local (x, y) → mundo (x, y); o eixo X local muda de sinal quando espelhado. */
function pontoNoPlano(t: Transformacao, x: number, y: number): [number, number] {
  const lx = t.espelha ? -x : x;
  return [t.x + lx * t.cos - y * t.sen, t.y + lx * t.sen + y * t.cos];
}

/**
 * Malha local → mundo pela matriz 4×4 da instância (CONTRATO §7; ficha B3b): a posição leva a translação, a normal só a parte linear
 * (a matriz é ortogonal, então a normal segue a mesma rotação). Espelhada, troca dois índices de cada triângulo.
 */
function transformarMalha(m: Malha, mat: number[], espelha: boolean): Malha {
  const g = (i: number): number => mat[i] ?? 0;
  const positions = new Array<number>(m.positions.length);
  for (let i = 0; i < m.positions.length; i += 3) {
    const x = m.positions[i]!;
    const y = m.positions[i + 1]!;
    const z = m.positions[i + 2]!;
    positions[i] = g(0) * x + g(4) * y + g(8) * z + g(12);
    positions[i + 1] = g(1) * x + g(5) * y + g(9) * z + g(13);
    positions[i + 2] = g(2) * x + g(6) * y + g(10) * z + g(14);
  }
  const normals = new Array<number>(m.normals.length);
  for (let i = 0; i < m.normals.length; i += 3) {
    const x = m.normals[i]!;
    const y = m.normals[i + 1]!;
    const z = m.normals[i + 2]!;
    normals[i] = g(0) * x + g(4) * y + g(8) * z;
    normals[i + 1] = g(1) * x + g(5) * y + g(9) * z;
    normals[i + 2] = g(2) * x + g(6) * y + g(10) * z;
  }
  const indices = m.indices.slice();
  if (espelha) {
    for (let i = 0; i < indices.length; i += 3) {
      const troca = indices[i]!;
      indices[i] = indices[i + 1]!;
      indices[i + 1] = troca;
    }
  }
  return {
    positions,
    normals,
    indices,
    pecaDoTriangulo: m.pecaDoTriangulo.slice(),
    ...(m.uvs !== undefined ? { uvs: m.uvs.slice() } : {}),
    ...(m.faceDoTriangulo !== undefined ? { faceDoTriangulo: m.faceDoTriangulo.slice() } : {}),
  };
}

/**
 * Malha local por resolução (família + tipo + valores). A resolução é memoizada por conteúdo (`resolverComponente`), então
 * instâncias repetidas da mesma família/tipo — a casa colada inteira, o pavimento duplicado — compartilham a mesma malha
 * local em vez de retesselar cada peça. A malha nunca é alterada: `transformarMalha` cria arrays novos por instância.
 */
const MALHAS_LOCAIS = new WeakMap<ResolucaoFamilia, MalhasDasPecas>();

/**
 * Teto LRU de malhas em coordenadas de mundo: evita reter arrays JS encaixotados (`number[]`) para milhares de
 * componentes ao mesmo tempo (o render 3D compacto usa `componentSolidsBase.ts`).
 */
const TETO_CACHE_MALHAS_MUNDO = 512;

/**
 * Malha no mundo por instância (LRU limitado). O projeto é imutável: uma edição troca o objeto do elemento; enquanto ele
 * e a cota do nível forem os mesmos, o resultado é o mesmo. Editar um elemento não retessela nem retransforma os demais.
 */
const MALHAS_NO_MUNDO = new Map<Component, { res: ResolucaoFamilia; base: number; malhas: MalhasDasPecas }>();

/** Limpa o cache LRU de malhas em coordenadas de mundo (ao trocar de projeto ou em testes). */
export function limparCacheMalhasMundo(): void {
  MALHAS_NO_MUNDO.clear();
}

/**
 * Malha triangular da instância no MUNDO (mesmas malhas de `malhaDasPecas`, `solidas` e `vazios`, com `pecaDoTriangulo` apontando para o índice
 * da peça em `res.pecas`). A transformação é a `matrizDoComponente` da instância (ficha B3b): rotação, espelho e inclinação 3D, com a altura do
 * nível (`levelElevation + c.z`) como translação em Z; sem `inclinacao` é a mesma transformação de sempre. As normais giram junto. Quando
 * `mirrored`, a transformação inverte a orientação: troque dois índices de cada triângulo para as normais continuarem saindo para FORA e o
 * volume continuar positivo. `res` opcional (padrão: `resolverComponente(p, c)`).
 */
export function malhaLocalDoComponente(res: ResolucaoFamilia): MalhasDasPecas {
  let local = MALHAS_LOCAIS.get(res);
  if (!local) {
    const bruta = malhaDasPecas(res.pecas);
    const temVazio = res.corpos !== undefined && res.corpos.some((x) => x.vazio);
    const solidasLocais = temVazio ? recortarMalhaPorVazios(bruta.solidas, res.corpos!) : bruta.solidas;
    local = { solidas: solidasLocais, vazios: bruta.vazios };
    MALHAS_LOCAIS.set(res, local);
  }
  return local;
}

export function malhaDoComponente(p: Project, c: Component, res: ResolucaoFamilia = resolverComponente(p, c), apenasLocal = false): MalhasDasPecas {
  if (apenasLocal) return malhaLocalDoComponente(res);
  const base = levelElevation(p, c.levelId) + c.z;
  const guardada = MALHAS_NO_MUNDO.get(c);
  if (guardada && guardada.res === res && guardada.base === base) {
    MALHAS_NO_MUNDO.delete(c);
    MALHAS_NO_MUNDO.set(c, guardada);
    return guardada.malhas;
  }
  const local = malhaLocalDoComponente(res);
  const mat = matrizDoComponente({ ...c, z: base });
  const malhas: MalhasDasPecas = {
    solidas: transformarMalha(local.solidas, mat, c.mirrored),
    vazios: transformarMalha(local.vazios, mat, c.mirrored),
  };
  if (guardada) MALHAS_NO_MUNDO.delete(c);
  else if (MALHAS_NO_MUNDO.size >= TETO_CACHE_MALHAS_MUNDO) {
    const maisAntiga = MALHAS_NO_MUNDO.keys().next().value;
    if (maisAntiga !== undefined) MALHAS_NO_MUNDO.delete(maisAntiga);
  }
  MALHAS_NO_MUNDO.set(c, { res, base, malhas });
  return malhas;
}

function retanguloDaPeca(peca: PecaResolvida, t: Transformacao): MultiPolygon {
  const [ox, oy] = peca.origem;
  const [ex, ey] = peca.extensao;
  const cantos: Array<[number, number]> = [[ox, oy], [ox + ex, oy], [ox + ex, oy + ey], [ox, oy + ey]];
  const anel = cantos.map(([x, y]) => {
    const [wx, wy] = pontoNoPlano(t, x, y);
    return v2(wx, wy);
  });
  return [[anel]];
}

/** Remove anéis degenerados; um polígono sem anel externo válido sai inteiro. */
function limparAneis(m: MultiPolygon): MultiPolygon {
  const saida: MultiPolygon = [];
  for (const poly of m) {
    const externo = poly[0];
    if (!externo || Math.abs(ringArea(externo)) <= AREA_MINIMA) continue;
    const aneis = poly.filter((r) => Math.abs(ringArea(r)) > AREA_MINIMA);
    if (aneis.length > 0) saida.push(aneis);
  }
  return saida;
}

/** Caixa (m) no mundo: `min`/`max` de três eixos. */
type Caixa = { min: [number, number, number]; max: [number, number, number] };

/**
 * Matriz do componente para os corpos (CONTRATO §7: `Rz(rotation) · E · Ry · Rz · local + (x, y, z)`), SEM a altura do nível: `z` vai
 * a zero e a altura (`levelElevation + c.z`) é somada à parte. Sem `inclinacao` coincide com `transformacaoDe`.
 */
function matrizDosCorpos(c: Component): number[] {
  return matrizDoComponente({ ...c, z: 0 });
}

/**
 * Caixa dos corpos (`caixaCorpos`, no sistema da família) levada ao mundo pelos 8 cantos. Para giros múltiplos de 90° é exata; para
 * outros ângulos é a caixa envolvente do cubo girado (um pouco maior que o sólido, nunca menor). `null` sem corpos sólidos.
 */
function caixaDosCorposNoMundo(p: Project, c: Component, res: ResolucaoFamilia): Caixa | null {
  const cc = res.caixaCorpos;
  if (!cc) return null;
  const m = matrizDosCorpos(c);
  const baseZ = levelElevation(p, c.levelId) + c.z;
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const x of [cc.min[0], cc.max[0]]) {
    for (const y of [cc.min[1], cc.max[1]]) {
      for (const z of [cc.min[2], cc.max[2]]) {
        const w: [number, number, number] = [
          m[0]! * x + m[4]! * y + m[8]! * z + m[12]!,
          m[1]! * x + m[5]! * y + m[9]! * z + m[13]!,
          baseZ + m[2]! * x + m[6]! * y + m[10]! * z,
        ];
        for (let k = 0; k < 3; k++) {
          min[k] = Math.min(min[k]!, w[k]!);
          max[k] = Math.max(max[k]!, w[k]!);
        }
      }
    }
  }
  return { min, max };
}

/**
 * Projeção em planta da caixa dos corpos: fecho convexo das projeções XY dos 8 cantos, pela matriz do componente (com `z`, para que um
 * tubo inclinado não vire uma linha). Sem inclinação dá o retângulo girado; com giro de 90° de inclinação, o retângulo certo.
 */
function retanguloDosCorpos(c: Component, cc: Caixa): MultiPolygon {
  const m = matrizDosCorpos(c);
  const pts: Vec2[] = [];
  for (const x of [cc.min[0], cc.max[0]]) {
    for (const y of [cc.min[1], cc.max[1]]) {
      for (const z of [cc.min[2], cc.max[2]]) {
        pts.push(v2(m[0]! * x + m[4]! * y + m[8]! * z + c.x, m[1]! * x + m[5]! * y + m[9]! * z + c.y));
      }
    }
  }
  const casco = convexHull(pts);
  return casco.length >= 3 ? [[casco]] : [];
}

/**
 * Pegada em planta (vista de cima): união, via `union` de `@hestia/geom`, dos retângulos (no mundo) de todas as peças NÃO vazias (caixa local
 * `origem` a `origem + extensao` em X e Y, ignorando o contorno) e do retângulo XY da caixa dos corpos (ficha A7b). Devolve o `MultiPolygon`
 * da união, sem anel degenerado. Sem peças nem corpos: `[]`.
 */
const PEGADAS_PLACA = new WeakMap<Component, { familias: unknown; pegada: MultiPolygon }>();

/** Pegada da placa direto das dimensões (caixa fina/bandeira), sem resolver a face 3D nem os corpos de relevo. */
function pegadaDaPlaca(p: Project, c: Component): MultiPolygon | null {
  const familias = p.componentFamilies;
  const familia = familias?.[c.familyId];
  if (!ehFamiliaPlacaParametrica(familia)) return null;
  const guardada = PEGADAS_PLACA.get(c);
  if (guardada && guardada.familias === familias) return guardada.pegada;
  const caixa = caixaLocalDaPlaca(familia!, c);
  if (!caixa) return null;
  const t = transformacaoDe(c);
  const [x0, y0] = [caixa.min[0], caixa.min[1]];
  const [x1, y1] = [caixa.max[0], caixa.max[1]];
  const cantos: Array<[number, number]> = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const anel = cantos.map(([x, y]) => v2(...pontoNoPlano(t, x, y)));
  const pegada: MultiPolygon = [[anel]];
  PEGADAS_PLACA.set(c, { familias, pegada });
  return pegada;
}

export function pegadaDoComponente(p: Project, c: Component, res?: ResolucaoFamilia): MultiPolygon {
  const placa = pegadaDaPlaca(p, c);
  if (placa !== null) return placa;
  const resolucao = res ?? resolverComponente(p, c);
  // A pegada só depende da instância e da resolução dela (`res` é a mesma enquanto a família e os valores não mudam): guardada por par, a
  // derivação das elevações automáticas (que mede a obra inteira a cada edição) não refaz a união de cada um dos 900 componentes.
  let porInstancia = PEGADAS.get(resolucao);
  if (!porInstancia) PEGADAS.set(resolucao, (porInstancia = new WeakMap()));
  const guardada = porInstancia.get(c);
  if (guardada) return guardada;
  const pegada = pegadaSemCache(c, resolucao);
  porInstancia.set(c, pegada);
  return pegada;
}

const PEGADAS = new WeakMap<ResolucaoFamilia, WeakMap<Component, MultiPolygon>>();

function pegadaSemCache(c: Component, res: ResolucaoFamilia): MultiPolygon {
  const t = transformacaoDe(c);
  const retangulos = res.pecas.filter((q) => !q.vazio).map((q) => retanguloDaPeca(q, t));
  // Só entram os corpos sólidos que aparecem na planta (`vistas` ausente = todas).
  const corposNaPlanta = (res.corpos ?? []).some((k) => !k.vazio && (k.vistas === null || k.vistas.includes('planta')));
  if (res.caixaCorpos && corposNaPlanta) { const casco = retanguloDosCorpos(c, res.caixaCorpos); if (casco.length > 0) retangulos.push(casco); }
  if (retangulos.length === 0) return [];
  return limparAneis(union(...retangulos));
}

/**
 * Caixa envolvente (m) no mundo das peças não vazias e dos corpos sólidos (ficha A7b), ou `null` sem nenhum dos dois. As peças vêm dos
 * vértices da malha, não de uma estimativa; os corpos vêm de `res.caixaCorpos`. Família sem corpos: igual à caixa só das peças.
 */
const CAIXAS_NO_MUNDO = new WeakMap<Component, { res: ResolucaoFamilia; base: number; caixa: Caixa | null }>();

export function caixaDoComponente(p: Project, c: Component, res: ResolucaoFamilia = resolverComponente(p, c)): Caixa | null {
  const base = levelElevation(p, c.levelId) + c.z;
  const guardada = CAIXAS_NO_MUNDO.get(c);
  if (guardada && guardada.res === res && guardada.base === base) return guardada.caixa;
  const daPeca = caixaDasPecas(p, c, res);
  const dosCorpos = caixaDosCorposNoMundo(p, c, res);
  let caixa: Caixa | null;
  if (!dosCorpos) caixa = daPeca;
  else if (!daPeca) caixa = dosCorpos;
  else caixa = {
    min: [Math.min(daPeca.min[0], dosCorpos.min[0]), Math.min(daPeca.min[1], dosCorpos.min[1]), Math.min(daPeca.min[2], dosCorpos.min[2])],
    max: [Math.max(daPeca.max[0], dosCorpos.max[0]), Math.max(daPeca.max[1], dosCorpos.max[1]), Math.max(daPeca.max[2], dosCorpos.max[2])],
  };
  CAIXAS_NO_MUNDO.set(c, { res, base, caixa });
  return caixa;
}

/** Caixa envolvente (m) das peças não vazias no mundo, ou `null` sem peças. Vem dos vértices da malha, não de uma estimativa. */
function caixaDasPecas(p: Project, c: Component, res: ResolucaoFamilia): Caixa | null {
  const m = malhaDoComponente(p, c, res).solidas;
  const positions = m.positions;
  if (positions.length === 0) return null;
  let minX = Infinity; let minY = Infinity; let minZ = Infinity;
  let maxX = -Infinity; let maxY = -Infinity; let maxZ = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]!;
    const y = positions[i + 1]!;
    const z = positions[i + 2]!;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  return { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] };
}
