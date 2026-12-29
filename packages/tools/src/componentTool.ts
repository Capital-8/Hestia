import { comandosDoKit, cotaDaCaixaNaLaje, encaixarComponenteEletrico, origemDaPecaCentradaNoPonto, planejarCaixaDeTeto, planejarKit, resolverComponente, retangulosDoKit, type PlanoKit } from '@hestia/engine';
import type { Vec2 } from '@hestia/geom';
import { KITS, inclinacaoNoTeto, levelElevation, newId, poseDaPecaHospedada, zInicialNoNivel, type Component, type Familia, type Id, type Kit } from '@hestia/model';
import { ToolBase } from './base.ts';
import { pegadaPreviewItems } from './componentGhost.ts';
import { hospedeiroDaPecaNoPonto } from './hospedagemInsercao.ts';
import { ajustarLampadaAoSoqueteDetalhado } from './encaixeSoquete.ts';
import { ServicoSnap3D, type ResultadoSnap3D } from './servicoSnap3d.ts';
import { pontoDaVista } from './planoVista.ts';
import { quadroAtivo } from './tuboCorteHelper.ts';
import { pickRoomAt } from './roomPick.ts';
import {
  alternarEixo3D,
  decomporParaComponente,
  estadoGiroInicial,
  girarEmZ,
  girarEspaco3D,
  previa3dDoComponente,
  previaCorteDoComponente,
  rotuloDoEixo,
} from './rotacaoTresEixos.ts';
import type { PointerInfo, SegmentoPrevia3D } from './types.ts';

/**
 * Aplicador do kit registrado pela interface (ficha M45): aplica em UMA transação do projeto com o "Ligar à rede" já resolvido pelo
 * diálogo. Devolve os ids criados, ou `null` quando não aplicou. Sem registro (testes e uso sem paleta), a ferramenta grava os
 * comandos do plano direto pelo ambiente da ferramenta.
 */
export type AplicadorDeKit = (kit: Kit, ambienteId: Id, giros: number, ligar: boolean) => readonly Id[] | null;
let aplicadorDeKit: AplicadorDeKit | null = null;

/** A interface registra aqui o aplicador do kit; `null` tira. */
export function definirAplicadorDeKit(f: AplicadorDeKit | null): void {
  aplicadorDeKit = f;
}

/**
 * Ferramenta Componente (Revit: Place Component): a família e o tipo vêm das opções; o fantasma da pegada segue o
 * cursor e o clique insere uma instância no nível ativo. Fica ativa para colocar várias; R gira 90° (Shift+R −90°),
 * M espelha e Esc sai. Sem família escolhida (ou fora do projeto) nada é inserido.
 */
export class ComponentTool extends ToolBase {
  readonly id = 'component';
  readonly label = 'Componente';
  readonly hint = 'Componente: escolha a família, clique para inserir. R gira 90°, Shift+R −90°, M espelha. Esc sai.';
  readonly pick3d = true;
  readonly hover3d = true;
  private giro3d = estadoGiroInicial();
  private mirrored = false;
  private lastPointer: PointerInfo | null = null;
  /** Aviso da última prévia/inserção de lâmpada quando o soquete próximo é de outro tipo (ex.: GU10). */
  private avisoSoquete: string | null = null;
  private ultimo3d: [number, number, number] | null = null;
  /** Snaps/inferência 3D compartilhados com o traçado MEP (extremidade, meio, interseção, face). */
  private readonly snap3d = new ServicoSnap3D();
  private segs3d: SegmentoPrevia3D[] = [];

  preview3d(): SegmentoPrevia3D[] {
    return this.segs3d.length > 0 ? this.segs3d : (this.ultimo3d ? [{ a: this.ultimo3d, b: this.ultimo3d, point: this.ultimo3d }] : []);
  }

  /** Modo kit (ficha M45): quartos de volta da prévia, ambiente sob o cursor e último plano (puro) calculado. */
  private kitGiros = 0;
  private kitRoomId: Id | null = null;
  private kitPlano: PlanoKit | null = null;

