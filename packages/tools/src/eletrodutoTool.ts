import { LIMITE_CURVAS_ENTRE_CAIXAS, tipoSemConexoes, trechosAcimaDoLimite, type TrechoEncontro } from '@hestia/engine';
import { familiaDaBiblioteca, isComponent, newId, type Id, type Project } from '@hestia/model';
import { planejarLigacao } from './ligarRota.ts';
import { planejarCadeiaFlexivel, planejarFlexivel } from './eletrodutoFlexivel.ts';
import { pontosParedeCurva } from './tuboEixoHospedeiro.ts';
import { ligacoesAbertas, regrasDoDominio, type ContextoTraco, type LigacaoAberta } from './tuboApoio.ts';
import { detectarAnguloForaDoCatalogo, inserirCaixaNoVertice, type EncontroForaDoCatalogo } from './eletrodutoCaixaVertice.ts';
import type { PontoTubo } from './tuboGeometria.ts';
import { TuboTool, type ConfigTraco, type OpcoesTraco } from './tuboTool.ts';
import { bloqueioDeDerivacao, type Verificacao } from './tuboRota.ts';
import type { PointerInfo, ToolEnv } from './types.ts';

/*
 * Ferramenta Eletroduto (ficha C3): o MESMO motor de traçado do Tubo (`TuboTool`), configurado para o tipo `eletroduto_pvc_rigido`
 * (`engine/componentes/tiposTubulacao.ts`): tubo = eletroduto cortado, curva 90° e luva do fabricante; peça que o catálogo não
 * tem (curva 45°, tê, redução) fica sem regra e o encontro vira aviso. Caixas (`fam_eletrica_caixa*`) são nós: o eletroduto que
 * termina numa entrada compatível liga nela; sem caixa a ponta fica aberta e 'Verificar rede' a lista. O limite de curvas entre caixas
 * só ALERTA (não bloqueia): ver `LIMITE_CURVAS_ENTRE_CAIXAS`, valor provisório a conferir.
 */

/** Eletroduto cortado do fabricante (ponta lisa nas duas pontas), tubo do tipo `eletroduto_pvc_rigido`. */
export const FAMILIA_ELETRODUTO = 'fam_eletrica_tubo_corte';

/** Ajustes que o painel `EletrodutoProperties` edita: DN em mm (20, 25 ou 32 do catálogo), altura (z) em m, declividade em % e modo de cota. */
export const opcoesEletroduto: OpcoesTraco = { dn: 20, z: 0, declividade: 0, modoCota: 'subir_primeiro', familiaId: FAMILIA_ELETRODUTO, embutido: true, mostrarConexoes: false };

/** Famílias reais novas de eletroduto reto (lista do painel do Eletroduto) e auxiliar de reconhecimento. */
export const FAMILIAS_CONDUTOR_REAL = [
  'fam_eletroduto_rigido_pvc_cinza',
  'fam_eletroduto_rigido_pvc_preto',
  'fam_eletroduto_rigido_aco',
  'fam_eletroduto_corrugado_amarelo_real',
  'fam_eletroduto_corrugado_laranja_real',
] as const;
export function ehCondutorReal(id: string): boolean {
  return (FAMILIAS_CONDUTOR_REAL as readonly string[]).includes(id);
}

/** Distância (m) até a qual uma ponta aberta de eletroduto perto de uma entrada aberta de caixa é apontada como "quase ligada". */
const PERTO_DA_CAIXA = 0.02;
interface PontaIndexada {
  indice: number;
  ponta: LigacaoAberta;
}
interface IndiceDePontas {
  porCelula: Map<string, PontaIndexada[]>;
}
const INDICES_DE_PONTAS = new WeakMap<readonly LigacaoAberta[], IndiceDePontas>();

function celulaDaPonta(v: number): number {
  return Math.floor(v / PERTO_DA_CAIXA);
}

function indiceDasPontas(abertas: readonly LigacaoAberta[]): IndiceDePontas {
  const guardado = INDICES_DE_PONTAS.get(abertas);
  if (guardado) return guardado;
  const porCelula = new Map<string, PontaIndexada[]>();
  for (let i = 0; i < abertas.length; i++) {
    const ponta = abertas[i]!;
    const [x, y, z] = ponta.lig.posicaoMundo;
    const chave = `${ponta.lig.dominio}|${celulaDaPonta(x)}|${celulaDaPonta(y)}|${celulaDaPonta(z)}`;
    let lista = porCelula.get(chave);
    if (!lista) {
      lista = [];
      porCelula.set(chave, lista);
    }
    lista.push({ indice: i, ponta });
  }
  const indice: IndiceDePontas = { porCelula };
  INDICES_DE_PONTAS.set(abertas, indice);
  return indice;
}

