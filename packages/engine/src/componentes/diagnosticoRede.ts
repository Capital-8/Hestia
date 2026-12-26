import { cruzamentosComEstrutura } from './diagnosticoEstrutura.ts';
import { conexoesIssue, type Component, type DominioLigacao, type Id, type Project } from '@hestia/model';
import { avaliarPecaNoCatalogo, catalogoDaSerie, familiaAceitaDn, type CodigoMotivoPeca, type PecaDoCatalogo } from './catalogoConexoes.ts';
import { resolverComponente } from './instancia.ts';
import { dnDaInstancia } from './trocaBitolaGeometria.ts';
import { categoriaDaFamilia } from './categoriaPeca.ts';
import { nosSemPeca } from './conexoesDoCatalogo.ts';
import { parDiretoPermitido, trechoMinimoDe } from './conformidadeConexoes.ts';
import { trechosAcimaDoLimite } from './curvasEntreCaixas.ts';
import { curvaturasFechadas } from './curvaturaFlexivel.ts';
import { diagnosticarEletrica } from '../eletrica/diagnosticoEletrico.ts';
import { afastamentoDoPar, ligacoesCompativeis, ligacoesDoComponenteNoMundo, type LigacaoNoMundo } from './ligacoesEncaixe.ts';
import { geracaoDosTiposDeTubulacao } from './tiposTubulacao.ts';
import { usarEdicoesDoProjeto } from './tiposTubulacaoEdicao.ts';
import { contextoDoProjeto, type ContextoDoProjeto } from './contextoCache.ts';

/*
 * Diagnóstico da REDE MEP (ficha C7, CONTRATO §3 e §7). Função pura: lê o projeto e devolve a lista de problemas com CÓDIGOS e
 * números (sem texto), para a interface traduzir. Nunca lança: uma instância com família ausente simplesmente não tem ligações.
 * Ordem da saída: a das instâncias no projeto (determinística). Unidades: ligações resolvidas em metros; os valores de saída
 * (`valor`) saem em mm ou em % conforme o código.
 */

/** Afastamento máximo (m) entre as duas pontas de uma conexão antes de ela "deixar de se tocar": 5 mm. */
export const AFASTAMENTO_MAXIMO_CONEXAO = 0.005;

/** Limite de declividade de um trecho de um domínio: faixa em % e o diâmetro (mm) até o qual a faixa vale. */
export interface LimiteDeclividade {
  minPercentual: number;
  maxPercentual: number;
  dnMaxMm: number;
}

/** Declividade permitida por domínio. Só o esgoto tem limite nesta fase; o resto não é verificado por inclinação. */
export const LIMITES_DECLIVIDADE: Partial<Record<DominioLigacao, LimiteDeclividade>> = {
  // CONFERIR: norma. Valores do roteiro da ficha C7 (esgoto, DN até 100 mm): 1 % a 5 %. Confirmar com a norma antes de liberar.
  esgoto: { minPercentual: 1, maxPercentual: 5, dnMaxMm: 100 },
};

/** Códigos dos diagnósticos (a interface escolhe o texto em cada idioma). */
export type CodigoDiagnostico =
  | 'ligacao_aberta'
  | 'conexao_invalida'
  | 'conexao_afastada'
  | 'incompativel'
  | 'inclinacao_fora_limite'
  | 'rede_sem_saida'
  | 'curvas_entre_caixas'
  // Duas conexões ligadas direto, sem tubo entre elas, num par que o tipo de tubulação não libera (ficha F1).
  | 'conexoes_coladas'
  // Eletroduto corrugado: os cantos não cabem no trecho com o raio mínimo de curvatura (ficha F2). `valor` = mm que as tangentes pedem; `limite` = mm do trecho.
  | 'curvatura_fechada'
  // Eletroduto por dentro de pilar ou viga (`outroId` = a peça estrutural).
  | 'cruza_viga'
  | 'cruza_pilar'
  // DN do tubo não coincide com o DN do tipo selecionado (`limite`) ou com o DN da porta ligada (`limite`).
  | 'dn_incoerente'
  // Catálogo (ficha catálogo): o encontro de dois tubos abertos não tem peça na série, ou uma peça gravada não existe na série.
  // `pecaCatalogo`/`motivoCatalogo` dizem qual peça faltou e por quê; `valor`/`limite` trazem os DN.
  | 'conexao_sem_peca'
  // Elétrica, só traçado (ficha C5).
  | 'circuito_sem_quadro'
  | 'ponto_sem_eletroduto'
  | 'dispositivo_sem_eletroduto'
  | 'quadro_sem_posicao'
  | 'ponto_potencia_zero'
  // Diferencial montado abaixo da carga somada dos circuitos que ele protege (aviso; não altera o quadro).
  | 'dr_abaixo_carga';

