import { aparelhoDaFamilia, dominioDaFamiliaDeTubo, ligacoesDoComponenteNoMundo, normalizarNomeHidraulico, resolverComponente } from '@hestia/engine';
import { isComponent, ProjectStore, type Command, type Component, type Familia, type Id, type Project } from '@hestia/model';
import { planejarLigacao, type AlternativaLigacao, type DestinoLigacao } from './ligarRota.ts';
import { langOf } from './i18n.ts';
import { pickRoomAt } from './roomPick.ts';
import { ligacoesAbertas, type LigacaoAberta } from './tuboApoio.ts';
import { extremosDoTubo, tubosDoDominio } from './tuboGeometria.ts';
import { meioDeTubo, type MeioDeTubo } from './tuboMeio.ts';
import { DOMINIOS_DE_TUBO } from './tuboOrigem.ts';
import { aplicarPlanoTrecho, problemasNovos } from './tuboPegadoresPlano.ts';
import type { ToolEnv } from './types.ts';

/*
 * Ligação em lote (ficha M13): "Ligar todas as portas" e "Ligar à rede" conectam as bocas MEP abertas
 * da seleção (ou de um ambiente) aos tubos/redes compatíveis em uma única transação (1 Ctrl+Z).
 * Usa exclusivamente `planejarLigacao` (M12), sem duplicar rota nem geometria, evitando cruzamentos
 * no mesmo nível/cota e gerando resumo estruturado com id para seleção na interface.
 */

export type EstadoPortaLote = 'ligada' | 'pendente';

export interface ItemResumoLigarTodas {
  componentId: Id;
  nomePeca: string;
  ligacaoId: string;
  dominio: string;
  estado: EstadoPortaLote;
  destino?: string; motivo?: string; sugestao?: string;
}

export interface OpcoesLigarTodas {
  ids?: readonly Id[];
  nivelId?: Id;
  roomId?: Id;
  redeDestinoId?: Id;
  declividade?: number;
}

export interface ResultadoLigarTodas {
  ok: boolean;
  ligadas: number;
  pendentes: number;
  itens: ItemResumoLigarTodas[];
  tempoMs: number;
}

// CONFERIR: valor típico de mercado (conferir)
const DN_PADRAO_MERCADO: Readonly<Record<string, number>> = {
  esgoto: 100, agua_fria: 25, agua_quente: 25,
  eletroduto: 20, incendio: 25,
};

/** Lê DN padrão de `p.notasProjeto` (quando editado no projeto) com fallback documentado. */
export function dnPadraoDoProjeto(p: Project, dominio: string): number {
  const nota = p.notasProjeto?.[`dn.padrao.${dominio}`]?.valor;
  if (typeof nota === 'number' && Number.isFinite(nota) && nota > 0) return nota;
  // CONFERIR: valor típico de mercado (conferir)
  return DN_PADRAO_MERCADO[dominio] ?? 50;
}

function ambienteGravador(store: ProjectStore, base: ToolEnv, comandos: Command[]): ToolEnv {
  return {
    ...base,
    project: () => store.project,
    exec: (c) => {
      store.exec(c);
      comandos.push(c);
    },
    transaction: (_l, fn) => fn(),
    say: () => {},
    done: () => {},
  };
}

const ehConexaoOuTubo = (p: Project, comp: Component): boolean => ['tubulacao', 'eletroduto', 'conexao_tubo'].includes(p.componentFamilies?.[comp.familyId]?.categoria ?? '');

const ehTuboReal = (p: Project, comp: Component): boolean => ['tubulacao', 'eletroduto'].includes(p.componentFamilies?.[comp.familyId]?.categoria ?? '');

/** Nome da família (ou o id, na falta dela) reduzido para casar aparelhos, inclusive famílias do usuário. */
function aparelhoDe(p: Project, c: Component): { id: string | null; nome: string } {
  const nome = p.componentFamilies?.[c.familyId]?.nome ?? c.familyId;
  return { id: aparelhoDaFamilia(c.familyId, nome)?.id ?? null, nome: normalizarNomeHidraulico(`${c.familyId} ${nome}`) };
}