/** Avisos do projeto já gravado: curvas demais entre caixas e ponta que ficou ao lado de uma entrada de caixa sem ligar (DN que não casa). */
function avisosDoEletroduto(p: Project, ids: Id[]): string[] {
  const idsSet = new Set(ids);
  const avisos = trechosAcimaDoLimite(p)
    .filter((t) => t.componentes.some((c) => idsSet.has(c)))
    .map((t) => `Alerta: ${t.curvas} curvas entre caixas, acima do limite de ${LIMITE_CURVAS_ENTRE_CAIXAS} (valor provisório, CONFERIR contra a norma vigente). Nada foi bloqueado.`);
  const abertas = ligacoesAbertas(p);
  const { porCelula } = indiceDasPontas(abertas);
  for (const a of abertas) {
    if (!idsSet.has(a.componentId) || !isComponent(p.elements[a.componentId])) continue;
    const [ax, ay, az] = a.lig.posicaoMundo;
    const cx = celulaDaPonta(ax);
    const cy = celulaDaPonta(ay);
    const cz = celulaDaPonta(az);
    let caixa: LigacaoAberta | null = null;
    let melhorIndice = Infinity;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const lista = porCelula.get(`${a.lig.dominio}|${cx + dx}|${cy + dy}|${cz + dz}`);
          if (!lista) continue;
          for (const item of lista) {
            if (item.indice >= melhorIndice) continue;
            const b = item.ponta;
            if (idsSet.has(b.componentId)) continue;
            const d = Math.hypot(b.lig.posicaoMundo[0] - ax, b.lig.posicaoMundo[1] - ay, b.lig.posicaoMundo[2] - az);
            if (d <= PERTO_DA_CAIXA) {
              caixa = b;
              melhorIndice = item.indice;
            }
          }
        }
      }
    }
    if (caixa) avisos.push(`A ponta ficou ao lado da entrada da caixa, mas não ligou (bitola ${Math.round(a.lig.diametro * 1000)} mm contra ${Math.round(caixa.lig.diametro * 1000)} mm, ou a entrada não está de frente): ponta aberta.`);
  }
  return avisos;
}

export const CONFIG_ELETRODUTO: ConfigTraco = {
  id: 'eletroduto',
  nome: 'Eletroduto',
  hint: 'Eletroduto: clique o ponto inicial e o final (termine sobre a entrada de uma caixa para ligar; Shift trava no eixo; digite o comprimento e Enter). Esc encerra a cadeia.',
  opcoes: opcoesEletroduto,
  familiaInicial: () => opcoesEletroduto.familiaId ?? FAMILIA_ELETRODUTO,
  luvaEmLinha: true,
  respeitaEntradas: true,
  avisosDepois: avisosDoEletroduto,
};

/**
 * Ferramenta Eletroduto: `TuboTool` com a configuração elétrica. Com o tipo CORRUGADO (sem conexões, ficha F2) cada clique cria um
 * trecho reto ligado ao anterior por ligação flexível, sem peça no canto, com direção e cota livres (planta, corte e 3D) e o raio
 * mínimo de curvatura suave conferido em cada mudança de direção (`eletrodutoFlexivel.ts`); com o rígido segue com conexões.
 */
export class EletrodutoTool extends TuboTool {
  private ultimoEncontroInvalido: EncontroForaDoCatalogo | null = null;
  private propostaPorClique: EncontroForaDoCatalogo | null = null;
  private propostaPublicada: string | null = null;

  constructor(env: ToolEnv, cfg: ConfigTraco = CONFIG_ELETRODUTO) {
    super(env, cfg);
  }

  private publicarProposta(p: EncontroForaDoCatalogo | null): void {
    const chave = p ? `${p.anguloGraus}:${p.motivo}` : null;
    if (chave === this.propostaPublicada) return;
    this.propostaPublicada = chave;
    this.env.setOptions?.({
      propostaCaixaVertice: p ? { anguloGraus: p.anguloGraus, motivo: p.motivo } : undefined,
    });
  }

  private limparPropostas(): void {
    this.ultimoEncontroInvalido = null;
    this.propostaPorClique = null;
    this.publicarProposta(null);
  }

  override start(): void {
    this.limparPropostas();
    super.start();
  }

  override cancel(): void {
    this.limparPropostas();
    super.cancel();
  }

  override move(p: PointerInfo): void {
    this.ultimoEncontroInvalido = null;
    super.move(p);
    this.publicarProposta(this.propostaPorClique ?? this.ultimoEncontroInvalido);
  }