  protected reset(): void {
    this.items = [];
    this.inf = null;
    this.lastPointer = null;
    this.avisoSoquete = null;
    this.giro3d = estadoGiroInicial();
    this.mirrored = false;
    this.ultimo3d = null;
    this.segs3d = [];
    this.kitGiros = this.env.options().kitGiros ?? 0;
    this.kitRoomId = null;
    this.kitPlano = null;
  }

  protected busy(): boolean {
    return false;
  }

  override start(): void {
    super.start();
    if (this.kitAtivo()) this.env.say(this.t('tl_hint_kit_ambiente'));
    else this.avisoDaFamilia();
  }

  /** O kit escolhido nas opções (ficha M45), ou `null` no componente comum. */
  private kit(): Kit | null {
    const id = this.env.options().kitAmbienteId;
    return id ? KITS.find((k) => k.id === id) ?? null : null;
  }

  private kitAtivo(): boolean {
    return Boolean(this.env.options().kitAmbienteId);
  }

  /** Família do projeto escolhida nas opções, ou null (com a mensagem correspondente na barra de status). */
  private familia(): Familia | null {
    const id = this.env.options().componentFamilyId;
    if (!id) {
      this.env.say('mov_aviso_sem_familia');
      return null;
    }
    const familia = this.env.project().componentFamilies?.[id];
    if (!familia) {
      this.env.say('mov_familia_nao_encontrada_projeto');
      return null;
    }
    return familia;
  }

  /** Aviso de abertura sem mexer na prévia (a família pode ser escolhida depois, na barra de opções). */
  private avisoDaFamilia(): void {
    const id = this.env.options().componentFamilyId;
    if (!id) this.env.say('mov_aviso_sem_familia');
    else if (!this.env.project().componentFamilies?.[id]) this.env.say('mov_familia_nao_encontrada_projeto');
  }

  /**
   * Instância de prévia (id fixo) ou a que será inserida, na posição e com a rotação/espelho correntes. Luminária de
   * teto nasce presa ao forro do nível (`zInicialNoNivel`); piso, parede e móveis continuam em z = 0.
   */
  private draft(familia: Familia, at: Vec2, id: string, zRelOverride?: number, levelId: Id = this.env.levelId()): Component {
    const ori = decomporParaComponente(this.giro3d.matriz);
    const inclinacaoTeto = inclinacaoNoTeto(familia);
    const ov = this.env.options().insercaoComponente;
    const base: Component = {
      id,
      kind: 'component',
      familyId: familia.id,
      typeId: this.env.options().componentTypeId ?? null,
      levelId,
      x: at.x,
      y: at.y,
      z: ov?.cota ?? zRelOverride ?? 0,
      rotation: ov?.rotacao ?? ori.rotation,
      ...(ori.inclinacao ? { inclinacao: ori.inclinacao } : inclinacaoTeto ? { inclinacao: inclinacaoTeto } : {}),
      mirrored: ov?.espelhado ?? this.mirrored,
      values: ov?.valores ? { ...ov.valores } : undefined,
      mark: ov?.marca ?? '',
      order: 0,
      ...(familia.caixaEmbutida !== undefined ? { caixaEmbutida: true } : {}),
    };
    // Peça com origem no centro nasce centrada no ponto clicado (a geometria e a pose gravada de projetos antigos não mudam).
    const centrada = origemDaPecaCentradaNoPonto(this.env.project(), familia, base, at);
    const baseCentrada = centrada.x === at.x && centrada.y === at.y ? base : { ...base, x: centrada.x, y: centrada.y };
    if (zRelOverride !== undefined) return this.encaixarNoEletrico(familia, this.encaixarNoSoquete(familia, this.comHospedeiro(familia, baseCentrada)));
    // Caixa de teto com laje de concreto acima vai na laje; o resto segue o forro do nível.
    const z = ov?.cota ?? cotaDaCaixaNaLaje(this.env.project(), familia, baseCentrada.levelId, at)?.z
      ?? zInicialNoNivel(this.env.project(), familia, baseCentrada.levelId, resolverComponente(this.env.project(), baseCentrada).env);
    return this.encaixarNoEletrico(familia, this.encaixarNoSoquete(familia, this.comHospedeiro(familia, z === null ? baseCentrada : { ...baseCentrada, z })));
  }