/** Um problema da rede. `ligacaoId`/`outroId` aparecem quando o problema é de uma ligação ou de uma conexão. */
export interface Diagnostico {
  codigo: CodigoDiagnostico;
  /** Instância onde o problema aparece (é a que a interface seleciona e enquadra). */
  elementId: Id;
  ligacaoId?: string;
  /** Instância da outra ponta, na conexão. */
  outroId?: Id;
  /** Número do diagnóstico: mm (`conexao_afastada`; `conexoes_coladas` = tubo mínimo exigido; `dn_incoerente` = DN do tubo), % (`inclinacao_fora_limite`) ou nº de instâncias (`rede_sem_saida`). */
  valor?: number;
  /** Circuito do problema (códigos elétricos). */
  circuitoId?: Id;
  /** Limite que `valor` ultrapassou (posições do quadro); em `dn_incoerente`, o DN de referência do tipo ou da porta ligada. */
  limite?: number;
  /** Motivo fixo do engine, quando o código é `incompativel` ou `conexao_invalida` (texto do motor, em português). */
  motivo?: string;
  /** Catálogo (`conexao_sem_peca`): peça que faltou, código do motivo e ângulo, para a interface montar o texto no idioma. */
  pecaCatalogo?: PecaDoCatalogo;
  motivoCatalogo?: CodigoMotivoPeca;
  anguloCatalogo?: number;
}

/** Ligação de MEP com `propriedades.tampao` diferente de zero está fechada de propósito: não é ligação aberta. */
const CHAVE_TAMPAO = 'tampao';

/** Verdadeiro se a ligação resolvida declara tampão (fechamento intencional). */
function tampaoDeclarado(lig: LigacaoNoMundo): boolean {
  return (lig.propriedades[CHAVE_TAMPAO] ?? 0) !== 0;
}

/**
 * Verdadeiro se esta ponta é a que confere a conexão. Cada conexão é checada uma vez, pela ponta de chave menor
 * (`id` da instância + quebra + `id` da ligação), para não repetir o mesmo diagnóstico nos dois lados.
 */
function ehPontaCanonica(idA: Id, ligA: string, idB: Id, ligB: string): boolean {
  return `${idA}\n${ligA}` < `${idB}\n${ligB}`;
}

/** Tolerância (mm) para considerar dois DN iguais (mesma folga da troca de bitola). */
const TOLERANCIA_DN_MM = 0.5;

const ehTubo = (c: Component, p: Project): boolean => {
  const categoria = p.componentFamilies?.[c.familyId]?.categoria;
  return categoria === 'tubulacao' || categoria === 'eletroduto';
};

/** Redução (DN e DN2): cada ponta tem o seu diâmetro, então o nominal não serve para conferir a porta ligada. */
const temDoisDiametros = (c: Component, p: Project): boolean => p.componentFamilies?.[c.familyId]?.parametros.some((q) => q.id === 'DN2') === true;

/** DN (mm) que o tipo selecionado da instância declara; `null` sem tipo ou sem `DN` no tipo. */
function dnDoTipoSelecionado(p: Project, c: Component): number | null {
  const familia = p.componentFamilies?.[c.familyId];
  if (!familia || c.typeId === null) return null;
  const dn = familia.tipos.find((t) => t.id === c.typeId)?.valores.DN;
  return typeof dn === 'number' ? dn : null;
}