  protected override criar(ctx: ContextoTraco, a: PontoTubo, b: PontoTubo): boolean {
    this.ultimoEncontroInvalido = null;
    const ok = super.criar(ctx, a, b);
    if (ok) {
      this.limparPropostas();
      return true;
    }
    this.propostaPorClique = this.ultimoEncontroInvalido;
    this.publicarProposta(this.propostaPorClique);
    return false;
  }

  override key(tecla: string, shift = false): boolean {
    if (!shift && (tecla === 'c' || tecla === 'C') && (this.propostaPorClique || this.ultimoEncontroInvalido)) {
      return this.aceitarCaixaNoVertice();
    }
    return super.key(tecla, shift);
  }

  /** T2: aceita a proposta de inserir caixa de passagem no vértice quando o eletroduto rígido muda fora de 0°/45°/90°. */
  aceitarCaixaNoVertice(): boolean {
    const proposta = this.propostaPorClique ?? this.ultimoEncontroInvalido;
    const ctx = this.contexto();
    if (!proposta || !ctx) return false;
    const avisos: string[] = [];
    const res = inserirCaixaNoVertice(this.env, ctx, this.opc.dn, proposta, avisos);
    if (!res.ok) return false;
    this.limparPropostas();
    this.bloqueio = null;
    this.items = [];
    this.inicio = res.proximoInicio;
    const extra = avisos.length ? ' ' + avisos.join(' ') : '';
    this.env.say(
      this.inicio?.alvo
        ? 'Caixa de passagem inserida no vértice; siga o traçado a partir dela ou clique o próximo ponto.' + extra
        : 'Caixa de passagem inserida no vértice.' + extra,
    );
    return true;
  }

  protected override verificar(ctx: ContextoTraco, a: PontoTubo, b: PontoTubo, avisos: string[]): Verificacao {
    if (!tipoSemConexoes(ctx.familia.id)) {
      const v = super.verificar(ctx, a, b, avisos);
      if (v.bloqueio) return v;
      const regras = regrasDoDominio(ctx, this.env.project(), this.opc.dn);
      const invalido = detectarAnguloForaDoCatalogo(this.env.project(), ctx, regras, this.opc.dn, v, a, b);
      if (!invalido) return v;
      this.ultimoEncontroInvalido = invalido;
      return {
        bloqueio: {
          motivo: invalido.motivo,
          sugestao: 'Insira uma caixa de passagem no vértice (tecla C ou botão no painel) para mudar de direção.',
          naFala: true,
        },
        pts: v.pts,
        cadeia: v.cadeia,
        dns: v.dns,
      };
    }
    return this.semVolta(this.verificarCorrugado(ctx, a, b), a, b);
  }

  private verificarCorrugado(ctx: ContextoTraco, a: PontoTubo, b: PontoTubo): Verificacao {
    // Corrugado não deriva (ficha F5): clicar no meio de outro trecho bloqueia com o motivo e a sugestão de caixa.
    const sem = bloqueioDeDerivacao(ctx, null, a, b);
    if (sem) return sem;
    const rota = this.rotaDoPlanejador(ctx, a, b);
    if (rota) return planejarCadeiaFlexivel(this.env.project(), ctx.familia, this.opc.dn, this.env.levelId(), rota);
    // Cota pedida no meio do traçado: sobe (ou desce) na prumada e segue na horizontal, como nos demais sistemas.
    if (b.patamar !== undefined) {
      const canto = this.opc.modoCota === 'andar_primeiro' ? b.xyz : a.xyz;
      const meio: PontoTubo = { xyz: [canto[0], canto[1], b.patamar], alvo: null };
      if (Math.abs((this.opc.modoCota === 'andar_primeiro' ? b : a).xyz[2] - b.patamar) > 1e-3) {
        return planejarCadeiaFlexivel(this.env.project(), ctx.familia, this.opc.dn, this.env.levelId(), [a, meio, b]);
      }
    }
    const ptsCurva = pontosParedeCurva(this.env.project(), this.env.levelId(), a, b, true, false, false);
    if (ptsCurva) {
      return planejarCadeiaFlexivel(this.env.project(), ctx.familia, this.opc.dn, this.env.levelId(), ptsCurva);
    }
    return planejarFlexivel(this.env.project(), ctx.familia, this.opc.dn, this.env.levelId(), a, b);
  }

