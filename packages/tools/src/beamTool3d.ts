import { dist, type Vec2 } from '@hestia/geom';
import { beamPolygon, formatQuantity, unitsOf, type Beam, type BeamJustify, type BeamType, type Id, type ResolvedUnits } from '@hestia/model';
import { apoioNoPonteiro3d, nivelDoTopo, volumeDaEstrutura, type Apoio3D } from './estrutura3d.ts';
import type { DictKey, Lang } from './i18n.ts';
import { ServicoSnap3D, type ResultadoSnap3D } from './servicoSnap3d.ts';
import type { PointerInfo, SegmentoPrevia3D, ToolEnv } from './types.ts';

/*
 * Viga na vista 3D (onda 2), pela base comum (`planoTrabalho3d`, `calculadorPosicao3d`, `servicoSnap3d`): clique-clique
 * encadeado, com o TOPO da viga na cota do ponto clicado — o topo do apoio (pilar, parede, viga, sapata) quando o raio o
 * toca, senão o plano de trabalho. A viga nasce no nível da cota (zOffset derivado), alinhada ao topo como na planta.
 *
 * O primeiro ponto fixa o nível e a cota do trecho inteiro (viga horizontal); o segundo ponto só entra em planta. Digitar o
 * comprimento (Tab escolhe o campo) grava pelo mesmo caminho do clique.
 */

const fmt = (u: ResolvedUnits, m: number): string => formatQuantity(u, 'length', m);

const ROTULO_APOIO: Record<Apoio3D['tipo'], DictKey> = {
  coluna: 'tl_3d_support_column',
  parede: 'tl_3d_support_wall',
  viga: 'tl_3d_support_beam',
  sapata: 'tl_3d_support_footing',
};

/** Ponto do segmento (absoluto) que a viga usa no topo. */
interface PontoViga {
  x: number;
  y: number;
  z: number;
  levelId: Id;
}

/** O que a ferramenta Viga empresta ao traço 3D (mesmo tipo, alinhamento e transação da planta). */
export interface DonoViga3d {
  readonly env: ToolEnv;
  lang(): Lang;
  texto(chave: DictKey, args?: Record<string, string | number>): string;
  /** Tipo ativo da barra (largura e altura da seção). */
  tipo(): BeamType;
  /** Alinhamento da barra (eixo/esquerda/direita). */
  justificar(): BeamJustify;
  /** Viga montada com o TOPO na cota absoluta `zTopo`; o nível e o zOffset saem daí. */
  viga(a: Vec2, b: Vec2, levelId: Id, zTopo: number): Beam;
  /** Grava o trecho (uma transação de um passo). */
  gravar(viga: Beam): void;
  /** Encadear o próximo trecho a partir do fim (opção da barra). */
  encadear(): boolean;
}

export class TracoViga3d {
  private readonly snap = new ServicoSnap3D();
  private segs: SegmentoPrevia3D[] = [];
  /** Primeiro ponto do trecho (absoluto): fixa nível e cota. */
  private inicio: PontoViga | null = null;
  /** Viga da última prévia: o clique grava exatamente esta. */
  private atual: Beam | null = null;
  private resultado: ResultadoSnap3D | null = null;
  private apoio: Apoio3D | null = null;
  private ponteiro: PointerInfo | null = null;
  private ultimoClique: { xyz: [number, number, number]; t: number } | null = null;
  private ignorarCliqueAte = 0;

  constructor(private readonly dono: DonoViga3d) {}

  previsao(): SegmentoPrevia3D[] {
    return this.segs;
  }

  /** Há um trecho 3D em andamento (o primeiro ponto já foi clicado). */
  ativo(): boolean {
    return this.inicio !== null;
  }

  reiniciar(): void {
    this.snap.reiniciar();
    this.segs = [];
    this.inicio = null;
    this.atual = null;
    this.resultado = null;
    this.apoio = null;
    this.ponteiro = null;
    this.ultimoClique = null;
    this.ignorarCliqueAte = 0;
  }

