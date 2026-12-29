import { garantirCaixaria } from './caixaria.ts';
import { avaliarAfim, calcularCaixaRaizAfim, dividirIntervaloAfim, type CaixaAfim } from './caixariaAfim.ts';
import { dimensoesDeFrente, sincronizarCaixaria } from './caixariaCompilar.ts';
import { clonarSeguro } from './dependencias.ts';
import { LADOS_SAPATA } from './caixariaSapataCompilar.ts';
import { RECUO_GAVETA_INTERNA_MAX_MM } from './gavetaCaixa.ts';
import { motivoDistanciaPuxador, motivoIdFerragem, motivoSentidoPuxador } from './ferragensMoveis.ts';
import type { Familia } from './tipos.ts';
import {
  FOLHAS_GIRO_MAX,
  FOLHAS_GIRO_MIN,
  type Caixaria,
  type EstruturaCaixa,
  type FerragensPadraoCaixaria,
  type FundoCaixa,
  type PreenchimentoVao,
  type RodapeCaixa,
  type TampoCaixa,
  type TamponamentoCaixa,
  type Vao,
} from './tiposCaixaria.ts';

const ESTRUTURAS_VALIDAS: readonly EstruturaCaixa[] = ['base_topo', 'laterais_passantes', 'sem_topo', 'aberta'];
const RODAPES_VALIDOS: readonly RodapeCaixa['tipo'][] = ['nenhum', 'recuado', 'pes', 'sapata', 'roldana'];
const SENTIDOS_SAPATA: readonly ('largura' | 'profundidade')[] = ['largura', 'profundidade'];
const PES_MODELO_VALIDO = /^[a-z0-9_]{1,64}$/;
const FUNDOS_VALIDOS: readonly FundoCaixa['tipo'][] = ['encaixado', 'pregado', 'espesso', 'nenhum'];

/** Altura máxima (mm) de uma porta basculante de marcenaria (valor típico de mercado, conferir). */
export const ALTURA_MAXIMA_BASCULANTE_MM = 900;

