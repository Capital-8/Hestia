import { LIMITES, normalizarMapeamentoPeca, ordemDeAvaliacao, tentar, valoresComTipicosDoQuadro, type Env, type FacePeca, type Familia, type Parametro, type Peca, type Valor } from '@hestia/model';
import { resolverAninhados } from './aninhados.ts';
import { resolverCorposDaFamilia, type ResultadoCorposDaFamilia } from './resolverCorpos.ts';
import { comporEspelho, resolverDeformadores, resolverEspelhoParaCopia, resolverMatriz } from './resolverTransformacoes.ts';
import { resolverSimbolos } from './simbolosResolvidos.ts';
import type { SimboloResolvido } from './corposTipos.ts';
import type { TransformacaoResolvida } from './transformacoesTipos.ts';
import { arredondarContorno, orientarAntiHorario, retanguloArredondado, validarContorno } from './contorno.ts';
import type { EntradaResolucao, ErroResolucao, FerragemResolvida, PecaResolvida, ResolucaoFamilia, UsinagemResolvida } from './pecas.ts';

/*
 * Resolução da família (ADR 0049 §5): família + tipo + valores → peças resolvidas, só números, em metros.
 * Determinística, sem estado, nunca lança. O que depende de fórmulas é decidido aqui (TypeScript, para sempre); o núcleo
 * geométrico (TS hoje, Rust depois) só vê o resultado. Ordem: parâmetros e planos por ordem topológica; depois as peças.
 */

/** mm arredondado a 1 µm (3 casas), uma só vez por valor calculado. */
const mm3 = (v: number): number => Math.round(v * 1000) / 1000;
/** mm → m arredondado a 1 µm (6 casas). */
const metros = (v: number): number => Math.round(v * 1000) / 1e6;

type Erros = ErroResolucao[];

function valorInicial(p: Parametro, tipo: Familia['tipos'][number] | undefined, entrada: EntradaResolucao, erros: Erros): Valor {
  const bruto = entrada.valores?.[p.id] ?? tipo?.valores[p.id] ?? p.padrao;
  switch (p.tipo) {
    case 'comprimento': case 'numero': case 'angulo': case 'inteiro': {
      const n = typeof bruto === 'number' ? bruto : Number(bruto);
      if (!Number.isFinite(n)) { erros.push({ onde: `parametro:${p.id}`, mensagem: 'valor não numérico; usado o padrão' }); return Number(p.padrao) || 0; }
      const v = p.tipo === 'inteiro' ? Math.round(n) : mm3(n);
      // Faixa do parâmetro (min/max, em mm): fora dela o valor é recusado com aviso e fica o limite mais próximo.
      const limitado = Math.min(p.max ?? Infinity, Math.max(p.min ?? -Infinity, v));
      if (limitado !== v) erros.push({ onde: `parametro:${p.id}`, mensagem: `valor ${v} fora da faixa ${p.min ?? '−∞'} a ${p.max ?? '∞'}; usado ${limitado}` });
      return limitado;
    }
    case 'booleano': return typeof bruto === 'boolean' ? bruto : bruto === 'true' || bruto === 1;
    default: return bruto;
  }
}

function prepararEnv(f: Familia, entrada: EntradaResolucao, erros: Erros): Record<string, Valor> {
  const tipo = f.tipos.find((t) => t.id === (entrada.tipoId ?? f.tipoPadrao));
  const env: Record<string, Valor> = {};
  for (const p of f.parametros) {
    if (p.formula !== undefined) continue;
    const v = valorInicial(p, tipo, entrada, erros);
    env[p.id] = v;
    if ((p.tipo === 'enum' || p.tipo === 'chapa') && p.opcoes && !p.opcoes.some((o) => o.valor === v)) {
      erros.push({ onde: `parametro:${p.id}`, mensagem: `“${String(v)}” não está entre as opções` });
    }
    if (p.tipo === 'chapa') {
      const op = p.opcoes?.find((o) => o.valor === v);
      env[`${p.id}.esp`] = op?.esp ?? Number.NaN;
    }
  }
  return env;
}