  /** Ponto no 3D pelo cálculo único da base comum (plano de trabalho + snaps 3D). */
  private resolver(p: PointerInfo): ResultadoSnap3D {
    const o = this.dono.env.options();
    return this.snap.resolver(this.dono.env, p, {
      ...(o.plano3d ? { plano: o.plano3d } : {}),
      ...(this.inicio ? { inicio: [this.inicio.x, this.inicio.y, this.inicio.z] as const } : {}),
      lang: this.dono.lang(),
    });
  }

  /** Rótulo da etiqueta: snap do apoio e comprimento/ângulo do trecho. */
  private rotulo(a: Vec2, b: Vec2): string {
    const ang = ((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI + 360) % 360;
    const partes = [this.resultado?.rotulo ?? '', this.apoio ? this.dono.texto(ROTULO_APOIO[this.apoio.tipo]) : ''];
    return [...partes.filter((t) => t.length > 0), `${fmt(unitsOf(this.dono.env.project()), dist(a, b))} · ${ang.toFixed(1)}°`].join(' · '); // units-ok: ângulo do rótulo do traço, casa fixa como no traço MEP
  }

  /** Movimento no 3D: um só cálculo monta a viga que a prévia mostra e o clique grava. */
  mover(p: PointerInfo): void {
    this.ponteiro = p;
    const r = this.resolver(p);
    this.resultado = r;
    this.apoio = apoioNoPonteiro3d(this.dono.env.project(), p.superficies3d);
    const inicio = this.inicio;
    if (!inicio) {
      const apoio = this.apoio;
      const pt: PontoViga = apoio
        ? { x: apoio.tipo === 'parede' ? r.x : apoio.x, y: apoio.tipo === 'parede' ? r.y : apoio.y, z: apoio.z, levelId: nivelDoTopo(this.dono.env.project(), apoio.z) }
        : { x: r.x, y: r.y, z: r.ponto[2], levelId: r.levelId };
      const ponto: [number, number, number] = [pt.x, pt.y, pt.z];
      const rotulo = [r.rotulo, apoio ? this.dono.texto(ROTULO_APOIO[apoio.tipo]) : ''].filter((t) => t.length > 0).join(' · ');
      this.segs = [{ a: ponto, b: ponto, point: ponto, ...(rotulo ? { label: rotulo } : {}) }];
      this.dono.env.say(this.dono.texto('tl_3d_beam_hint'));
      return;
    }
    const apoio = this.apoio;
    const b = apoio
      ? { x: apoio.tipo === 'parede' ? r.x : apoio.x, y: apoio.tipo === 'parede' ? r.y : apoio.y }
      : { x: r.x, y: r.y };
    const a = { x: inicio.x, y: inicio.y };
    if (dist(a, b) < 0.01) {
      this.segs = [...r.guias];
      return;
    }
    const viga = this.dono.viga(a, b, inicio.levelId, inicio.z);
    this.atual = viga;
    const anel = beamPolygon(viga, this.dono.tipo());
    const fim: [number, number, number] = [b.x, b.y, inicio.z];
    this.segs = [
      ...r.guias.filter((s) => !s.point),
      { a: [a.x, a.y, inicio.z], b: fim, dashed: true },
      { a: fim, b: fim, point: fim, label: this.rotulo(a, b) },
      ...volumeDaEstrutura(anel, inicio.z - this.dono.tipo().depth, inicio.z),
    ];
    this.dono.env.say(this.dono.texto('tl_3d_beam_end'));
  }

  /** Clique no 3D: primeiro clique fixa o início; o segundo grava e segue a cadeia (duplo clique encerra). */
  clique(p: PointerInfo): void {
    const agora = Date.now();
    if (!this.inicio && agora < this.ignorarCliqueAte) return;
    this.mover(p);
    const r = this.resultado;
    if (!r) return;
    const apoio = this.apoio;
    const pt: PontoViga = apoio
      ? { x: apoio.tipo === 'parede' ? r.x : apoio.x, y: apoio.tipo === 'parede' ? r.y : apoio.y, z: apoio.z, levelId: nivelDoTopo(this.dono.env.project(), apoio.z) }
      : { x: r.x, y: r.y, z: this.inicio?.z ?? r.ponto[2], levelId: this.inicio?.levelId ?? r.levelId };
    const xyz: [number, number, number] = [pt.x, pt.y, pt.z];
    const repetido = this.ultimoClique
      && Math.hypot(xyz[0] - this.ultimoClique.xyz[0], xyz[1] - this.ultimoClique.xyz[1], xyz[2] - this.ultimoClique.xyz[2]) < 1e-6
      && agora - this.ultimoClique.t < 450;
    if (repetido) {
      this.inicio = null;
      this.atual = null;
      this.segs = [];
      this.ignorarCliqueAte = agora + 350;
      this.dono.env.say(this.dono.texto('tl_3d_polyline_done'));
      return;
    }
    if (!this.inicio) {
      this.inicio = pt;
      this.ultimoClique = { xyz, t: agora };
      this.dono.env.say(this.dono.texto('tl_3d_beam_end'));
      return;
    }
    const viga = this.atual;
    if (!viga) return;
    if (dist({ x: this.inicio.x, y: this.inicio.y }, { x: viga.b.x, y: viga.b.y }) < 0.05) return;
    this.dono.gravar(viga);
    const fim = { x: viga.b.x, y: viga.b.y, z: this.inicio.z, levelId: this.inicio.levelId };
    this.atual = null;
    this.segs = [];
    this.ultimoClique = { xyz, t: agora };
    this.snap.eixoForcado = null;
    this.snap.ultimoEixo = null;
    if (this.dono.encadear()) {
      this.inicio = fim;
      this.dono.env.say(this.dono.texto('tl_3d_beam_end'));
    } else {
      this.inicio = null;
      this.dono.env.say(this.dono.texto('tl_3d_polyline_done'));
    }
  }

  /** Setas no 3D escolhem o eixo X/Y/Z (Shift trava o último), como no traçado MEP. */
  tecla(tecla: string): boolean {
    if (!this.inicio) return false;
    const eixo = this.snap.tecla(tecla);
    if (!eixo) return false;
    this.dono.env.say(this.dono.texto('tl_3d_axis_locked', { eixo: eixo.toUpperCase() }));
    if (this.ponteiro) this.mover(this.ponteiro);
    return true;
  }

  /** Tab alterna o campo da digitação (comprimento/ângulo/altura); devolve a mensagem para a barra. */
  tab(): string {
    const msg = this.snap.tab(this.dono.lang());
    if (this.ponteiro) this.mover(this.ponteiro);
    return msg;
  }

  prompt(): string {
    return this.snap.prompt(this.dono.lang());
  }

  /** Comprimento/ângulo digitado no 3D: grava no valor exato, pelo mesmo caminho do clique. */
  digitou(text: string): boolean {
    const inicio = this.inicio;
    const r = this.resultado;
    if (!inicio || !r) return false;
    const cursor: [number, number, number] = [r.x, r.y, inicio.z];
    const alvo = this.snap.digitar(this.dono.env, text, [inicio.x, inicio.y, inicio.z], cursor, this.dono.lang());
    if (!alvo) return false;
    if ('erro' in alvo) {
      this.dono.env.say(alvo.erro);
      return false;
    }
    const a = { x: inicio.x, y: inicio.y };
    const b = { x: alvo.xyz[0], y: alvo.xyz[1] };
    if (dist(a, b) < 0.05) {
      this.dono.env.say(this.dono.texto('tl_3d_beam_end'));
      return false;
    }
    const viga = this.dono.viga(a, b, inicio.levelId, inicio.z);
    this.dono.gravar(viga);
    this.atual = null;
    this.segs = [];
    this.ultimoClique = { xyz: [b.x, b.y, inicio.z], t: Date.now() };
    this.snap.eixoForcado = null;
    this.snap.ultimoEixo = null;
    if (this.dono.encadear()) this.inicio = { x: b.x, y: b.y, z: inicio.z, levelId: inicio.levelId };
    else this.inicio = null;
    return true;
  }
}