/** Famílias em que o vaso sanitário nunca pode descarregar (ralos e caixas sifonadas são coletores de águas servidas, não de fezes). */
function destinoProibidoParaVaso(p: Project, componentId: Id): boolean {
  const c = p.elements[componentId];
  if (!isComponent(c) || ehConexaoOuTubo(p, c)) return false;
  const a = aparelhoDe(p, c);
  return a.id === 'ralo' || /ralo\b|caixa[ _]sifonada/.test(a.nome);
}

function ehVaso(p: Project, c: Component): boolean {
  const a = aparelhoDe(p, c);
  return a.id === 'vaso' || /bacia sanitaria/.test(a.nome);
}

/** Verdadeiro quando, pela rede já ligada, o esgoto da peça chega a uma ENTRADA de ralo ou caixa sifonada. */
function descarregaEmRalo(p: Project, origemId: Id): boolean {
  const fila: Id[] = [origemId];
  const vistos = new Set<Id>(fila);
  for (let i = 0; i < fila.length; i++) {
    const de = fila[i] as Id;
    const c = p.elements[de];
    if (!isComponent(c)) continue;
    for (const { componenteId } of Object.values(c.ligacoes ?? {})) {
      const viz = p.elements[componenteId];
      if (!isComponent(viz)) continue;
      if (destinoProibidoParaVaso(p, componenteId)) {
        const porEntrada = Object.entries(viz.ligacoes ?? {}).some(([porta, l]) => l.componenteId === de && porta.startsWith('entrada'));
        if (porEntrada) return true;
        continue;
      }
      if (vistos.has(componenteId) || !ehConexaoOuTubo(p, viz)) continue;
      vistos.add(componenteId);
      fila.push(componenteId);
    }
  }
  return false;
}

/** Esgoto é por gravidade: nenhum ponto da rota pode ficar acima da cota da origem. */
function rotaSobe(alt: { fantasmas: ReadonlyArray<{ a: readonly number[]; b: readonly number[] }> }, zOrigem: number): boolean {
  return alt.fantasmas.some((f) => (f.b[2] ?? 0) > zOrigem + 1e-5 || (f.a[2] ?? 0) > zOrigem + 1e-5);
}

const MESMO_Z = 1e-4;

/** Marcador de prumada: a ligação chega ao topo/base mesmo vindo de cota abaixo (o marcador representa o tubo vertical inteiro). */
function destinoEhPrumada(p: Project, dest: DestinoLigacao): boolean {
  if (dest.tipo !== 'porta') return false;
  const c = p.elements[dest.alvo.componentId];
  return isComponent(c) && /^fam_prumada_/.test(c.familyId);
}

/** Portas abertas de um componente (resolve só ele; não obriga a varrer o projeto inteiro). */
function portasAbertasDoComponente(p: Project, c: Component): LigacaoAberta[] {
  if (!p.componentFamilies?.[c.familyId]?.ligacoes?.length) return [];
  const res = resolverComponente(p, c);
  const out: LigacaoAberta[] = [];
  for (const lig of ligacoesDoComponenteNoMundo(res, c)) {
    if (c.ligacoes?.[lig.id] === undefined) out.push({ componentId: c.id, lig });
  }
  return out;
}

const dist2d = (a: readonly number[], b: readonly number[]): number => Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[1] ?? 0) - (b[1] ?? 0));

const segsCruzam2d = (
  a0: readonly number[],
  a1: readonly number[],
  b0: readonly number[],
  b1: readonly number[],
): boolean => {
  const ax = (a1[0] ?? 0) - (a0[0] ?? 0);
  const ay = (a1[1] ?? 0) - (a0[1] ?? 0);
  const bx = (b1[0] ?? 0) - (b0[0] ?? 0);
  const by = (b1[1] ?? 0) - (b0[1] ?? 0);
  const den = ax * by - ay * bx;
  if (Math.abs(den) < 1e-8) return false;
  const cx = (b0[0] ?? 0) - (a0[0] ?? 0);
  const cy = (b0[1] ?? 0) - (a0[1] ?? 0);
  const t = (cx * by - cy * bx) / den;
  const u = (cx * ay - cy * ax) / den;
  return t > 0.05 && t < 0.95 && u > 0.05 && u < 0.95;
};