function avaliarOrdem(f: Familia, env: Record<string, Valor>, erros: Erros): boolean {
  const ordem = ordemDeAvaliacao(f);
  if (!ordem.ok) { erros.push({ onde: 'familia', mensagem: `ciclo entre fórmulas: ${ordem.ciclo.join(' → ')}` }); return false; }
  const params = new Map(f.parametros.map((p) => [p.id, p]));
  const planos = new Map(f.planos.map((p) => [p.id, p]));
  for (const id of ordem.ordem) {
    const p = params.get(id);
    const formula = p ? p.formula : planos.get(id)?.posicao;
    const onde = p ? `parametro:${id}.formula` : `plano:${id}.posicao`;
    if (formula === undefined) continue;
    const r = tentar(formula, env);
    if (!r.ok) { erros.push({ onde, mensagem: r.erro.message }); env[id] = Number.NaN; continue; }
    env[id] = typeof r.valor === 'number' ? mm3(r.valor) : r.valor;
  }
  return true;
}

function numero(src: string, env: Env, onde: string, erros: Erros): number | null {
  const r = tentar(src, env);
  if (!r.ok) { erros.push({ onde, mensagem: r.erro.message }); return null; }
  if (typeof r.valor !== 'number' || !Number.isFinite(r.valor)) { erros.push({ onde, mensagem: 'a fórmula não resulta em número' }); return null; }
  return mm3(r.valor);
}

function materialDe(p: Peca, env: Env): string | null {
  if (p.material === undefined) return null;
  const v = env[p.material];
  return typeof v === 'string' ? v : p.material;
}

/** Texto de um id de material/chapa/aparência: valor do env quando é string, senão o próprio id. */
function textoDe(valor: string | undefined, env: Env): string | null {
  if (valor === undefined) return null;
  const v = env[valor];
  return typeof v === 'string' ? v : valor;
}

/**
 * Veio da peça (0.2.9): o parâmetro enum quando ele resolve para `a`/`b`/`livre`; senão o veio literal.
 * Os geradores de móveis expõem a direção do veio como opção e caem no literal ao abrir arquivos antigos.
 */
function veioDe(p: Peca, env: Env): PecaResolvida['veio'] {
  if (p.veioParametro !== undefined) {
    const v = env[p.veioParametro];
    if (v === 'a' || v === 'b' || v === 'livre') return v;
  }
  return p.veio ?? null;
}

const FACES_PECA: ReadonlySet<string> = new Set(['frente', 'fundo', 'topo', 'base', 'esq', 'dir']);

/** Normaliza o giro da textura de caixa para 0/90/180/270; qualquer outro valor vira 0. */
function giroDeFace(giro: number | undefined): 0 | 90 | 180 | 270 {
  return giro === 90 || giro === 180 || giro === 270 ? giro : 0;
}

/** Aparência por face resolvida (0.2.9); `material` nulo herda o da peça. */
function resolverFaces(p: Peca, env: Env): PecaResolvida['faces'] | undefined {
  if (p.faces === undefined) return undefined;
  const saida: NonNullable<PecaResolvida['faces']> = {};
  for (const [face, acabamento] of Object.entries(p.faces)) {
    if (!FACES_PECA.has(face) || acabamento === undefined) continue;
    saida[face as FacePeca] = {
      material: textoDe(acabamento.material, env),
      veio: acabamento.veio ?? null,
      giro: giroDeFace(acabamento.giro),
    };
  }
  return Object.keys(saida).length > 0 ? saida : undefined;
}