  /** Caixa/peça elétrica sobre a contraparte na mesma parede: mesmo centro, altura e orientação (ficha elet-caixa-encaixe). */
  private encaixarNoEletrico(familia: Familia, c: Component): Component {
    if (familia.hospedagem !== 'parede') return c;
    return encaixarComponenteEletrico(this.env.project(), c, familia).componente;
  }

  /** Lâmpada avulsa: encaixa no soquete compatível próximo; avisa o tipo exigido ou que ficou fora de soquete. */
  private encaixarNoSoquete(familia: Familia, c: Component): Component {
    const r = ajustarLampadaAoSoqueteDetalhado(this.env.project(), familia, c, { levelId: c.levelId });
    this.avisoSoquete = r.situacao === 'soquete_incompativel' && r.tipoNecessario !== undefined
      ? this.t('tl_msg_soquete_incompativel', { tipo: r.tipoNecessario })
      : r.situacao === 'solta'
        ? this.t('tl_msg_lampada_fora_soquete')
        : null;
    return r.componente;
  }

  /** Mostra na barra de status o aviso da última lâmpada avaliada (soquete de outro tipo), quando houver. */
  private avisarSoquete(): void {
    if (this.avisoSoquete !== null) this.env.say(this.avisoSoquete);
  }

  /** Peça de parede/teto nasce ligada ao hospedeiro sob o ponto (0.2.9); sem hospedeiro, segue solta. */
  private comHospedeiro(familia: Familia, base: Component): Component {
    const h = hospedeiroDaPecaNoPonto(this.env.project(), base.levelId, familia, base);
    if (!h) return base;
    const comHost = { ...base, hospedeiro: h };
    const pose = poseDaPecaHospedada(this.env.project(), comHost);
    if (!pose) return comHost;
    const z = h.tipo === 'parede' && familia.montagemTeto ? 0 : pose.z;
    return {
      ...comHost,
      ...(z === undefined ? {} : { z }),
      ...(pose.inclinacao ? { inclinacao: pose.inclinacao } : {}),
    };
  }

  /** Redesenha a prévia na última posição do ponteiro (depois de girar ou espelhar). */
  private refreshPreview(): void {
    if (this.lastPointer) this.move(this.lastPointer);
  }

  override move(p: PointerInfo): void {
    this.raw = p.raw;
    this.lastPointer = p;
    if (this.kitAtivo()) {
      this.segs3d = [];
      this.moverKit(p.raw);
      return;
    }
    this.items = [];
    const familia = this.familia();
    if (!familia) {
      this.inf = null;
      this.segs3d = [];
      return;
    }
    const inf = this.snap(p);
    const q = quadroAtivo(this.env);
    if (q) {
      this.ultimo3d = null;
      this.segs3d = [];
      const pt = pontoDaVista(this.env, inf.point);
      const zRel = pt.z - levelElevation(this.env.project(), this.env.levelId());
      const c = this.draft(familia, { x: pt.x, y: pt.y }, 'preview', zRel);
      this.avisarSoquete();
      this.items.push(...previaCorteDoComponente(this.env.project(), c, q));
      return;
    }
    if (p.ray3d || p.hitZ !== undefined) {
      const { c, r } = this.instancia3d(familia, p, 'preview');
      this.avisarSoquete();
      this.ultimo3d = r.ponto;
      this.segs3d = [...previa3dDoComponente(this.env.project(), c), ...this.previaCaixaDeTeto(c), ...r.guias.filter((g) => g.label)];
      this.items.push(...pegadaPreviewItems(this.env.project(), c), { kind: 'point', at: { x: r.x, y: r.y } });
      return;
    }
    this.ultimo3d = null;
    this.segs3d = [];
    const c = this.draft(familia, inf.point, 'preview');
    this.avisarSoquete();
    this.items.push(...pegadaPreviewItems(this.env.project(), c), { kind: 'point', at: inf.point });
  }