/**
 * DN (mm) nominal da porta do componente `outro` que participa da conexão. Para tubo/eletroduto vale o DN da instância (o
 * diâmetro da ligação é o externo, que difere do nominal em algumas séries); para peça de conexão o DN é ambíguo (redução tem
 * DN e DN2), então fica de fora; para aparelho/caixa/terminal vale o diâmetro resolvido da porta.
 */
function dnDaPortaConectada(p: Project, outro: Component, ligacao: LigacaoNoMundo): number | null {
  if (temDoisDiametros(outro, p)) return null;
  if (ehTubo(outro, p)) return dnDaInstancia(p, outro);
  // Peça de conexão pode ter DN e DN2 (redução); comparar um único nominal daria falso positivo.
  if (p.componentFamilies?.[outro.familyId]?.categoria === 'conexao_tubo' || categoriaDaFamilia(outro.familyId) !== null) return null;
  // Porta com diâmetro literal (entrada de ralo ou caixa): vale a medida da porta, não o DN da instância.
  const texto = p.componentFamilies?.[outro.familyId]?.ligacoes?.find((l) => l.id === ligacao.id)?.diametro?.trim();
  const literal = texto ? Number(texto) : NaN;
  if (Number.isFinite(literal) && literal > 0) return literal;
  return dnDaInstancia(p, outro) ?? Math.round(ligacao.diametro * 1000);
}

/** Diagnóstico de DN incoerente: tipo selecionado x valor próprio da instância, e tubo x porta ligada. */
function diagnosticarDnIncoerente(p: Project, c: Component, noMundo: Map<Id, LigacaoNoMundo[]>, out: Diagnostico[]): void {
  if (!ehTubo(c, p)) return;
  const proprio = c.values?.DN;
  const tipo = dnDoTipoSelecionado(p, c);
  if (typeof proprio === 'number' && tipo !== null && Math.abs(proprio - tipo) > TOLERANCIA_DN_MM) {
    out.push({ codigo: 'dn_incoerente', elementId: c.id, valor: proprio, limite: tipo });
  }
  const dnTubo = dnDaInstancia(p, c);
  if (dnTubo === null || temDoisDiametros(c, p)) return;
  for (const lig of noMundo.get(c.id) ?? []) {
    const cx = c.ligacoes?.[lig.id];
    if (!cx) continue;
    const outro = p.elements[cx.componenteId];
    if (outro?.kind !== 'component') continue;
    if (!ehPontaCanonica(c.id, lig.id, outro.id, cx.ligacaoId)) continue;
    const alvo = noMundo.get(outro.id)?.find((l) => l.id === cx.ligacaoId);
    if (!alvo) continue;
    const dnPorta = dnDaPortaConectada(p, outro, alvo);
    if (dnPorta !== null && Math.abs(dnTubo - dnPorta) > TOLERANCIA_DN_MM) {
      out.push({ codigo: 'dn_incoerente', elementId: c.id, ligacaoId: lig.id, outroId: outro.id, valor: dnTubo, limite: dnPorta });
    }
  }
}

/** Ângulo próprio de uma peça de conexão, para o catálogo (curva/junção); `undefined` nas demais. */
function anguloDaCategoria(categoria: string): number | undefined {
  if (categoria === 'curva90' || categoria === 'te') return 90;
  if (categoria === 'curva45' || categoria === 'juncao45') return 45;
  return undefined;
}

/**
 * Catálogo (ficha catálogo): peça de conexão gravada que a série não vende (bitola, par de redução ou ângulo). Não inventa nada:
 * só aponta a peça e o motivo, para o painel explicar em vez de dizer "conexão inválida".
 */