/** Usinagens da peça (instância `e`, com `i`/`n` da peça); erro numa usinagem descarta só ela. Dimensões em m, plano `a × b` (m). */
function resolverUsinagens(p: Peca, e: Env, espessura: number, a: number, b: number, erros: Erros): UsinagemResolvida[] {
  const saida: UsinagemResolvida[] = [];
  for (const u of p.usinagens ?? []) {
    const onde = (campo: string): string => `peca:${p.id}.usinagem:${u.id}.${campo}`;
    let n = 1;
    if (u.quantidade !== undefined) {
      const r = numero(u.quantidade, e, onde('quantidade'), erros);
      if (r === null) continue;
      n = Math.max(0, Math.min(LIMITES.repeticao, Math.floor(r)));
    }
    for (let k = 1; k <= n; k++) {
      const eu: Env = u.quantidade !== undefined ? { ...e, i: k, n } : e;
      if (u.quando !== undefined) {
        const q = tentar(u.quando, eu);
        if (!q.ok) { erros.push({ onde: onde('quando'), mensagem: q.erro.message }); continue; }
        if (!(typeof q.valor === 'string' ? q.valor !== '' : Boolean(q.valor))) continue;
      }
      const pu = numero(u.posicao[0], eu, onde('posicao[0]'), erros);
      const pv = numero(u.posicao[1], eu, onde('posicao[1]'), erros);
      const opc = (src: string | undefined, campo: string): number | null | undefined => (src === undefined ? undefined : numero(src, eu, onde(campo), erros));
      const d = opc(u.diametro, 'diametro');
      const w = opc(u.largura, 'largura');
      const c = opc(u.comprimento, 'comprimento');
      let prof = -1;
      const ehBorda = u.face === 'n' || u.face === 's' || u.face === 'l' || u.face === 'o';
      let falhou = pu === null || pv === null || d === null || w === null || c === null;
      if (u.profundidade !== 'passante') {
        const r = numero(u.profundidade, eu, onde('profundidade'), erros);
        if (r === null) falhou = true;
        else if (!(r > 0) || (!ehBorda && metros(r) > espessura + 1e-9)) { erros.push({ onde: onde('profundidade'), mensagem: 'profundidade precisa ser maior que 0 e não passar da espessura' }); falhou = true; }
        else prof = metros(r);
      }
      if (falhou) continue;
      const U = metros(pu as number);
      const V = metros(pv as number);
      const dm = metros(d ?? 0);
      const lg = metros(w ?? 0);
      const cp = metros(c ?? 0);
      const dentro = (x0: number, y0: number, x1: number, y1: number): boolean => x0 >= -1e-9 && y0 >= -1e-9 && x1 <= a + 1e-9 && y1 <= b + 1e-9;
      if (ehBorda) {
        const noV = u.face === 'n' || u.face === 's';
        const ao = noV ? a : b;
        const perpendicular = noV ? b : a;
        if (u.tipo !== 'furo') { erros.push({ onde: onde('face'), mensagem: 'só furo cabe na borda' }); continue; }
        if (!(dm > 0)) { erros.push({ onde: onde('diametro'), mensagem: 'furo precisa de diâmetro maior que 0' }); continue; }
        if (U - dm / 2 < -1e-9 || U + dm / 2 > ao + 1e-9 || V - dm / 2 < -1e-9 || V + dm / 2 > espessura + 1e-9) { erros.push({ onde: onde('posicao'), mensagem: 'furo fora da borda' }); continue; }
        if (prof > perpendicular + 1e-9) { erros.push({ onde: onde('profundidade'), mensagem: 'profundidade maior que a chapa' }); continue; }
      } else if (u.tipo === 'furo') {
        if (!(dm > 0)) { erros.push({ onde: onde('diametro'), mensagem: 'furo precisa de diâmetro maior que 0' }); continue; }
        if (!dentro(U - dm / 2, V - dm / 2, U + dm / 2, V + dm / 2)) { erros.push({ onde: onde('posicao'), mensagem: 'furo fora da chapa' }); continue; }
      } else {
        if (!(lg > 0 && cp > 0)) { erros.push({ onde: onde('largura'), mensagem: `${u.tipo} precisa de largura e comprimento maiores que 0` }); continue; }
        if (!dentro(U, V, U + cp, V + lg)) { erros.push({ onde: onde('posicao'), mensagem: `${u.tipo} fora da chapa` }); continue; }
      }
      saida.push({ id: u.id, tipo: u.tipo, face: u.face, u: U, v: V, diametro: dm, largura: lg, comprimento: cp, profundidade: prof });
    }
  }
  return saida;
}