  /** Ponto do cálculo único (plano de trabalho + snaps), com o nível e o z relativo a gravar. */
  private resolverPonto3d(p: PointerInfo): ResultadoSnap3D {
    return this.snap3d.resolver(this.env, p, { ...(this.env.options().plano3d ? { plano: this.env.options().plano3d } : {}), ...(this.ultimo3d ? { ultimoPonto: this.ultimo3d } : {}), lang: this.uiLang() });
  }

  /**
   * Instância da prévia e do clique: UMA função para os dois. A luminária de teto sem superfície sob o cursor nasce no forro do nível
   * (`zInicialNoNivel`); com superfície/snap/Ctrl vale a cota apontada. O nível é o do plano de trabalho (nunca o ativo com z deslocado).
   */
  private instancia3d(familia: Familia, p: PointerInfo, id: string): { c: Component; r: ResultadoSnap3D } {
    const r = this.resolverPonto3d(p);
    // Peça de teto apontada para o TOPO de uma laje/piso (face de cima): a cota apontada é a do piso do pavimento, não a do forro;
    // a luminária fica na cota do forro do nível. Apontar para a face de baixo da laje (ou Ctrl travando a cota) vale como apontado.
    const deTeto = zInicialNoNivel(this.env.project(), familia, r.levelId, resolverComponente(this.env.project(), { id, kind: 'component', familyId: familia.id, typeId: this.env.options().componentTypeId ?? null, levelId: r.levelId, order: 0, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: '' } as Component).env) !== null;
    const noTopo = r.plano.modo === 'face' && r.plano.normal[2] > 0.5 && r.origem === 'superficie' && !p.ctrl;
    const apontou = (r.origem !== 'plano' || Math.abs(r.z) > 1e-9) && !(deTeto && noTopo);
    return { c: this.draft(familia, { x: r.x, y: r.y }, id, apontou ? r.z : undefined, r.levelId), r };
  }

  /** Caixa octogonal que o clique grava acima da luminária de teto: aparece também na prévia (mesmo plano `planejarCaixaDeTeto`). */
  private previaCaixaDeTeto(c: Component): SegmentoPrevia3D[] {
    if (this.env.options().caixaNoForro === false) return [];
    const proj = this.env.project();
    const plano = planejarCaixaDeTeto(proj, c);
    if (!plano) return [];
    const add = plano.comandos.find((cmd) => cmd.type === 'addComponent');
    const fam = plano.comandos.find((cmd) => cmd.type === 'upsertFamily');
    if (!add || add.type !== 'addComponent') return [];
    const projComFam = fam && fam.type === 'upsertFamily' ? { ...proj, componentFamilies: { ...(proj.componentFamilies ?? {}), [fam.family.id]: fam.family } } : proj;
    return previa3dDoComponente(projComFam, { ...add.component, order: 0 } as Component).filter((s) => !s.point);
  }