function diagnosticarCatalogo(p: Project, c: Component, out: Diagnostico[]): void {
  const cat = categoriaDaFamilia(c.familyId);
  if (!cat?.tipo) return;
  const catalogo = catalogoDaSerie(cat.tipo.regras.tubo);
  if (!catalogo) return;
  const dn = c.values?.DN;
  if (typeof dn !== 'number') return; // família de bitola composta (código) não traz o DN numérico
  const dn2 = c.values?.DN2;
  const dns = cat.categoria === 'reducao' && typeof dn2 === 'number' ? [dn, dn2] : [dn];
  const r = avaliarPecaNoCatalogo(catalogo, cat.categoria, dns, anguloDaCategoria(cat.categoria));
  if (r.status === 'sem_peca') {
    out.push({
      codigo: 'conexao_sem_peca',
      elementId: c.id,
      pecaCatalogo: cat.categoria,
      motivoCatalogo: r.motivo.codigo,
      ...(r.motivo.dn === undefined ? {} : { valor: r.motivo.dn }),
      ...(r.motivo.dn2 === undefined ? {} : { limite: r.motivo.dn2 }),
      ...(r.motivo.angulo === undefined ? {} : { anguloCatalogo: r.motivo.angulo }),
    });
    return;
  }
  // A peça grava uma família cuja própria lista de medidas não tem o DN pedido (arquivo antigo): avisa, sem inventar medida.
  const fam = p.componentFamilies?.[c.familyId];
  if (!fam) return;
  const faltaDn = !familiaAceitaDn(fam, dn, 'DN');
  const medida2 = typeof dn2 === 'number' ? dn2 : undefined;
  const faltaDn2 = medida2 !== undefined && !familiaAceitaDn(fam, medida2, 'DN2');
  if (!faltaDn && !faltaDn2) return;
  out.push({
    codigo: 'conexao_sem_peca',
    elementId: c.id,
    pecaCatalogo: cat.categoria,
    motivoCatalogo: 'bitola_fora_da_serie',
    valor: faltaDn || medida2 === undefined ? dn : medida2,
    ...(cat.categoria === 'reducao' && medida2 !== undefined ? { limite: medida2 } : {}),
  });
}

/**
 * Ligações desta instância: as abertas sem tampão são sempre apontadas; as conexões só são comparadas (afastamento e
 * compatibilidade) quando a conexão da instância é íntegra (`integra`), porque com ela quebrada não há par confiável.
 */
function diagnosticarConexoes(p: Project, c: Component, noMundo: Map<Id, LigacaoNoMundo[]>, integra: boolean, out: Diagnostico[]): void {
  for (const lig of noMundo.get(c.id) ?? []) {
    const cx = c.ligacoes?.[lig.id];
    if (!cx) {
      if (!tampaoDeclarado(lig)) out.push({ codigo: 'ligacao_aberta', elementId: c.id, ligacaoId: lig.id });
      continue;
    }
    if (!integra) continue;
    const outro = p.elements[cx.componenteId];
    if (outro?.kind !== 'component' || !ehPontaCanonica(c.id, lig.id, outro.id, cx.ligacaoId)) continue;
    const alvo = noMundo.get(outro.id)?.find((l) => l.id === cx.ligacaoId);
    if (!alvo) continue;
    const afastamento = afastamentoDoPar(lig, alvo);
    if (afastamento > AFASTAMENTO_MAXIMO_CONEXAO) {
      out.push({ codigo: 'conexao_afastada', elementId: c.id, ligacaoId: lig.id, outroId: outro.id, valor: afastamento * 1000 });
    }
    const compat = ligacoesCompativeis(lig, alvo);
    if (!compat.ok) out.push({ codigo: 'incompativel', elementId: c.id, ligacaoId: lig.id, outroId: outro.id, motivo: compat.motivo });
    const colada = conexaoColada(c, outro);
    if (colada !== null) out.push({ codigo: 'conexoes_coladas', elementId: c.id, ligacaoId: lig.id, outroId: outro.id, valor: colada });
  }
}

/**
 * Ficha F1: as duas instâncias são conexões de tubulação (peça de alguma regra de tipo) ligadas uma na outra sem tubo entre elas, e o
 * par de categorias não está em `paresDiretos` do tipo. Devolve o tubo mínimo (mm) que falta; `null` se está tudo bem.
 */
export function conexaoColada(a: Component, b: Component): number | null {
  const ca = categoriaDaFamilia(a.familyId);
  const cb = categoriaDaFamilia(b.familyId);
  if (!ca || !cb) return null;
  const tipo = ca.tipo ?? cb.tipo;
  return parDiretoPermitido(tipo, ca.categoria, cb.categoria) ? null : trechoMinimoDe(tipo);
}