function resolverPeca(p: Peca, env: Record<string, Valor>, chapas: ReadonlySet<string>, erros: Erros): PecaResolvida[] {
  const numeroLocal = (src: string, onde: string): number | null => numero(src, env, onde, erros);
  // MATRIZ (0.2.9): a contagem vem dela e cada cópia leva a sua transformação. `repetir` continua valendo quando não há matriz.
  const matriz = p.matriz === undefined ? null : resolverMatriz(p.matriz, { env, numero: numeroLocal }, `peca:${p.id}.matriz`);
  if (p.matriz !== undefined && matriz === null) return [];
  const espelho = p.espelho === undefined ? null : resolverEspelhoParaCopia(p.espelho, { env, numero: numeroLocal }, `peca:${p.id}.espelho`);
  if (p.espelho !== undefined && espelho === null) return [];

  let n = 1;
  if (matriz === null && p.repetir !== undefined) {
    const r = numero(p.repetir, env, `peca:${p.id}.repetir`, erros);
    if (r === null) return [];
    n = Math.max(0, Math.min(LIMITES.repeticao, Math.floor(r)));
  }
  const total = matriz === null ? n : matriz.quantidade;
  const saida: PecaResolvida[] = [];
  for (let i = 1; i <= total; i++) {
    const e: Env = p.repetir !== undefined || matriz !== null ? { ...env, i, n: total } : env;
    if (p.quando !== undefined) {
      const q = tentar(p.quando, e);
      if (!q.ok) { erros.push({ onde: `peca:${p.id}.quando`, mensagem: q.erro.message }); continue; }
      if (!(typeof q.valor === 'string' ? q.valor !== '' : Boolean(q.valor))) continue;
    }
    const transformacao = matriz === null ? undefined : matriz.transformacao(i);
    if (p.deformar !== undefined) {
      const defs = resolverDeformadores(p.deformar, { env: e, numero: (src, onde) => numero(src, e, onde, erros) }, `peca:${p.id}.deformar`);
      if (defs === null) continue;
      const resolvida = resolverPecaUnica(p, e, chapas, erros, i, total, transformacao, defs);
      if (resolvida !== null) {
        saida.push(resolvida);
        if (espelho !== null) saida.push({ ...resolvida, nome: `${resolvida.nome} (espelhada)`, transformacao: comporEspelho(transformacao, espelho) });
      }
      continue;
    }
    const resolvida = resolverPecaUnica(p, e, chapas, erros, i, total, transformacao, undefined);
    if (resolvida !== null) {
      saida.push(resolvida);
      if (espelho !== null) saida.push({ ...resolvida, nome: `${resolvida.nome} (espelhada)`, transformacao: comporEspelho(transformacao, espelho) });
    }
  }
  return saida;
}