  /**
   * Flexível entre duas portas (caixa, luminária, quadro...): a rota é a do planejador por tipo de tubo (embutido nas paredes e lajes,
   * margeando as faces, atravessando com furo), a mesma do Ligar. Sem rota com mais de um trecho, devolve `null` (segue o trecho reto).
   */
  private rotaDoPlanejador(ctx: ContextoTraco, a: PontoTubo, b: PontoTubo): PontoTubo[] | null {
    if (!a.alvo || !b.alvo || this.opc.embutido === false) return null;
    const p = this.env.project();
    // Só entre duas portas de componentes (caixa, luminária, quadro...): continuar de um trecho já traçado segue o clique a clique.
    const donoDe = (pt: PontoTubo): boolean => { const c = p.elements[pt.alvo!.componentId]; return isComponent(c) && c.familyId !== ctx.familia.id; };
    if (!donoDe(a) || !donoDe(b)) return null;
    // Sem parede no pavimento não há o que embutir nem margear: o trecho livre entre as duas portas continua (direção livre).
    if (!Object.values(p.elements).some((e) => e.kind === 'wall' && e.levelId === this.env.levelId())) return null;
    const abertas = ligacoesAbertas(p);
    const de = abertas.find((l) => l.componentId === a.alvo!.componentId && l.lig.id === a.alvo!.ligacaoId);
    const para = abertas.find((l) => l.componentId === b.alvo!.componentId && l.lig.id === b.alvo!.ligacaoId);
    if (!de || !para) return null;
    // Mesma rota do Ligar: um só planejador por tipo de tubo para qualquer par de pontas.
    const alt = planejarLigacao(p, de, { tipo: 'porta', alvo: para }, { familiaId: ctx.familia.id, ensaiar: false }).find((x) => x.bloqueado === undefined && x.doTubo === true && x.fantasmas.length > 1);
    if (!alt) return null;
    const vs = [alt.fantasmas[0]!.a, ...alt.fantasmas.map((f) => f.b)];
    const pts = vs.map((q): PontoTubo => ({ xyz: [q[0], q[1], q[2]], alvo: null }));
    pts[0] = a;
    pts[pts.length - 1] = b;
    return pts;
  }

  /** Corrugado: a ponta liga DIRETO ao que há no ponto (trecho anterior, caixa ou dispositivo); sem peça, sem recuo. */
  protected override ligarPonta(ctx: ContextoTraco, id: Id, ponta: 'a' | 'b', pt: PontoTubo, novo: TrechoEncontro, avisos: string[]): void {
    if (!tipoSemConexoes(ctx.familia.id)) {
      super.ligarPonta(ctx, id, ponta, pt, novo, avisos);
      this.inserirConexaoDeCaixa(ctx, id, ponta, pt);
      return;
    }
    if (!pt.alvo) return;
    const minha = ponta === 'a' ? ctx.pontas.inicio.id : ctx.pontas.fim.id;
    this.env.exec({ type: 'connectComponents', a: id, ligacaoA: minha, b: pt.alvo.componentId, ligacaoB: pt.alvo.ligacaoId });
    this.inserirConexaoDeCaixa(ctx, id, ponta, pt);
  }

  /**
   * "Mostrar conexões" ligado: no ponto de ligação com caixa ou quadro, a bucha/arruela/conector (família de conector de caixa)
   * aparece como peça no ponto, na orientação do eletroduto. É aditiva e só roda quando a opção está ligada; o padrão é desligado.
   */
  private inserirConexaoDeCaixa(ctx: ContextoTraco, id: Id, ponta: 'a' | 'b', pt: PontoTubo): void {
    if (this.opc.mostrarConexoes !== true || !pt.alvo) return;
    const p = this.env.project();
    const alvo = p.elements[pt.alvo.componentId];
    const famAlvo = isComponent(alvo) ? p.componentFamilies?.[alvo.familyId] : undefined;
    const ehCaixa = famAlvo !== undefined && (famAlvo.categoria === 'dispositivo_eletrico' || famAlvo.id.startsWith('fam_quadro'));
    const c = p.elements[id];
    const minha = ponta === 'a' ? ctx.pontas.inicio.id : ctx.pontas.fim.id;
    if (!ehCaixa || !isComponent(c) || c.ligacoes?.[minha]?.componenteId !== pt.alvo.componentId) return;
    const famId = 'fam_eletroduto_conector_caixa';
    if (!p.componentFamilies?.[famId]) {
      const fam = familiaDaBiblioteca(famId);
      if (!fam) return;
      this.env.exec({ type: 'upsertFamily', family: structuredClone(fam) });
    }
    this.env.exec({
      type: 'addComponent',
      component: {
        id: newId('cm'),
        kind: 'component',
        familyId: famId,
        typeId: null,
        levelId: this.env.levelId(),
        x: pt.xyz[0],
        y: pt.xyz[1],
        z: pt.xyz[2],
        rotation: c.rotation,
        inclinacao: c.inclinacao,
        mirrored: false,
        values: {},
        mark: '',
      },
    });
  }
}