/** Declividade de um trecho de dois pontos (% = |Δz| / distância horizontal). Vertical ou muito curto: sem valor. */
function declividadePercentual(a: LigacaoNoMundo, b: LigacaoNoMundo): number | null {
  const dh = Math.hypot(b.posicaoMundo[0] - a.posicaoMundo[0], b.posicaoMundo[1] - a.posicaoMundo[1]);
  if (dh < 1e-9) return null;
  return (Math.abs(b.posicaoMundo[2] - a.posicaoMundo[2]) / dh) * 100;
}

/** Folga (mm) ao comparar o diâmetro da ligação com `dnMaxMm` quando a instância não tem o parâmetro `DN` (CONFERIR). */
const FOLGA_DN_MM = 2;

/**
 * Verdadeiro se o trecho passa do DN máximo da faixa. Compara o DN NOMINAL da instância (parâmetro `DN`); o diâmetro da
 * ligação é o externo (ex.: DN 100 de catálogo = 101,6 mm), que estouraria `dnMaxMm: 100` e tiraria o trecho da conferência.
 * Sem `DN` na família, cai no diâmetro da ligação com folga de `FOLGA_DN_MM`.
 */
function dnAcimaDoLimite(p: Project, c: Component, lig: LigacaoNoMundo, limite: LimiteDeclividade): boolean {
  const dn = dnDaInstancia(p, c);
  return dn !== null ? dn > limite.dnMaxMm : lig.diametro * 1000 > limite.dnMaxMm + FOLGA_DN_MM;
}

/** Trecho com duas pontas do mesmo domínio que tem limite de declividade: confere a faixa. */
function diagnosticarInclinacao(p: Project, c: Component, noMundo: Map<Id, LigacaoNoMundo[]>, out: Diagnostico[]): void {
  const ligs = noMundo.get(c.id) ?? [];
  if (ligs.length !== 2) return;
  // Redução excêntrica (ficha B6b): o desnível entre as bocas é o deslocamento de eixo do catálogo (Dx), não declividade de trecho.
  if (categoriaDaFamilia(c.familyId)?.categoria === 'reducao') return;
  const [a, b] = ligs;
  if (!a || !b || a.dominio !== b.dominio || a.secao !== 'redonda') return;
  const limite = LIMITES_DECLIVIDADE[a.dominio];
  if (!limite || dnAcimaDoLimite(p, c, a, limite)) return;
  const pct = declividadePercentual(a, b);
  if (pct === null) return;
  // Folga de arredondamento: 1 % exato calculado em ponto flutuante pode sair 0,9999999999999996 e não é "fora da faixa".
  const FOLGA_PCT = 1e-9;
  if (pct < limite.minPercentual - FOLGA_PCT || pct > limite.maxPercentual + FOLGA_PCT) out.push({ codigo: 'inclinacao_fora_limite', elementId: c.id, valor: pct });
}

/** Componentes conexos das instâncias pelas conexões gravadas (só as que apontam para instâncias existentes). */
function gruposConectados(p: Project, instancias: Component[]): Component[][] {
  const vistos = new Set<Id>();
  const grupos: Component[][] = [];
  for (const inicio of instancias) {
    if (vistos.has(inicio.id)) continue;
    vistos.add(inicio.id);
    const grupo: Component[] = [];
    const pilha: Component[] = [inicio];
    for (let atual = pilha.pop(); atual; atual = pilha.pop()) {
      grupo.push(atual);
      for (const cx of Object.values(atual.ligacoes ?? {})) {
        const outro = p.elements[cx.componenteId];
        if (outro?.kind === 'component' && !vistos.has(outro.id)) {
          vistos.add(outro.id);
          pilha.push(outro);
        }
      }
    }
    grupos.push(grupo);
  }
  return grupos;
}