function cruzaTuboNoMesmoNivel(p: Project, alt: AlternativaLigacao, dominio: string): boolean {
  if (alt.fantasmas.length === 0) return false;
  // Só cruza com tubos do MESMO sistema: água e esgoto (ou outro sistema) cruzam em cotas diferentes sem serem o mesmo nó.
  const tubos = tubosDoDominio(p, dominio);
  for (const f of alt.fantasmas) {
    const zMinF = Math.min(f.a[2], f.b[2]);
    const zMaxF = Math.max(f.a[2], f.b[2]);
    const folga = Math.max(0.03, (f.dn || 50) / 1000);
    for (const tb of tubos) {
      const zMinT = Math.min(tb.ext.a[2], tb.ext.b[2]);
      const zMaxT = Math.max(tb.ext.a[2], tb.ext.b[2]);
      if (zMaxF + folga < zMinT || zMaxT + folga < zMinF) continue;
      if (segsCruzam2d(f.a, f.b, tb.ext.a, tb.ext.b)) return true;
    }
  }
  return false;
}

function ordenarPortas(portas: LigacaoAberta[]): LigacaoAberta[] {
  return [...portas].sort((a, b) => a.lig.dominio.localeCompare(b.lig.dominio) || a.componentId.localeCompare(b.componentId) || a.lig.id.localeCompare(b.lig.id));
}

/**
 * Coletor de esgoto (ralo, caixa sifonada, caixa de gordura/inspeção): tem entrada e saída no mesmo domínio. As
 * entradas recebem os aparelhos; só a saída (fluxo `saida`) vai à rede.
 */
function ehColetorEsgoto(familia: Pick<Familia, 'ligacoes'> | undefined): boolean {
  let entrada = false;
  let saida = false;
  for (const l of familia?.ligacoes ?? []) {
    if (l.dominio !== 'esgoto') continue;
    if (l.fluxo === 'entrada') entrada = true;
    else if (l.fluxo === 'saida') saida = true;
  }
  return entrada && saida;
}

/** Porta de saída canônica do coletor: só ela vai à rede; as demais faces de saída são alternativas e as entradas
 * recebem os aparelhos. */
function portaSaidaDoColetor(familia: Pick<Familia, 'ligacoes'> | undefined): string | null {
  if (!ehColetorEsgoto(familia)) return null;
  const saidas = (familia?.ligacoes ?? []).filter((l) => l.dominio === 'esgoto' && l.fluxo === 'saida');
  return (saidas.find((l) => l.id === 'saida') ?? saidas[0])?.id ?? null;
}

function coletarPortasAlvo(p: Project, opc: OpcoesLigarTodas, levelId: Id): LigacaoAberta[] {
  const idSet = opc.ids && opc.ids.length > 0 ? new Set(opc.ids) : null;
  const todas: LigacaoAberta[] = [];
  if (idSet) {
    // Seleção explícita: resolve só os componentes selecionados; o resto do projeto não é recalculado.
    for (const id of idSet) {
      const c = p.elements[id];
      if (!isComponent(c) || c.levelId !== levelId) continue;
      if (opc.roomId) {
        const sala = pickRoomAt(p, levelId, { x: c.x, y: c.y });
        if (sala !== opc.roomId) continue;
      }
      const saidaColetor = portaSaidaDoColetor(p.componentFamilies?.[c.familyId]);
      for (const l of portasAbertasDoComponente(p, c)) {
        if (!DOMINIOS_DE_TUBO.has(l.lig.dominio)) continue;
        if (saidaColetor !== null && l.lig.dominio === 'esgoto' && l.lig.id !== saidaColetor) continue;
        todas.push(l);
      }
    }
  } else {
    for (const l of ligacoesAbertas(p)) {
      const c = p.elements[l.componentId];
      if (!isComponent(c) || c.levelId !== levelId) continue;
      if (!DOMINIOS_DE_TUBO.has(l.lig.dominio)) continue;
      if (opc.roomId) {
        const sala = pickRoomAt(p, levelId, { x: c.x, y: c.y });
        if (sala !== opc.roomId) continue;
      }
      const saidaColetor = portaSaidaDoColetor(p.componentFamilies?.[c.familyId]);
      if (saidaColetor !== null && l.lig.dominio === 'esgoto' && l.lig.id !== saidaColetor) continue;
      todas.push(l);
    }
  }
  const aparelhos = todas.filter((l) => !ehConexaoOuTubo(p, p.elements[l.componentId] as Component));
  const lista = aparelhos.length > 0 ? aparelhos : todas;
  return ordenarPortas(lista);
}

