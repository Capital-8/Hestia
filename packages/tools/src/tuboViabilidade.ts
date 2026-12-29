import { avaliarDerivacao, categoriaDaFamilia, avaliarEncontro, chaveComprimentoDaFamilia, dominioDaFamiliaDeTubo, listarProblemasDeViabilidade, posicionarConexao, resolverFamiliaEmCache, tipoDaFamiliaDeTubo, trechoMinimoDe, type DeclividadeViabilidade, type PrumadaViabilidade, type RegrasConexao, type SecaoDuto, type TrechoEncontro, type TrechoViabilidade } from '@hestia/engine';
import { familiaDaBiblioteca, isComponent, type Component, type Familia, type Project } from '@hestia/model';
import { ehFamiliaDeTrechoDeTubo } from './tuboApoio.ts';
import { extremosDoTubo, tuboSob, type ExtremosTubo, type PontoTubo } from './tuboGeometria.ts';

/*
 * Viabilidade do trecho da ferramenta Tubo (ficha B2): ANTES de gravar qualquer coisa, calcula os recuos REAIS de cada conexão que o
 * trecho novo vai criar (a mesma decisão e o mesmo `posicionarConexao` de `criar`) e confere, por `verificarViabilidade`, o trecho
 * novo e os tubos existentes tocados. Famílias sem encaixe têm recuo 0: nada é bloqueado por comprimento (comportamento de sempre).
 */

/** Resultado: `bloqueio` (motivo) impede o trecho; `avisos` são mostrados depois de criar. */
export interface ViabilidadeDoTrecho {
  bloqueio: string | null;
  avisos: string[];
  /** Código do bloqueio (ficha B5: o alerta calcula a sugestão por ele); null se não há bloqueio. */
  codigo: 'trecho_curto' | 'conexoes_se_tocam' | 'cota_insuficiente' | null;
  /** Só em `cota_insuficiente`: quanto (mm) falta de desvio vertical para a prumada. */
  faltam?: number;
}

/** Horizontal menor que isto (m) = trecho vertical (prumada). */
const HORIZONTAL_NULA = 0.001;

interface ParteDoTubo {
  de: [number, number, number];
  para: [number, number, number];
  /** Recuo (m) em `de` e em `para`. */
  recuoDe: number;
  recuoPara: number;
  /** O tubo tem uma conexão no outro extremo (ficha F1): vale o mínimo de tubo entre as duas mesmo com recuo 0 aqui. */
  entreConexoes?: boolean;
}

/** Há uma conexão de tubulação ligada à ligação `ligacaoId` do tubo `c`? */
function temPecaLigada(p: Project, c: Component, ligacaoId: string): boolean {
  const cx = c.ligacoes?.[ligacaoId];
  const o = cx ? p.elements[cx.componenteId] : undefined;
  return isComponent(o) && categoriaDaFamilia(o.familyId) !== null;
}

const comprimento = (u: readonly number[], v: readonly number[]): number => Math.hypot((u[0] ?? 0) - (v[0] ?? 0), (u[1] ?? 0) - (v[1] ?? 0), (u[2] ?? 0) - (v[2] ?? 0));

/** Família da conexão: a do projeto ou, se ainda não está lá, a da biblioteca (que `garantirFamilias` gravará). */
function familiaDaConexao(p: Project, id: string): Familia | undefined {
  return p.componentFamilies?.[id] ?? familiaDaBiblioteca(id) ?? undefined;
}

/** Diâmetro externo (mm) da peça do tubo: o parâmetro `De` da família ou, sem ele, o DN. */
export function diametroExterno(familia: Familia, dn: number): number {
  const de = resolverFamiliaEmCache(familia, { valores: { DN: dn, L: 1000 } }).env.De;
  return typeof de === 'number' && de > 0 ? de : dn;
}