/** Uma peça resolvida para a repetição `i` (o `n` já vai no ambiente). `null` quando alguma fórmula falha. */
function resolverPecaUnica(
  p: Peca,
  e: Env,
  chapas: ReadonlySet<string>,
  erros: Erros,
  i: number,
  total: number,
  transformacao: TransformacaoResolvida | undefined,
  deformar: PecaResolvida['deformar'],
): PecaResolvida | null {
  const o = p.origem.map((s, k) => numero(s, e, `peca:${p.id}.origem[${k}]`, erros));
  const t = p.tamanho.map((s, k) => numero(s, e, `peca:${p.id}.tamanho[${k}]`, erros));
  const esp = numero(p.espessura, e, `peca:${p.id}.espessura`, erros);
  if (o.includes(null) || t.includes(null) || esp === null) return null;
  const [a, b] = t as [number, number];
  if (!(a > 0 && b > 0 && esp > 0)) { erros.push({ onde: `peca:${p.id}.dimensao`, mensagem: `dimensão ≤ 0 (${a} × ${b} × ${esp} mm)` }); return null; }
  let contorno: number[] | null = null;
  if (p.contorno?.tipo === 'poligono') {
    const pts: number[] = [];
    let ok = true;
    p.contorno.pontos.forEach(([u, v], k) => {
      const cu = numero(u, e, `peca:${p.id}.contorno[${k}][0]`, erros);
      const cv = numero(v, e, `peca:${p.id}.contorno[${k}][1]`, erros);
      if (cu === null || cv === null) ok = false; else pts.push(metros(cu), metros(cv));
    });
    if (!ok) return null;
    const raios: number[] = [];
    let raiosOk = true;
    (p.contorno.raios ?? []).forEach((r, k) => {
      const cr = numero(r, e, `peca:${p.id}.contorno.raios[${k}]`, erros);
      if (cr === null) raiosOk = false; else raios.push(metros(cr));
    });
    if (!raiosOk) return null;
    const poligono = raios.some((r) => r !== 0) ? arredondarContorno(pts, raios) : orientarAntiHorario(pts);
    if (typeof poligono === 'string') { erros.push({ onde: `peca:${p.id}.contorno`, mensagem: poligono }); return null; }
    const motivo = validarContorno(poligono);
    if (motivo) { erros.push({ onde: `peca:${p.id}.contorno`, mensagem: motivo }); return null; }
    contorno = poligono;
  } else if (p.contorno?.tipo === 'retangulo') {
    const raioCanto = p.contorno.raioCanto;
    if (raioCanto === undefined) return null;
    const r = numero(raioCanto, e, `peca:${p.id}.contorno.raioCanto`, erros);
    if (r === null) return null;
    if (r === 0) return null;
    const arredondado = retanguloArredondado(metros(a), metros(b), metros(r));
    if (typeof arredondado === 'string') { erros.push({ onde: `peca:${p.id}.contorno`, mensagem: arredondado }); return null; }
    const motivo = validarContorno(arredondado);
    if (motivo) { erros.push({ onde: `peca:${p.id}.contorno`, mensagem: motivo }); return null; }
    contorno = arredondado;
  }
  let inclinacao: number | undefined;
  if (p.inclinacao !== undefined) {
    const inc = numero(p.inclinacao, e, `peca:${p.id}.inclinacao`, erros);
    if (inc === null) return null;
    if (inc < -90 || inc > 90) { erros.push({ onde: `peca:${p.id}.inclinacao`, mensagem: 'inclinação fora de -90 a 90 graus' }); return null; }
    if (Math.abs(inc) > 1e-9) inclinacao = (inc * Math.PI) / 180;
  }
  let curva: PecaResolvida['curva'];
  if (p.curva !== undefined) {
    const raio = numero(p.curva.raio, e, `peca:${p.id}.curva.raio`, erros);
    const angulo = numero(p.curva.angulo, e, `peca:${p.id}.curva.angulo`, erros);
    const largura = numero(p.curva.largura, e, `peca:${p.id}.curva.largura`, erros);
    const sobra = p.curva.sobraFita === undefined ? null : numero(p.curva.sobraFita, e, `peca:${p.id}.curva.sobraFita`, erros);
    if (raio === null || angulo === null || largura === null || (p.curva.sobraFita !== undefined && sobra === null)) return null;
    if (!(raio > 0)) { erros.push({ onde: `peca:${p.id}.curva.raio`, mensagem: 'raio precisa ser maior que 0' }); return null; }
    if (!(angulo > 0 && angulo <= 360)) { erros.push({ onde: `peca:${p.id}.curva.angulo`, mensagem: 'ângulo precisa estar entre 0 e 360 graus' }); return null; }
    if (!(largura > 0)) { erros.push({ onde: `peca:${p.id}.curva.largura`, mensagem: 'largura precisa ser maior que 0' }); return null; }
    if (sobra !== null && sobra < 0) { erros.push({ onde: `peca:${p.id}.curva.sobraFita`, mensagem: 'sobra de fita não pode ser negativa' }); return null; }
    const anguloRad = (angulo * Math.PI) / 180;
    curva = {
      raio: metros(raio),
      angulo: anguloRad,
      largura: metros(largura),
      arco: metros(raio * anguloRad),
      ...(sobra !== null ? { sobraFita: metros(sobra) } : {}),
    };
  }
  const [ox, oy, oz] = o as [number, number, number];
  const extensao: [number, number, number] = p.eixo === 'x' ? [metros(esp), metros(a), metros(b)] : p.eixo === 'y' ? [metros(a), metros(esp), metros(b)] : [metros(a), metros(b), metros(esp)];
  // Chapa de PRODUÇÃO: `chapa` explícita (parâmetro ou id do catálogo) ou o `material` antigo quando é parâmetro `chapa`.
  const chapa = p.chapa !== undefined
    ? textoDe(p.chapa, e)
    : p.material !== undefined && chapas.has(p.material) && typeof e[p.material] === 'string' ? String(e[p.material]) : null;
  // APARÊNCIA visual: explícita, senão o `material` antigo e, por último, a chapa (aparência derivada da chapa).
  const material = p.aparencia !== undefined ? textoDe(p.aparencia, e) : p.material !== undefined ? materialDe(p, e) : chapa;
  const faces = resolverFaces(p, e);
  const mapeamento = normalizarMapeamentoPeca(p.mapeamento);
  return {
    id: p.id,
    nome: (p.repetir !== undefined || p.matriz !== undefined) && total > 1 ? `${p.nome} ${i}` : p.nome,
    indice: i,
    papel: p.papel,
    eixo: p.eixo,
    vazio: p.vazio === true,
    origem: [metros(ox), metros(oy), metros(oz)],
    tamanho: [metros(a), metros(b)],
    espessura: metros(esp),
    extensao,
    contorno,
    ...(inclinacao !== undefined ? { inclinacao } : {}),
    ...(curva !== undefined ? { curva } : {}),
    material,
    chapa,
    ...(faces !== undefined ? { faces } : {}),
    ...(mapeamento !== undefined ? { mapeamento } : {}),
    usinagens: resolverUsinagens(p, e, metros(esp), metros(a), metros(b), erros),
    fita: p.fita ? { ...p.fita } : null,
    veio: veioDe(p, e),
    grupo: p.grupo ?? null,
    deAninhado: null,
    ...(p.detalhe3d !== undefined ? { detalhe3d: [...p.detalhe3d] } : {}),
    ...(deformar !== undefined && deformar.length > 0 ? { deformar } : {}),
    ...(transformacao !== undefined ? { transformacao } : {}),
  };
}