function destinosParaPorta(
  p: Project,
  orig: LigacaoAberta,
  opc: OpcoesLigarTodas,
  levelId: Id,
  aparelhoIds: ReadonlySet<Id>,
  recusas: string[] = [],
): DestinoLigacao[] {
  const out: DestinoLigacao[] = [];
  const origPos = orig.lig.posicaoMundo;
  const origComp = p.elements[orig.componentId];
  const vaso = isComponent(origComp) && ehVaso(p, origComp);
  const esgoto = orig.lig.dominio === 'esgoto';
  const recusaRalo = 'Vaso sanitário não pode descarregar em ralo sifonado ou caixa sifonada.';
  const recusaSobe = 'Esgoto por gravidade não pode subir até o destino.';
  const aceitos = orig.lig.aceita.filter((d) => DOMINIOS_DE_TUBO.has(d));

  // 1) Destino explícito ("Ligar à rede"): ponta aberta ou meio do tubo indicado.
  if (opc.redeDestinoId && opc.redeDestinoId !== orig.componentId) {
    const compD = p.elements[opc.redeDestinoId];
    if (isComponent(compD) && compD.levelId === levelId) {
      if (vaso && esgoto && destinoProibidoParaVaso(p, compD.id)) {
        recusas.push(recusaRalo);
        return out;
      }
      const meio = extremosDoTubo(p, compD)
        ? meioDeTubo(p, compD.familyId, { x: origPos[0], y: origPos[1] }, origPos[2], 30, 0.15, 30, orig.componentId)
        : null;
      if (meio && meio.c.id === compD.id) out.push({ tipo: 'meio', meio });
      const portasD = portasAbertasDoComponente(p, compD).sort((a, b) => dist2d(origPos, a.lig.posicaoMundo) - dist2d(origPos, b.lig.posicaoMundo));
      for (const pd of portasD) out.push({ tipo: 'porta', alvo: pd });
      return out;
    }
  }

  // 2) Meios e pontas de tubos do MESMO sistema (índice por domínio já memoizado no projeto).
  const raio = 30;
  const margem = 0.15;
  const cands: Array<{ d: number; dz: number; dest: DestinoLigacao }> = [];
  const tubosVistos = new Set<Id>();
  for (const dom of aceitos) {
    for (const { c: e, ext } of tubosDoDominio(p, dom)) {
      if (e.levelId !== levelId || e.id === orig.componentId || tubosVistos.has(e.id)) continue;
      // Confirma que o tubo aceita o domínio da origem (uma família sem tipo próprio pode declarar outro domínio).
      const domTubo = dominioDaFamiliaDeTubo(e.familyId, p) ?? dom;
      if (!aceitos.some((d) => d === domTubo)) continue;
      tubosVistos.add(e.id);
      const [dx, dy, dz] = [ext.b[0] - ext.a[0], ext.b[1] - ext.a[1], ext.b[2] - ext.a[2]];
      const h2 = dx * dx + dy * dy;
      if (h2 >= 1e-12) {
        const t = ((origPos[0] - ext.a[0]) * dx + (origPos[1] - ext.a[1]) * dy) / h2;
        const L = Math.hypot(dx, dy, dz);
        if (t * L >= margem && (1 - t) * L >= margem) {
          const xyz: [number, number, number] = [ext.a[0] + t * dx, ext.a[1] + t * dy, ext.a[2] + t * dz];
          const dPlano = Math.hypot(xyz[0] - origPos[0], xyz[1] - origPos[1]);
          if (dPlano <= raio && Math.abs(xyz[2] - origPos[2]) <= raio) {
            if (esgoto && xyz[2] > origPos[2] + MESMO_Z) {
              if (!recusas.includes(recusaSobe)) recusas.push(recusaSobe);
            } else {
              const meio: MeioDeTubo = { c: e, ext, xyz };
              cands.push({ d: dPlano, dz: Math.abs(xyz[2] - origPos[2]), dest: { tipo: 'meio', meio } });
            }
          }
        }
      }
      // Pontas abertas do tubo, quando perto da origem (evita resolver tubos distantes só para ler a porta).
      const dA = dist2d(origPos, ext.a);
      const dB = dist2d(origPos, ext.b);
      if (dA <= raio || dB <= raio) {
        for (const l of portasAbertasDoComponente(p, e)) {
          if (!aceitos.includes(l.lig.dominio) || !l.lig.aceita.includes(orig.lig.dominio)) continue;
          if (orig.lig.fluxo !== 'ambos' && l.lig.fluxo !== 'ambos' && orig.lig.fluxo === l.lig.fluxo) continue;
          if (aparelhoIds.has(e.id)) {
            const cat = p.componentFamilies?.[e.familyId]?.categoria;
            if (cat === 'loucas' || cat === 'equipamento') continue;
          }
          if (esgoto && l.lig.posicaoMundo[2] > origPos[2] + MESMO_Z) {
            if (!recusas.includes(recusaSobe)) recusas.push(recusaSobe);
            continue;
          }
          cands.push({ d: dist2d(origPos, l.lig.posicaoMundo), dz: 0, dest: { tipo: 'porta', alvo: l } });
        }
      }
    }
  }

  // 3) Pontas abertas / prumadas compatíveis (evita ligar diretamente a outro aparelho se existe rede/prumada).
  for (const e of Object.values(p.elements)) {
    if (!isComponent(e) || e.levelId !== levelId || e.id === orig.componentId) continue;
    if (ehTuboReal(p, e)) continue; // pontas de tubo já entraram pelo índice acima
    const fam = p.componentFamilies?.[e.familyId];
    if (!fam?.ligacoes?.length) continue;
    if (vaso && esgoto && destinoProibidoParaVaso(p, e.id)) {
      if (!recusas.includes(recusaRalo)) recusas.push(recusaRalo);
      continue;
    }
    const temDominioAceito = fam.ligacoes.some((l) => l.quando !== undefined || aceitos.includes(l.dominio));
    if (!temDominioAceito) continue;
    for (const l of portasAbertasDoComponente(p, e)) {
      if (!aceitos.includes(l.lig.dominio) || !l.lig.aceita.includes(orig.lig.dominio)) continue;
      if (orig.lig.fluxo !== 'ambos' && l.lig.fluxo !== 'ambos' && orig.lig.fluxo === l.lig.fluxo) continue;
      if (aparelhoIds.has(e.id)) {
        const cat = p.componentFamilies?.[e.familyId]?.categoria;
        if (cat === 'loucas' || cat === 'equipamento') continue;
      }
      const ehPrumada = /prumada/i.test(e.familyId) || /prumada/i.test(e.mark);
      if (esgoto && l.lig.posicaoMundo[2] > origPos[2] + MESMO_Z && !/^fam_prumada_/.test(e.familyId)) {
        if (!recusas.includes(recusaSobe)) recusas.push(recusaSobe);
        continue;
      }
      const d = dist2d(origPos, l.lig.posicaoMundo) - (ehPrumada ? 0.5 : 0);
      // Prumada no mesmo ponto em planta (base e topo): desempata pela cota, para a origem acima pegar o topo e a origem abaixo, a base.
      cands.push({ d, dz: ehPrumada ? Math.abs(l.lig.posicaoMundo[2] - origPos[2]) : 0, dest: { tipo: 'porta', alvo: l } });
    }
  }

  cands.sort((x, y) => (Math.abs(x.d - y.d) > 1e-6 ? x.d - y.d : x.dz - y.dz));
  for (const item of cands.slice(0, 6)) out.push(item.dest);
  return out;
}