/** Converte as partes em entradas de viabilidade; parte vertical com recuo real vira prumada, as demais, trecho. */
function paraEntradas(partes: ParteDoTubo[], de: number, trechos: TrechoViabilidade[], prumadas: PrumadaViabilidade[]): void {
  for (const t of partes) {
    if (t.recuoDe + t.recuoPara <= 1e-9 && !t.entreConexoes) continue;
    const dz = Math.abs(t.para[2] - t.de[2]);
    const horizontal = Math.hypot(t.para[0] - t.de[0], t.para[1] - t.de[1]);
    if (horizontal < HORIZONTAL_NULA && dz > 1e-9) {
      const deBaixo = t.de[2] <= t.para[2];
      prumadas.push({ desvioVertical: dz * 1000, diametroExterno: de, recuoBaixo: (deBaixo ? t.recuoDe : t.recuoPara) * 1000, recuoCima: (deBaixo ? t.recuoPara : t.recuoDe) * 1000 });
    } else {
      trechos.push({ comprimento: comprimento(t.de, t.para) * 1000, recuoInicio: t.recuoDe * 1000, recuoFim: t.recuoPara * 1000, ...(t.entreConexoes ? { entreConexoes: true } : {}) });
    }
  }
}

/**
 * Motivo do bloqueio se o trecho `a`→`b` passa do máximo do parâmetro `L` da família (F3: o resolvedor recusa o valor e usa o limite,
 * então o trecho gravado ficava mais curto que o clicado e a ponta, afastada do alvo; sem aviso). null se cabe.
 */
export function motivoTrechoLongo(familia: Pick<Familia, 'id' | 'parametros'>, a: readonly number[], b: readonly number[], recuos = 0): string | null {
  const max = familia.parametros.find((q) => q.id === chaveComprimentoDaFamilia(familia.id))?.max;
  // F6b: vale o tubo CORTADO (eixo menos os recuos de bolsa das pontas); o trecho emendado em barras tem o eixo maior que a barra.
  const mm = (comprimento(a, b) - recuos) * 1000;
  if (max === undefined || mm <= max + 1e-6) return null;
  // units-ok: mensagem em mm por contrato do motor (parâmetros da família em mm)
  return `trecho de ${Math.round(mm)} mm passa do comprimento máximo da família (${Math.round(max)} mm). Clique um ponto intermediário para dividir o trecho.`;
}

/**
 * Confere o trecho `a`→`b` de `familia` (DN em mm) antes de ser gravado. `regras` null (domínio sem conexão automática) = nada a
 * conferir além da declividade. Não grava nada e não lança.
 */