  override click(p: PointerInfo): void {
    if (this.kitAtivo()) {
      this.aplicarKitNoAmbiente(p.raw);
      return;
    }
    this.move(p);
    const familia = this.familia();
    if (!familia) return;
    const at = this.inf?.point ?? p.raw;
    let c: Component;
    if (this.env.section?.()?.line) {
      const pt = pontoDaVista(this.env, at);
      const zRel = pt.z - levelElevation(this.env.project(), this.env.levelId());
      c = this.draft(familia, { x: pt.x, y: pt.y }, newId('cm'), zRel);
    } else if (p.ray3d || p.hitZ !== undefined) {
      c = this.instancia3d(familia, p, newId('cm')).c;
    } else {
      c = this.draft(familia, at, newId('cm'));
    }
    let lajeFina = false;
    try {
      const enc = familia.hospedagem === 'parede' ? encaixarComponenteEletrico(this.env.project(), c, familia) : { componente: c };
      c = enc.componente;
      if (enc.contraparte?.tipo === 'caixa' && familia.caixaEmbutida !== undefined) c = { ...c, caixaId: enc.contraparte.id };
      this.env.transaction('Inserir componente', () => {
        this.env.exec({ type: 'addComponent', component: c });
        // Caixa avulsa inserida sobre uma peça existente: a peça passa a morar nela (mover/girar leva junto).
        if (enc.contraparte?.tipo === 'peca' && (familia.id === 'fam_caixa_4x2' || familia.id === 'fam_caixa_4x4')) {
          this.env.exec({ type: 'setCaixaDoDispositivo', dispositivoId: enc.contraparte.id, caixaId: c.id });
        }
        // Luminária de teto liga em CAIXA: a octogonal entra acima dela, na cota do forro (opção "Caixa octogonal no forro", ligada por padrão).
        if (this.env.options().caixaNoForro !== false && this.env.options().insercaoComponente?.semCaixaTeto !== true) {
          const plano = planejarCaixaDeTeto(this.env.project(), c);
          if (plano) for (const cmd of plano.comandos) this.env.exec(cmd);
          lajeFina = plano?.aviso !== undefined;
        }
      });
    } catch (e) {
      this.env.say(e instanceof Error ? e.message : String(e));
      return;
    }
    const aviso = `${this.avisoSoquete !== null ? ` ${this.avisoSoquete}` : ''}${lajeFina ? ` ${this.t('tl_msg_caixa_laje_fina')}` : ''}`;
    this.env.say(`${this.t('tl_msg_component_inserted', { nome: familia.nome })}${aviso}`);
  }

  /**
   * Prévia ao vivo do kit (ficha M45): acha o ambiente sob o cursor, planeja o kit (puro) e desenha um retângulo tracejado por item,
   * com o resumo. Sem ambiente, só o ponto do cursor e a instrução. R gira a prévia e chama de novo este método.
   */
  private moverKit(at: Vec2): void {
    const p = this.env.project();
    const kit = this.kit();
    this.items = [];
    this.kitRoomId = null;
    this.kitPlano = null;
    if (!kit) {
      this.env.say(this.t('tl_msg_kit_indisponivel'));
      return;
    }
    const roomId = pickRoomAt(p, this.env.levelId(), at);
    if (!roomId) {
      this.items.push({ kind: 'point', at });
      this.env.say(this.t('tl_msg_kit_sem_ambiente'));
      return;
    }
    const plano = planejarKit(p, kit, roomId, { giros: this.kitGiros });
    this.kitRoomId = roomId;
    this.kitPlano = plano;
    for (const r of retangulosDoKit(p, plano)) this.items.push({ kind: 'polygon', ring: r.anel, dashed: true });
    const resumo = this.t('tl_msg_kit_previa', { kit: kit.nome, n: plano.itens.length, total: kit.itens.length });
    const parcial = plano.avisos.some((a) => a.codigo === 'ambiente_pequeno' || a.codigo === 'nao_cabe_tudo');
    const sala = p.elements[roomId];
    this.items.push({ kind: 'label', at: sala && sala.kind === 'room' ? sala.point : at, text: resumo });
    this.env.say(parcial ? this.t('tl_msg_kit_nao_cabe_tudo', { n: plano.itens.length, total: kit.itens.length }) : resumo);
  }

  /** Aplica o kit planejado no ambiente do clique, em UMA transação; mantém a ferramenta ativa para outro ambiente. */
  private aplicarKitNoAmbiente(at: Vec2): void {
    this.moverKit(at);
    const kit = this.kit();
    const roomId = this.kitRoomId;
    const plano = this.kitPlano;
    if (!kit || !roomId || !plano) {
      this.env.say(this.t('tl_msg_kit_sem_ambiente'));
      return;
    }
    if (!plano.ok) {
      this.env.say(this.t('tl_msg_kit_nada_cabe', { kit: kit.nome }));
      return;
    }
    const ligar = Boolean(this.env.options().kitLigarAoAplicar);
    let criados: Id[] = [];
    try {
      if (aplicadorDeKit) {
        criados = [...(aplicadorDeKit(kit, roomId, this.kitGiros, ligar) ?? [])];
      } else {
        const comandos = comandosDoKit(this.env.project(), plano);
        this.env.transaction(`Kit: ${kit.nome}`, () => {
          for (const c of comandos) {
            this.env.exec(c);
            if (c.type === 'addComponent') criados.push(c.component.id);
          }
        });
      }
    } catch (e) {
      this.env.say(this.t('tl_msg_kit_falhou', { erro: e instanceof Error ? e.message : String(e) }));
      return;
    }
    this.env.setSelection(criados);
    this.env.say(this.t('tl_msg_kit_aplicado', { kit: kit.nome, n: criados.length }));
    // "Ligar à rede" vale para o primeiro clique só; os próximos usam o mesmo kit sem religar.
    this.env.setOptions?.({ kitLigarAoAplicar: false });
  }