/** Executa a ligação automática em lote de todas as portas MEP abertas da seleção/ambiente em 1 única transação. */
export function ligarTodasAsPortas(env: ToolEnv, opc: OpcoesLigarTodas = {}): ResultadoLigarTodas {
  const t0 = performance.now();
  const antes = env.project();
  const levelId = opc.nivelId ?? env.levelId();
  const portas = coletarPortasAlvo(antes, opc, levelId);
  if (portas.length === 0) {
    return { ok: true, ligadas: 0, pendentes: 0, itens: [], tempoMs: performance.now() - t0 };
  }

  const aparelhoIds = new Set(portas.map((q) => q.componentId));
  let store = new ProjectStore(antes);
  const gravados: Command[] = [];
  const itens: ItemResumoLigarTodas[] = [];
  let ligadas = 0;
  let pendentes = 0;

  for (const origBase of portas) {
    const comp = store.project.elements[origBase.componentId];
    const nomePeca = isComponent(comp)
      ? `${store.project.componentFamilies?.[comp.familyId]?.nome ?? comp.familyId}${comp.mark ? ` (${comp.mark})` : ''}`
      : origBase.componentId;

    // Reconfirma que a porta segue aberta depois das ligações anteriores deste mesmo lote (resolve só esta peça).
    const atualComp = store.project.elements[origBase.componentId];
    const atualOrig = isComponent(atualComp)
      ? portasAbertasDoComponente(store.project, atualComp).find((l) => l.lig.id === origBase.lig.id) ?? null
      : null;
    if (!atualOrig) {
      itens.push({ componentId: origBase.componentId, nomePeca, ligacaoId: origBase.lig.id, dominio: origBase.lig.dominio, estado: 'ligada', destino: 'Ligada em conjunto no lote' });
      ligadas++;
      continue;
    }

    const recusas: string[] = [];
    const candidatos = destinosParaPorta(store.project, atualOrig, opc, levelId, aparelhoIds, recusas);
    if (candidatos.length === 0) {
      const dnSug = dnPadraoDoProjeto(store.project, atualOrig.lig.dominio);
      const motivo = recusas[0] ?? `Nenhuma rede ou prumada compatível (${atualOrig.lig.dominio}, DN ${dnSug} mm) encontrada no pavimento.`;
      const sugestao = recusas.length > 0
        ? 'Sugestão: leve a ligação a um ramal, coletor ou caixa de inspeção em cota adequada.'
        : 'Desenhe um trecho principal ou prumada próxima com o mesmo domínio.';
      itens.push({
        componentId: atualOrig.componentId,
        nomePeca,
        ligacaoId: atualOrig.lig.id,
        dominio: atualOrig.lig.dominio,
        estado: 'pendente',
        motivo,
        sugestao,
      });
      pendentes++;
      continue;
    }

    let concluiu = false;
    let ultimoMotivo = 'Não foi possível encontrar rota sem cruzamento.';
    let ultimaSugestao: string | undefined;
    let motivoRegistrado = false;
    const registrarMotivo = (motivo: string, sugestao?: string): void => {
      if (motivoRegistrado) return;
      ultimoMotivo = motivo;
      ultimaSugestao = sugestao;
      motivoRegistrado = true;
    };

    for (const dest of candidatos) {
      // O lote confere a rede depois de gravar no rascunho: não precisa ensaiar cada uma das rotas aqui. Como as
      // alternativas não passaram pelo ensaio, tenta uma a uma (a curta pode estar afastada e a seguinte servir).
      const alts = planejarLigacao(store.project, atualOrig, dest, opc.declividade === undefined ? { lang: langOf(env), ensaiar: false } : { declividade: opc.declividade, lang: langOf(env), ensaiar: false });
      const semBloq = alts.filter((a) => a.bloqueado === undefined);
      if (semBloq.length === 0) {
        if (alts[0]?.bloqueado) registrarMotivo(alts[0].bloqueado, alts[0].sugestao ?? undefined);
        continue;
      }
      let cruzou = false;
      for (const alt of semBloq) {
        if (atualOrig.lig.dominio === 'esgoto' && !destinoEhPrumada(store.project, dest) && rotaSobe(alt, atualOrig.lig.posicaoMundo[2])) {
          registrarMotivo('Esgoto por gravidade não pode subir até o destino.', 'Sugestão: escolha um ramal ou coletor em cota igual ou mais baixa.');
          continue;
        }
        if (cruzaTuboNoMesmoNivel(store.project, alt, atualOrig.lig.dominio)) {
          cruzou = true;
          continue;
        }
        // Grava no estado de trabalho (que já é um rascunho): se a rota não servir, volta ao projeto da porta e
        // tenta a próxima. Nada disso chega ao projeto do usuário antes da transação única do fim. Sem o ensaio por
        // alternativa, uma recusa pode vir como exceção (ligação entre domínios/sistemas diferentes): ela é tratada
        // como rota inviável, não pode derrubar o lote inteiro.
        const antesDaPorta = store.project;
        const tmpCmds: Command[] = [];
        let res: ReturnType<typeof aplicarPlanoTrecho>;
        try {
          res = aplicarPlanoTrecho(ambienteGravador(store, env, tmpCmds), alt, 'Ligar porta', { ensaiar: false });
        } catch (erro) {
          store = new ProjectStore(antesDaPorta);
          registrarMotivo(erro instanceof Error ? erro.message : String(erro));
          continue;
        }
        if (!res.ok) {
          store = new ProjectStore(antesDaPorta);
          registrarMotivo(res.motivo);
          continue;
        }
        if (problemasNovos(antesDaPorta, store.project).length > 0) {
          store = new ProjectStore(antesDaPorta);
          registrarMotivo('A ligação geraria erro geométrico na rede.');
          continue;
        }
        const origemComp = store.project.elements[atualOrig.componentId];
        if (atualOrig.lig.dominio === 'esgoto' && isComponent(origemComp) && ehVaso(store.project, origemComp)
          && descarregaEmRalo(store.project, atualOrig.componentId)) {
          store = new ProjectStore(antesDaPorta);
          registrarMotivo('Vaso sanitário não pode descarregar em ralo sifonado ou caixa sifonada.', 'Sugestão: leve a ligação a um ramal, coletor ou caixa de inspeção em cota adequada.');
          continue;
        }
        const depoisOrig = store.project.elements[atualOrig.componentId];
        if (!isComponent(depoisOrig) || depoisOrig.ligacoes?.[atualOrig.lig.id] === undefined) {
          store = new ProjectStore(antesDaPorta);
          registrarMotivo('A rota criada não fechou a ligação: a porta ficaria aberta.', 'Sugestão: ajuste a bitola ou desenhe o ramal até a porta.');
          continue;
        }
        gravados.push(...tmpCmds);
        concluiu = true;
        ligadas++;
        itens.push({
          componentId: atualOrig.componentId,
          nomePeca,
          ligacaoId: atualOrig.lig.id,
          dominio: atualOrig.lig.dominio,
          estado: 'ligada',
          destino: alt.rotuloPeca,
        });
        break;
      }
      if (concluiu) break;
      if (cruzou) {
        registrarMotivo('Rota cruzaria um tubo existente no mesmo nível.', 'Ajuste a cota do tubo ou ligue manualmente com a ferramenta Ligar.');
      }
    }

    if (!concluiu) {
      pendentes++;
      itens.push({
        componentId: atualOrig.componentId,
        nomePeca,
        ligacaoId: atualOrig.lig.id,
        dominio: atualOrig.lig.dominio,
        estado: 'pendente',
        motivo: ultimoMotivo,
        ...(ultimaSugestao ? { sugestao: ultimaSugestao } : {}),
      });
    }
  }

  if (gravados.length > 0 && problemasNovos(antes, store.project).length === 0) {
    env.transaction('Ligar todas as portas', () => {
      for (const c of gravados) env.exec(c);
    });
  }

  return { ok: ligadas > 0 || pendentes === 0, ligadas, pendentes, itens, tempoMs: performance.now() - t0 };
}