/**
 * Rede sem saída: um grupo conectado de pelo menos duas instâncias em que nenhuma ligação tem fluxo de saída (`saida` ou
 * `ambos`). Uma conexão válida sempre tem uma ponta de saída, então este código aparece sobretudo com conexões incompatíveis.
 */
function diagnosticarRedes(p: Project, instancias: Component[], noMundo: Map<Id, LigacaoNoMundo[]>, out: Diagnostico[]): void {
  for (const grupo of gruposConectados(p, instancias)) {
    if (grupo.length < 2) continue;
    const temSaida = grupo.some((c) => (noMundo.get(c.id) ?? []).some((l) => l.fluxo !== 'entrada'));
    if (temSaida) continue;
    // Id menor do grupo: ponto estável para a interface selecionar.
    const primeiro = grupo.map((c) => c.id).sort()[0];
    if (primeiro !== undefined) out.push({ codigo: 'rede_sem_saida', elementId: primeiro, valor: grupo.length });
  }
}

/**
 * Diagnóstico da rede MEP do projeto (ficha C7): ligações abertas sem tampão, conexões invalidas, conexões que se afastaram
 * (> 5 mm), incompatibilidade de domínio, seção, bitola, direção ou fluxo, trecho de esgoto com declividade fora da faixa e
 * rede sem saída e trecho de eletroduto com curvas demais entre caixas. Lista vazia = rede sem avisos.
 */
export function diagnosticarRede(p: Project): Diagnostico[] {
  const g = geracaoDosTiposDeTubulacao();
  const guardado = DIAGNOSTICO_POR_PROJETO.get(p);
  if (guardado && guardado.geracao === g) return guardado.lista;
  usarEdicoesDoProjeto(p); // as edições dos tipos (ficha M30) valem para o alinhamento da redução; o projeto novo já tem chave nova no cache
  const lista = diagnosticarRedeSemMemoria(p);
  DIAGNOSTICO_POR_PROJETO.set(p, { geracao: g, lista });
  return lista;
}

interface EntradaComponenteRede {
  contexto: ContextoDoProjeto;
  alvos: ReadonlyArray<readonly [Id, Component | undefined]>;
  diagnosticos: readonly Diagnostico[];
}

interface LigacoesDoComponente {
  contexto: ContextoDoProjeto;
  ligacoes: LigacaoNoMundo[];
}

/**
 * Resultado por objeto de projeto (imutável: cada edição troca o objeto e invalida sozinha). Quem confere uma correção (`conferirCorrecao`),
 * a árvore de sistemas e o painel Verificar rede pedem o diagnóstico do MESMO projeto várias vezes (uma por aviso): era o diagnóstico
 * inteiro de novo a cada vez. Quem recebe a lista não a altera.
 */
const DIAGNOSTICO_POR_PROJETO = new WeakMap<Project, { geracao: number; lista: Diagnostico[] }>();
const DIAGNOSTICO_POR_COMPONENTE = new WeakMap<Component, EntradaComponenteRede>();
const LIGACOES_POR_COMPONENTE = new WeakMap<Component, LigacoesDoComponente>();
const estatisticas = { projetos: 0, componentes: 0 };

/** Contadores de medição e testes: diagnósticos de projeto inteiro e de componentes recalculados desde o último reinício. */
export function estatisticasDiagnosticoRede(): { projetos: number; componentes: number } {
  return { ...estatisticas };
}

export function reiniciarEstatisticasDiagnosticoRede(): void {
  estatisticas.projetos = 0;
  estatisticas.componentes = 0;
}

function ligacoesDoComponente(p: Project, c: Component, contexto: ContextoDoProjeto): LigacaoNoMundo[] {
  const guardada = LIGACOES_POR_COMPONENTE.get(c);
  if (guardada && guardada.contexto === contexto) return guardada.ligacoes;
  const ligacoes = ligacoesDoComponenteNoMundo(resolverComponente(p, c), c);
  LIGACOES_POR_COMPONENTE.set(c, { contexto, ligacoes });
  return ligacoes;
}