function numeroFinito(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/** Lista de lados da sapata: pelo menos um, só lados do conjunto, sem repetição. */
function validarLadosSapata(lados: unknown): string | null {
  if (!Array.isArray(lados)) return 'lado da sapata inválido';
  if (lados.length === 0) return 'escolha pelo menos um lado da sapata';
  if (!lados.every((lado) => (LADOS_SAPATA as readonly unknown[]).includes(lado))) return 'lado da sapata inválido';
  if (new Set(lados).size !== lados.length) return 'lado da sapata repetido';
  return null;
}

function encontrarVaoLocal(vao: Vao, vaoId: string): { vao: Vao } | null {
  if (vao.id === vaoId) return { vao };
  for (const f of vao.filhos ?? []) {
    if (!f) continue;
    const achado = encontrarVaoLocal(f, vaoId);
    if (achado) return achado;
  }
  return null;
}

function validarPreenchimento(p: PreenchimentoVao): string | null {
  if (!p || typeof p !== 'object') return 'preenchimento inválido';
  switch (p.tipo) {
    case 'nenhum':
      return null;
    case 'porta': {
      if (!['giro_1', 'giro_2', 'giro_n', 'basculante', 'correr'].includes(p.estilo)) return 'estilo de porta inválido';
      if (p.estilo === 'giro_n' && !(Number.isInteger(p.folhas) && (p.folhas ?? 0) >= FOLHAS_GIRO_MIN && (p.folhas ?? 0) <= FOLHAS_GIRO_MAX)) {
        return `portas de giro lado a lado: de ${FOLHAS_GIRO_MIN} a ${FOLHAS_GIRO_MAX} folhas`;
      }
      if (p.montagem !== 'sobreposta' && p.montagem !== 'embutida') return 'montagem de porta inválida';
      if (p.folga !== undefined && (!numeroFinito(p.folga) || p.folga < 0)) return 'folga da porta inválida';
      if (p.folhasCorrer !== undefined && (!Number.isInteger(p.folhasCorrer) || p.folhasCorrer < 2 || p.folhasCorrer > 8)) {
        return 'quantidade de folhas de correr precisa estar entre 2 e 8';
      }
      // Ferragens por imagem (E10).
      const erroPux = motivoIdFerragem(p.puxador, 'puxador');
      if (erroPux !== null) return erroPux;
      const erroDob = motivoIdFerragem(p.dobradica, 'dobradiça');
      if (erroDob !== null) return erroDob;
      const erroSentido = motivoSentidoPuxador(p.puxadorSentido);
      if (erroSentido !== null) return erroSentido;
      return motivoDistanciaPuxador(p.puxadorDistancia);
    }
    case 'gavetas': {
      if (!Number.isInteger(p.quantidade) || p.quantidade < 1 || p.quantidade > 24) {
        return 'quantidade de gavetas precisa ser inteiro entre 1 e 24';
      }
      if (p.montagem !== 'sobreposta' && p.montagem !== 'embutida') return 'montagem das gavetas inválida';
      if (p.gavetoes !== undefined && (!Number.isInteger(p.gavetoes) || p.gavetoes < 0 || p.gavetoes > p.quantidade)) {
        return 'quantidade de gavetões inválida';
      }
      if (p.folga !== undefined && (!numeroFinito(p.folga) || p.folga < 0)) return 'folga das gavetas inválida';
      if (p.interna !== undefined) {
        if (p.interna === null || typeof p.interna !== 'object') return 'gaveta interna inválida';
        const { recuo, frenteBaixa } = p.interna;
        if (recuo !== undefined && (!numeroFinito(recuo) || recuo < 0 || recuo > RECUO_GAVETA_INTERNA_MAX_MM)) {
          return `recuo da gaveta interna de 0 a ${RECUO_GAVETA_INTERNA_MAX_MM} mm`;
        }
        if (frenteBaixa !== undefined && typeof frenteBaixa !== 'boolean') return 'frente interna da gaveta inválida';
      }
      // Ferragens por imagem (E10).
      const erroPuxG = motivoIdFerragem(p.puxador, 'puxador');
      if (erroPuxG !== null) return erroPuxG;
      const erroCor = motivoIdFerragem(p.corredica, 'corrediça');
      if (erroCor !== null) return erroCor;
      const erroSentidoG = motivoSentidoPuxador(p.puxadorSentido);
      if (erroSentidoG !== null) return erroSentidoG;
      return motivoDistanciaPuxador(p.puxadorDistancia);
    }
    case 'cabideiro': {
      if (p.alturaOffsetTopo !== undefined && (!numeroFinito(p.alturaOffsetTopo) || p.alturaOffsetTopo < 0)) {
        return 'altura do cabideiro inválida';
      }
      return null;
    }
    case 'ripado': {
      if (p.direcao !== 'vertical' && p.direcao !== 'horizontal') return 'direção do ripado inválida';
      if (!numeroFinito(p.larguraRipa) || p.larguraRipa <= 0) return 'largura da ripa precisa ser maior que zero';
      if (!numeroFinito(p.espacamento) || p.espacamento < 0) return 'espaçamento do ripado inválido';
      if (p.profundidadeRipa !== undefined && (!numeroFinito(p.profundidadeRipa) || p.profundidadeRipa <= 0)) {
        return 'profundidade da ripa precisa ser maior que zero';
      }
      return null;
    }
    case 'sapateira': {
      if (!Number.isInteger(p.quantidade) || p.quantidade < 1 || p.quantidade > 32) {
        return 'quantidade da sapateira precisa ser inteiro entre 1 e 32';
      }
      if (p.inclinacaoGraus !== undefined && (!numeroFinito(p.inclinacaoGraus) || p.inclinacaoGraus < 0 || p.inclinacaoGraus > 60)) {
        return 'inclinação da sapateira inválida';
      }
      return null;
    }
    default:
      return 'tipo de preenchimento desconhecido';
  }
}

function caixaDoVaoAfim(cx: Caixaria, alvoId: string): CaixaAfim | null {
  const info = calcularCaixaRaizAfim(cx);
  const rec = (vao: Vao, caixa: CaixaAfim): CaixaAfim | null => {
    if (vao.id === alvoId) return caixa;
    const div = vao.divisao;
    const filhos = vao.filhos;
    if (!div || !filhos || div.itens.length === 0 || filhos.length !== div.itens.length + 1) return null;
    const eixoZ = div.eixo === 'z';
    const [a, b] = eixoZ ? [caixa.z0, caixa.z1] : [caixa.x0, caixa.x1];
    const { intervalos } = dividirIntervaloAfim(a, b, div.itens);
    for (let i = 0; i < filhos.length; i++) {
      const [s0, s1] = intervalos[i]!;
      const sub = eixoZ ? { ...caixa, z0: s0, z1: s1 } : { ...caixa, x0: s0, x1: s1 };
      const achado = rec(filhos[i]!, sub);
      if (achado !== null) return achado;
    }
    return null;
  };
  return rec(cx.raiz, info.raiz);
}

/** Altura (mm) do vão `vaoId` nas medidas atuais da família; `null` se o vão não existe. */
function alturaDoVaoPelaArvore(f: Familia, vaoId: string): number | null {
  const cx = f.caixaria;
  if (!cx?.raiz) return null;
  const caixa = caixaDoVaoAfim(cx, vaoId);
  if (caixa === null) return null;
  const [, A, , esp] = dimensoesDeFrente(f);
  return avaliarAfim(caixa.z1, A, esp) - avaliarAfim(caixa.z0, A, esp);
}

/** Define ou remove (`tipo: 'nenhum'`) o preenchimento de um vão. */
export function preencherVao(f: Familia, vaoId: string, preenchimento: PreenchimentoVao): string | null {
  const erro = validarPreenchimento(preenchimento);
  if (erro !== null) return erro;

  const cx = garantirCaixaria(f);
  const achado = encontrarVaoLocal(cx.raiz, vaoId);
  if (!achado) return `vão “${vaoId}” não existe`;
  if (preenchimento.tipo === 'porta' && preenchimento.estilo === 'basculante') {
    const altura = alturaDoVaoPelaArvore(f, vaoId);
    if (altura !== null && altura > ALTURA_MAXIMA_BASCULANTE_MM) {
      return `porta basculante passa de ${ALTURA_MAXIMA_BASCULANTE_MM} mm de altura (esta ficaria com ${Math.round(altura)} mm)`;
    }
  }

  if (preenchimento.tipo === 'nenhum') {
    delete achado.vao.preenchimento;
  } else {
    achado.vao.preenchimento = clonarSeguro(preenchimento);
  }
  sincronizarCaixaria(f);
  return null;
}

/** Altera estrutura, rodapé, fundo e/ou as ferragens padrão do móvel. */
export function alterarEstruturaCaixaria(
  f: Familia,
  patch: {
    estrutura?: EstruturaCaixa;
    rodape?: Partial<RodapeCaixa>;
    fundo?: Partial<FundoCaixa>;
    /** E10: `null` limpa o padrão de ferragens do móvel (volta tudo ao catálogo embutido). */
    ferragens?: FerragensPadraoCaixaria | null;
  },
): string | null {
  if (!patch || typeof patch !== 'object') return 'alteração inválida';
  const cx = garantirCaixaria(f);

  const novaEstrutura = patch.estrutura ?? cx.estrutura;
  if (!ESTRUTURAS_VALIDAS.includes(novaEstrutura)) return `estrutura inválida: “${String(novaEstrutura)}”`;

  const novoRodape: RodapeCaixa = { ...cx.rodape, ...patch.rodape };
  if (!RODAPES_VALIDOS.includes(novoRodape.tipo)) return `tipo de rodapé inválido: “${String(novoRodape.tipo)}”`;
  if (!numeroFinito(novoRodape.altura) || novoRodape.altura < 0) return 'altura do rodapé inválida';
  if (!numeroFinito(novoRodape.recuo) || novoRodape.recuo < 0) return 'recuo do rodapé inválido';
  const camposPes: Array<[keyof RodapeCaixa, string]> = [
    ['pesAfastamento', 'afastamento dos pés'],
    ['pesPassoLargura', 'passo dos pés na largura'],
    ['pesPassoProfundidade', 'passo dos pés na profundidade'],
    ['pesLado', 'lado dos pés'],
  ];
  for (const [campo, rotulo] of camposPes) {
    const v = novoRodape[campo];
    if (v !== undefined && (!numeroFinito(v) || v <= 0)) return `${rotulo} inválido`;
  }
  if (novoRodape.sapataSentido !== undefined && !SENTIDOS_SAPATA.includes(novoRodape.sapataSentido)) return 'sentido da sapata inválido';
  if (novoRodape.sapataLados !== undefined) {
    const erroLados = validarLadosSapata(novoRodape.sapataLados);
    if (erroLados !== null) return erroLados;
  }
  if (novoRodape.pesModelo !== undefined && (typeof novoRodape.pesModelo !== 'string' || !PES_MODELO_VALIDO.test(novoRodape.pesModelo))) {
    return 'modelo de pé inválido';
  }

  const novoFundo: FundoCaixa = { ...cx.fundo, ...patch.fundo };
  if (!FUNDOS_VALIDOS.includes(novoFundo.tipo)) return `tipo de fundo inválido: “${String(novoFundo.tipo)}”`;
  if (!numeroFinito(novoFundo.espessura) || (novoFundo.tipo !== 'nenhum' && novoFundo.espessura <= 0) || novoFundo.espessura < 0) {
    return 'espessura do fundo inválida';
  }
  if (!numeroFinito(novoFundo.recuo) || novoFundo.recuo < 0) return 'recuo do fundo inválido';

  // Ferragens padrão do móvel (E10): ids do catálogo, sentido e distância; `null` limpa o bloco inteiro.
  const patchFer = patch.ferragens;
  let novasFerragens: FerragensPadraoCaixaria | undefined;
  if (patchFer === null) novasFerragens = undefined;
  else if (patchFer !== undefined) {
    if (!patchFer || typeof patchFer !== 'object') return 'ferragens do móvel inválidas';
    for (const campo of ['puxadorPorta', 'puxadorGaveta', 'dobradica', 'corredica'] as const) {
      const motivo = motivoIdFerragem(patchFer[campo], campo === 'dobradica' ? 'dobradiça' : campo === 'corredica' ? 'corrediça' : 'puxador');
      if (motivo !== null) return motivo;
    }
    const motivoSentidoP = motivoSentidoPuxador(patchFer.puxadorSentidoPorta);
    if (motivoSentidoP !== null) return motivoSentidoP;
    const motivoSentidoG = motivoSentidoPuxador(patchFer.puxadorSentidoGaveta);
    if (motivoSentidoG !== null) return motivoSentidoG;
    const motivoDist = motivoDistanciaPuxador(patchFer.puxadorDistancia);
    if (motivoDist !== null) return motivoDist;
    novasFerragens = { ...cx.ferragens, ...patchFer };
  } else novasFerragens = cx.ferragens;

  cx.estrutura = novaEstrutura;
  cx.rodape = novoRodape;
  cx.fundo = novoFundo;
  if (novasFerragens === undefined) delete cx.ferragens;
  else cx.ferragens = novasFerragens;
  sincronizarCaixaria(f);
  return null;
}

/** Define ou remove (`null`) o tampo da caixaria. */
export function definirTampoCaixaria(f: Familia, tampo: TampoCaixa | null): string | null {
  if (tampo !== null) {
    if (!tampo || typeof tampo !== 'object') return 'tampo inválido';
    if (!numeroFinito(tampo.espessura) || tampo.espessura <= 0) return 'espessura do tampo precisa ser maior que zero';
    for (const campo of [tampo.avancoFrente, tampo.avancoEsq, tampo.avancoDir, tampo.avancoFundo]) {
      if (!numeroFinito(campo)) return 'avanço do tampo inválido';
    }
    if (tampo.espessuraMoldura !== undefined && (!numeroFinito(tampo.espessuraMoldura) || tampo.espessuraMoldura <= 0)) {
      return 'espessura da moldura inválida';
    }
    if (tampo.recorte) {
      if (!numeroFinito(tampo.recorte.largura) || tampo.recorte.largura <= 0) return 'largura do recorte inválida';
      if (!numeroFinito(tampo.recorte.profundidade) || tampo.recorte.profundidade <= 0) return 'profundidade do recorte inválida';
      if (tampo.recorte.dx !== undefined && !numeroFinito(tampo.recorte.dx)) return 'deslocamento X do recorte inválido';
      if (tampo.recorte.dy !== undefined && !numeroFinito(tampo.recorte.dy)) return 'deslocamento Y do recorte inválido';
    }
  }

  const cx = garantirCaixaria(f);
  if (tampo === null) delete cx.tampo;
  else cx.tampo = clonarSeguro(tampo);
  sincronizarCaixaria(f);
  return null;
}

/** Define ou remove (`null`) os tamponamentos externos da caixaria. */
export function definirTamponamentosCaixaria(f: Familia, tamponamentos: TamponamentoCaixa | null): string | null {
  if (tamponamentos !== null) {
    if (!tamponamentos || typeof tamponamentos !== 'object') return 'tamponamento inválido';
    if (tamponamentos.espessura !== undefined && (!numeroFinito(tamponamentos.espessura) || tamponamentos.espessura <= 0)) {
      return 'espessura do tamponamento precisa ser maior que zero';
    }
    if (tamponamentos.avancoFrente !== undefined && (!numeroFinito(tamponamentos.avancoFrente) || tamponamentos.avancoFrente < 0)) {
      return 'avanço frontal do tamponamento inválido';
    }
  }

  const cx = garantirCaixaria(f);
  if (tamponamentos === null) delete cx.tamponamentos;
  else cx.tamponamentos = clonarSeguro(tamponamentos);
  sincronizarCaixaria(f);
  return null;
}

/** Marca uma peça `cx_*` como editada manualmente para não ser sobrescrita ao sincronizar. */
export function desvincularPecaCaixaria(f: Familia, pecaId: string): void {
  const cx = garantirCaixaria(f);
  if (!pecaId.startsWith('cx_')) return;
  const lista = cx.pecasDesvinculadas ?? [];
  if (!lista.includes(pecaId)) {
    cx.pecasDesvinculadas = [...lista, pecaId];
  }
}

/** Remove `pecaId` da lista de desvinculadas e re-sincroniza a caixaria. */
export function revincularPecaCaixaria(f: Familia, pecaId: string): void {
  const cx = f.caixaria;
  if (!cx?.pecasDesvinculadas) return;
  const filtrada = cx.pecasDesvinculadas.filter((id) => id !== pecaId);
  if (filtrada.length === 0) delete cx.pecasDesvinculadas;
  else cx.pecasDesvinculadas = filtrada;
  sincronizarCaixaria(f);
}