function resolverFerragens(f: Familia, env: Env, erros: Erros): FerragemResolvida[] {
  const saida: FerragemResolvida[] = [];
  for (const g of f.ferragens) {
    if (g.quando !== undefined) {
      const q = tentar(g.quando, env);
      if (!q.ok) { erros.push({ onde: `ferragem:${g.id}.quando`, mensagem: q.erro.message }); continue; }
      if (!(typeof q.valor === 'string' ? q.valor !== '' : Boolean(q.valor))) continue;
    }
    const n = numero(g.quantidade, env, `ferragem:${g.id}.quantidade`, erros);
    if (n === null) continue;
    const quantidade = Math.max(0, Math.floor(n));
    if (quantidade > 0) saida.push({ id: g.id, nome: g.nome, codigo: g.codigo ?? null, quantidade, custo: g.custo ?? null });
  }
  return saida;
}

/** `simbolo:<id>.<campo>` (D1) vira `simbolos[<id>].<campo>` (ficha A7b); outros `onde` (ex.: `simbolos[k]`) ficam como estão. */
function ondeDoSimbolo(onde: string): string {
  const m = /^simbolo:([^.]+)\.(.*)$/.exec(onde);
  return m ? `simbolos[${m[1]}].${m[2]}` : onde;
}

export function resolverFamilia(f: Familia, entrada: EntradaResolucao = {}): ResolucaoFamilia {
  const erros: Erros = [];
  let env: Record<string, Valor> = {};
  const pecas: PecaResolvida[] = [];
  const valoresTipicos = entrada.valores?.modulosDIN !== undefined ? valoresComTipicosDoQuadro(f, { typeId: entrada.tipoId ?? null, values: entrada.valores }) : entrada.valores;
  const entradaEfetiva: EntradaResolucao = valoresTipicos === entrada.valores ? entrada : { ...entrada, valores: valoresTipicos };
  const tipoNome = f.tipos.find((t) => t.id === (entradaEfetiva.tipoId ?? f.tipoPadrao))?.nome;
  const categoria = f.categoria;
  let ferragens: FerragemResolvida[] = [];
  let corposR: ResultadoCorposDaFamilia = { corpos: [], ligacoes: [], caixaCorpos: null, erros: [] };
  let simbolos: SimboloResolvido[] = [];
  try {
    env = prepararEnv(f, entradaEfetiva, erros);
    if (!avaliarOrdem(f, env, erros)) return { pecas: [], ferragens: [], erros, env, categoria, tipoNome, corpos: [], ligacoes: [], caixaCorpos: null, simbolos: [] };
    const chapas = new Set(f.parametros.filter((q) => q.tipo === 'chapa').map((q) => q.id));
    for (const p of f.pecas) {
      try { pecas.push(...resolverPeca(p, env, chapas, erros)); } catch (e) { erros.push({ onde: `peca:${String((p as { id?: unknown }).id)}`, mensagem: `peça malformada: ${(e as Error).message}` }); }
    }
    corposR = resolverCorposDaFamilia(f, env, { ...(entrada.lang !== undefined ? { lang: entrada.lang } : {}), ...(entrada.tetoMm !== undefined ? { tetoMm: entrada.tetoMm } : {}) }, entrada.modulosQuadro, entrada.interiorQuadro, entrada.fluxoCorpos);
    erros.push(...corposR.erros);
    const simb = resolverSimbolos(f, env);
    for (const d of simb.diagnosticos) erros.push({ onde: ondeDoSimbolo(d.onde), mensagem: d.mensagem });
    simbolos = simb.simbolos;
    ferragens = resolverFerragens(f, env, erros);
    if (f.aninhados.length > 0) {
      const r = resolverAninhados({ familia: f, env, entrada: entradaEfetiva, resolver: resolverFamilia });
      pecas.push(...r.pecas);
      erros.push(...r.erros);
    }
  } catch (e) {
    erros.push({ onde: 'familia', mensagem: `família malformada: ${(e as Error).message}` });
  }
  return { pecas, ferragens, erros, env, categoria, tipoNome, corpos: corposR.corpos, ligacoes: corposR.ligacoes, caixaCorpos: corposR.caixaCorpos, simbolos };
}