export function viabilidadeDoTrecho(projeto: Project, familia: Familia, dominio: string, regras: RegrasConexao | null, dn: number, a: PontoTubo, b: PontoTubo, internos: { a: number; b: number } = { a: 0, b: 0 }, luvaEmLinha = false, secao?: SecaoDuto): ViabilidadeDoTrecho {
  // O comprimento máximo da família é resolvido antes por `emendarCadeia` (divisão automática em segmentos); aqui só restam os recuos reais.
  const novo: TrechoEncontro = { a: a.xyz, b: b.xyz, dn, dominio, ...(secao ? { secao } : {}) };
  // `internos`: recuos (m) já impostos às pontas do trecho por joelhos da própria prumada (ficha B4), que ainda não estão no projeto.
  const recuoNovo = { ...internos };
  const partes: ParteDoTubo[] = [];
  const noNo = (pt: PontoTubo, ponta: 'a' | 'b'): void => {
    if (!regras) return;
    if (pt.derivacao) {
      const sob = tuboSob(projeto, familia.id, pt.xyz, 1e-6, 1e-6);
      if (!sob) return;
      const r = avaliarDerivacao({ a: sob.ext.a, b: sob.ext.b, dn: sob.ext.dn, dominio, ...(sob.ext.secao ? { secao: sob.ext.secao } : {}) }, pt.xyz, novo, ponta, regras);
      const fam = r.conexao ? familiaDaConexao(projeto, r.conexao.familiaId) : undefined;
      const pos = r.conexao && fam ? posicionarConexao(fam, pt.xyz, r.conexao) : null;
      if (!pos) return;
      partes.push({ de: [...sob.ext.a], para: [...pt.xyz], recuoDe: 0, recuoPara: pos.recuos[0] ?? 0, entreConexoes: temPecaLigada(projeto, sob.c, sob.ext.idA) }, { de: [...pt.xyz], para: [...sob.ext.b], recuoDe: pos.recuos[1] ?? 0, recuoPara: 0, entreConexoes: temPecaLigada(projeto, sob.c, sob.ext.idB) });
      recuoNovo[ponta] = pos.recuos[2] ?? 0;
      return;
    }
    if (!pt.alvo) return;
    const outro = projeto.elements[pt.alvo.componentId];
    const outroFam = isComponent(outro) ? projeto.componentFamilies?.[outro.familyId] : undefined;
    const mesmoSistema = isComponent(outro) && (dominioDaFamiliaDeTubo(outro.familyId, projeto) ?? dominio) === dominio && (outroFam === undefined || ehFamiliaDeTrechoDeTubo(outroFam));
    const ext: ExtremosTubo | null = mesmoSistema ? extremosDoTubo(projeto, outro) : null;
    if (!ext) return;
    const lado = pt.alvo.ligacaoId === ext.idA ? 'a' : 'b';
    const r = avaliarEncontro({ a: ext.a, b: ext.b, dn: ext.dn, dominio, ...(ext.secao ? { secao: ext.secao } : {}) }, lado, novo, ponta, regras);
    // Sem conexão (ou luva que a ferramenta não insere): o tubo liga direto, sem recuo.
    if (!r.conexao || (r.conexao.tipo === 'luva' && !luvaEmLinha)) return;
    const fam = familiaDaConexao(projeto, r.conexao.familiaId);
    const pos = fam ? posicionarConexao(fam, pt.xyz, r.conexao) : null;
    if (!pos) return;
    const recuos = r.conexao.tipo === 'luva' ? pos.recuosComSinal : pos.recuos;
    const recuo = recuos[0] ?? 0;
    partes.push({ de: [...ext.a], para: [...ext.b], recuoDe: lado === 'a' ? recuo : 0, recuoPara: lado === 'b' ? recuo : 0, entreConexoes: isComponent(outro) && temPecaLigada(projeto, outro, lado === 'a' ? ext.idB : ext.idA) });
    recuoNovo[ponta] = recuos[1] ?? 0;
  };
  noNo(a, 'a');
  noNo(b, 'b');
  partes.push({ de: [...a.xyz], para: [...b.xyz], recuoDe: recuoNovo.a, recuoPara: recuoNovo.b });
  // Recuo NEGATIVO (ficha B6b, luva de redução soldável: a ponta do tubo entra na bolsa grande e o tubo ALONGA): o corte não pode passar do `L` máximo da família.
  const max = familia.parametros.find((q) => q.id === chaveComprimentoDaFamilia(familia.id))?.max;
  const alongado = max === undefined ? undefined : partes.find((t) => (t.recuoDe < -1e-9 || t.recuoPara < -1e-9) && (comprimento(t.de, t.para) - t.recuoDe - t.recuoPara) * 1000 > max + 1e-6);
  if (alongado && max !== undefined) {
    // units-ok: mensagem em mm por contrato do motor (parâmetros da família em mm)
    return { bloqueio: `o tubo de ${Math.round((comprimento(alongado.de, alongado.para) - alongado.recuoDe - alongado.recuoPara) * 1000)} mm, com a ponta dentro da bolsa da conexão, passa do comprimento máximo da família (${Math.round(max)} mm). Divida o trecho com um ponto intermediário.`, avisos: [], codigo: null };
  }

  const trechos: TrechoViabilidade[] = [];
  const prumadas: PrumadaViabilidade[] = [];
  const declividades: DeclividadeViabilidade[] = [];
  paraEntradas(partes, diametroExterno(familia, dn), trechos, prumadas);
  // Declividade: só do trecho novo e só quando ele tem desnível (trecho em nível não é avisado aqui; o diagnóstico da rede o aponta).
  const horizontal = Math.hypot(b.xyz[0] - a.xyz[0], b.xyz[1] - a.xyz[1]);
  const dz = Math.abs(b.xyz[2] - a.xyz[2]);
  if (horizontal >= HORIZONTAL_NULA && dz > 1e-9) declividades.push({ percentual: (dz / horizontal) * 100, dominio: dominio as DeclividadeViabilidade['dominio'], dn });

  const problemas = listarProblemasDeViabilidade({ trechos, prumadas, declividades, trechoMinimo: trechoMinimoDe(tipoDaFamiliaDeTubo(familia.id)) });
  const bloqueio = problemas.find((p) => p.severidade === 'bloqueio');
  const bloqueioCodigo = bloqueio && bloqueio.severidade === 'bloqueio' && bloqueio.codigo !== 'declividade_fora_do_limite' ? bloqueio.codigo : null;
  return { bloqueio: bloqueio ? bloqueio.motivo : null, avisos: problemas.filter((p) => p.severidade === 'aviso').map((p) => p.motivo), codigo: bloqueioCodigo, faltam: bloqueio?.codigo === 'cota_insuficiente' ? bloqueio.faltam : undefined };
}