  /** R gira 90° anti-horário (sentido 1) ou horário (sentido −1). */
  rotate(sentido: 1 | -1 = 1): void {
    this.giro3d = girarEmZ(this.giro3d, sentido);
    this.refreshPreview();
  }

  /** M espelha a instância no eixo local X. */
  mirror(): void {
    this.mirrored = !this.mirrored;
    this.refreshPreview();
  }

  /** Espaço gira 90° em torno do eixo atual (Z -> X -> Y -> Z ao completar 360°), com prévia ao vivo. */
  override space(): void {
    if (this.kitAtivo()) {
      this.girarKit(1);
      return;
    }
    this.giro3d = girarEspaco3D(this.giro3d);
    this.refreshPreview();
    this.env.say(rotuloDoEixo(this.giro3d));
  }

  /** Tab alterna o eixo de rotação ativo (Z -> X -> Y -> Z) mantendo a orientação atual. */
  override tab(reverso = false): void {
    if (this.kitAtivo()) {
      super.tab(reverso);
      return;
    }
    this.giro3d = alternarEixo3D(this.giro3d, reverso);
    this.refreshPreview();
    this.env.say(rotuloDoEixo(this.giro3d));
  }

  /** R gira 90° anti-horário (sentido 1) ou horário (sentido −1) a prévia do kit e a guarda para a aplicação. */
  private girarKit(sentido: 1 | -1): void {
    this.kitGiros = (this.kitGiros + (sentido === 1 ? 1 : 3)) % 4;
    this.env.setOptions?.({ kitGiros: this.kitGiros });
    if (this.lastPointer) this.moverKit(this.lastPointer.raw);
  }

  /** Enter aplica o kit no ambiente sob o cursor (a prévia já está calculada). */
  override confirm(): void {
    if (this.kitAtivo()) {
      if (this.lastPointer) this.aplicarKitNoAmbiente(this.lastPointer.raw);
      else this.env.say(this.t('tl_msg_kit_sem_ambiente'));
      return;
    }
    super.confirm();
  }

  /** Esc sai da ferramenta; no modo kit, limpa as opções para o Componente voltar ao normal. */
  override cancel(): void {
    if (this.kitAtivo()) {
      this.limparKit();
      this.env.done();
      return;
    }
    super.cancel();
  }

  /** Trocou de ferramenta: as opções do kit não podem ficar presas no Componente comum. */
  dispose(): void {
    if (this.kitAtivo()) this.limparKit();
  }

  private limparKit(): void {
    this.kitRoomId = null;
    this.kitPlano = null;
    this.kitGiros = 0;
    this.items = [];
    this.env.setOptions?.({ kitAmbienteId: undefined, kitGiros: undefined, kitLigarAoAplicar: undefined });
  }

  /** Atalhos da ferramenta: R/Shift+R giram, M espelha. */
  key(tecla: string, shift = false): boolean {
    const k = tecla.toLowerCase();
    if (k === 'r') {
      if (this.kitAtivo()) this.girarKit(shift ? -1 : 1);
      else this.rotate(shift ? -1 : 1);
      return true;
    }
    if (k === 'm' && !this.kitAtivo()) {
      this.mirror();
      return true;
    }
    return false;
  }
}