/**
 * `resolverFamilia` guardado por objeto de família e por entrada (tipo e valores), para quem só LÊ o resultado (posição das ligações, `De`, bolsa):
 * a ferramenta Tubo pergunta a mesma peça (um tê DN 100 × 50, o joelho) a cada movimento do mouse, e cada resolução refaz os corpos da família
 * (CSG do tê: dezenas de ms). A família é imutável (cada edição troca o objeto); quem recebe o resultado não o altera. Sem `biblioteca`: aninhados
 * não se resolvem aqui (use `resolverFamilia`).
 */
const RESOLUCOES_DA_FAMILIA = new WeakMap<Familia, Map<string, ResolucaoFamilia>>();
export function resolverFamiliaEmCache(f: Familia, entrada: Pick<EntradaResolucao, 'tipoId' | 'valores' | 'lang' | 'tetoMm'> = {}): ResolucaoFamilia {
  let porEntrada = RESOLUCOES_DA_FAMILIA.get(f);
  if (!porEntrada) RESOLUCOES_DA_FAMILIA.set(f, (porEntrada = new Map()));
  const chave = JSON.stringify([entrada.tipoId ?? null, entrada.valores ? Object.entries(entrada.valores).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)) : null, entrada.lang ?? null, entrada.tetoMm ?? null]);
  let r = porEntrada.get(chave);
  if (!r) porEntrada.set(chave, (r = resolverFamilia(f, entrada)));
  return r;
}