function alvosDoComponente(p: Project, c: Component): Array<readonly [Id, Component | undefined]> {
  const ids = new Set<Id>();
  for (const cx of Object.values(c.ligacoes ?? {})) ids.add(cx.componenteId);
  return [...ids].map((id) => {
    const outro = p.elements[id];
    return [id, outro?.kind === 'component' ? outro : undefined] as const;
  });
}

function entradaValida(entrada: EntradaComponenteRede | undefined, p: Project, contexto: ContextoDoProjeto): entrada is EntradaComponenteRede {
  if (!entrada || entrada.contexto !== contexto) return false;
  for (const [id, alvo] of entrada.alvos) {
    const atual = p.elements[id];
    if ((atual?.kind === 'component' ? atual : undefined) !== alvo) return false;
  }
  return true;
}

function diagnosticarDoComponente(p: Project, c: Component, noMundo: Map<Id, LigacaoNoMundo[]>): Diagnostico[] {
  const out: Diagnostico[] = [];
  const invalida = conexoesIssue(p, c);
  if (invalida) out.push({ codigo: 'conexao_invalida', elementId: c.id, motivo: invalida });
  diagnosticarConexoes(p, c, noMundo, invalida === null, out);
  diagnosticarInclinacao(p, c, noMundo, out);
  diagnosticarDnIncoerente(p, c, noMundo, out);
  diagnosticarCatalogo(p, c, out);
  return out;
}

function diagnosticarRedeSemMemoria(p: Project): Diagnostico[] {
  const contexto = contextoDoProjeto(p);
  const instancias = Object.values(p.elements).filter((e): e is Component => e.kind === 'component');
  const noMundo = new Map<Id, LigacaoNoMundo[]>();
  for (const c of instancias) noMundo.set(c.id, ligacoesDoComponente(p, c, contexto));
  const out: Diagnostico[] = [];
  for (const c of instancias) {
    const guardada = DIAGNOSTICO_POR_COMPONENTE.get(c);
    if (entradaValida(guardada, p, contexto)) {
      for (const d of guardada.diagnosticos) out.push(d);
      continue;
    }
    const diagnosticos = diagnosticarDoComponente(p, c, noMundo);
    DIAGNOSTICO_POR_COMPONENTE.set(c, { contexto, alvos: alvosDoComponente(p, c), diagnosticos });
    estatisticas.componentes++;
    for (const d of diagnosticos) out.push(d);
  }
  // Encontros de tubo abertos que o catálogo da série não resolve (peça que falta), com o motivo estruturado.
  for (const no of nosSemPeca(p)) {
    const primeiro = no.elementos[0];
    if (primeiro === undefined) continue;
    out.push({
      codigo: 'conexao_sem_peca',
      elementId: primeiro,
      ligacaoId: no.ligacoes[0],
      ...(no.elementos[1] === undefined ? {} : { outroId: no.elementos[1] }),
      pecaCatalogo: no.motivo.peca,
      motivoCatalogo: no.motivo.codigo,
      ...(no.motivo.dn === undefined ? {} : { valor: no.motivo.dn }),
      ...(no.motivo.dn2 === undefined ? {} : { limite: no.motivo.dn2 }),
      ...(no.motivo.angulo === undefined ? {} : { anguloCatalogo: no.motivo.angulo }),
    });
  }
  diagnosticarRedes(p, instancias, noMundo, out);
  // Eletroduto: trecho entre caixas com mais curvas que o limite (provisório, CONFERIR em `curvasEntreCaixas.ts`).
  for (const t of trechosAcimaDoLimite(p)) {
    const primeiro = t.componentes[0];
    if (primeiro !== undefined) out.push({ codigo: 'curvas_entre_caixas', elementId: primeiro, valor: t.curvas });
  }
  // Corrugado: canto fechado demais para o raio mínimo (ficha F2).
  for (const c of curvaturasFechadas(p)) out.push({ codigo: 'curvatura_fechada', elementId: c.elementId, valor: c.necessario, limite: c.disponivel });
  out.push(...cruzamentosComEstrutura(p, instancias, noMundo));
  // Elétrica: circuitos, pontos e quadros (só traçado).
  out.push(...diagnosticarEletrica(p));
  estatisticas.projetos++;
  return out;
}
