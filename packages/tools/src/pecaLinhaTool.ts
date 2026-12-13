import { familiaDaBiblioteca, type Component } from '@hestia/model';
import { ToolBase } from './base.ts';
import { lerComprimentoDigitado } from './desenhoPolilinha.ts';
import { posicionarPecaEmLinha, rotacionarNoEixo } from './pecaLinhaAplicar.ts';
import {
  alvoDeTubo3d,
  alvoDeTuboEm,
  alvoDeTuboNaVista,
  pecasDeLinhaCompativeis,
  planejarPecaEmLinha,
  snapsDoEixoPecaLinha,
  type RefPecaLinha,
} from './pecaLinhaPlano.ts';
import { mundoParaVista } from './planoVista.ts';
import { elevacaoDoNivel } from './quadroZ.ts';
import { previa3dDoComponente } from './rotacaoTresEixos.ts';
import { itensPlanoNaVista, quadroAtivo } from './tuboCorteHelper.ts';
import { aplicarPlanoTrecho, itensDoPlanoTrecho, type PlanoTrecho } from './tuboPegadoresPlano.ts';
import { type TrechoAlvo } from './tuboTrecho.ts';
import type { PointerInfo, PreviewItem, SegmentoPrevia3D } from './types.ts';

const REFS: readonly RefPecaLinha[] = ['pontaA', 'pontaB', 'centro', 'ultimaConexao'];
const ROTULO_REF: Readonly<Record<RefPecaLinha, string>> = {
  pontaA: 'Ponta A',
  pontaB: 'Ponta B',
  centro: 'Centro',
  ultimaConexao: 'Última conexão',
};

/**
 * Ferramenta Peça em linha (ficha M15): encaixa registro, válvula, ralo ou redução no eixo do tubo e divide o trecho em 1 passo.
 */
export class PecaLinhaTool extends ToolBase {
  readonly id = 'pecaLinha';
  readonly label = 'Peça em linha';
  readonly pick3d = true;
  readonly hover3d = true;
  override get hint(): string {
    return 'Peça em linha: passe sobre um tubo e clique, ou digite a distância + Enter (Tab muda ponta; Espaço gira 90°).';
  }

  private refIdx = 0;
  private giro = 0;
  private alvo: TrechoAlvo | null = null;
  private plano: PlanoTrecho | null = null;
  private pontoSnap3d: readonly [number, number, number] | null = null;
  private motivoBloq: string | null = null;

  /**
   * Prévia 3D em z ABSOLUTO (ver `quadroZ.ts`). O alvo, o ponto de snap e o plano estão no quadro do nível do tubo (z relativo,
   * como o motor grava); a elevação desse nível é somada aqui, num só lugar.
   */
  preview3d(): SegmentoPrevia3D[] {
    const dz = this.alvo ? elevacaoDoNivel(this.env.project(), this.alvo.tubo.c.levelId) : 0;
    const abs = (q: readonly number[]): [number, number, number] => [q[0] ?? 0, q[1] ?? 0, (q[2] ?? 0) + dz];
    const sn = this.pontoSnap3d ? abs(this.pontoSnap3d) : null;
    const base = sn ? [{ a: sn, b: sn, point: sn }] : [];
    if (!this.plano) return base;
    if (this.plano.bloqueado !== undefined && this.plano.trechoBloqueado) {
      return [...base, { a: abs(this.plano.trechoBloqueado.a), b: abs(this.plano.trechoBloqueado.b), dashed: true, invalid: true }];
    }
    const corpoPeca = this.previaCorpo3d();
    return [...base, ...corpoPeca, ...[...this.plano.esticados, ...this.plano.fantasmas].map((s) => ({ a: abs(s.a), b: abs(s.b), dashed: true }))];
  }

  private previaCorpo3d(): SegmentoPrevia3D[] {
    if (!this.alvo || !this.pontoSnap3d) return [];
    const proj = this.env.project();
    const famId = this.familiaEscolhida(this.alvo.id);
    const fam = proj.componentFamilies?.[famId] ?? familiaDaBiblioteca(famId);
    if (!fam) return [];
    const T = this.alvo;
    const dx = T.b[0] - T.a[0];
    const dy = T.b[1] - T.a[1];
    const dz = T.b[2] - T.a[2];
    const n = Math.hypot(dx, dy, dz) || 1;
    const u: [number, number, number] = [dx / n, dy / n, dz / n];
    const negU: [number, number, number] = [-u[0], -u[1], -u[2]];
    const X: [number, number, number] = [this.pontoSnap3d[0], this.pontoSnap3d[1], this.pontoSnap3d[2]];
    const diamAlvoMm = Math.round(T.tubo.a.diametro * 1000);
    const dnPeca = fam.tipos.some((tp) => tp.valores.DN === T.tubo.dn)
      ? T.tubo.dn
      : (typeof fam.tipos[0]?.valores.DN === 'number' ? fam.tipos[0].valores.DN : T.tubo.dn);
    const pos = posicionarPecaEmLinha(fam, X, negU, u, dnPeca, diamAlvoMm);
    if (!pos) return [];
    const giro = this.env.options().pecaLinhaGiro ?? this.giro;
    const ori = rotacionarNoEixo(pos.rotation, pos.inclinacao, u, giro);
    // A peça nasce no nível do tubo, com o z relativo a ele (`pos.z` já está nesse quadro).
    const levelId = T.tubo.c.levelId;
    const comp: Component = {
      id: 'preview-peca-linha',
      kind: 'component',
      familyId: fam.id,
      typeId: pos.typeId ?? null,
      levelId,
      x: pos.x,
      y: pos.y,
      z: pos.z,
      rotation: ori.rotation,
      inclinacao: ori.inclinacao,
      mirrored: false,
      values: pos.values,
      mark: '',
      order: 0,
    };
    const projComFam = proj.componentFamilies?.[fam.id]
      ? proj
      : { ...proj, componentFamilies: { ...(proj.componentFamilies ?? {}), [fam.id]: fam } };
    return previa3dDoComponente(projComFam, comp).filter((s) => !s.point);
  }

  protected reset(): void {
    this.items = [];
    this.inf = null;
    this.alvo = null;
    this.plano = null;
    this.pontoSnap3d = null;
    this.motivoBloq = null;
  }

  protected busy(): boolean {
    return false;
  }

  blocked(): boolean {
    return this.motivoBloq !== null;
  }

  override inputPrompt(): string | null {
    return this.alvo ? `Distância (${ROTULO_REF[this.refAtual()]})` : null;
  }

  private refAtual(): RefPecaLinha {
    return REFS[this.refIdx % REFS.length]!;
  }

  private familiaEscolhida(tuboId?: string): string {
    const o = this.env.options();
    if (o.pecaLinhaFamilyId) return o.pecaLinhaFamilyId;
    const comp = pecasDeLinhaCompativeis(this.env.project(), tuboId);
    return comp[0]?.familyId ?? 'fam_agua_fria_registro_gaveta';
  }

  private tolTubo(): number {
    return Math.max(0.03, 10 * this.env.metersPerPixel());
  }

  override move(p: PointerInfo): void {
    this.ultimoPonteiro = p;
    this.raw = p.raw;
    const proj = this.env.project();
    const q = quadroAtivo(this.env);
    const emVista = q ? alvoDeTuboNaVista(proj, q, p.raw, this.tolTubo(), this.env.section?.()?.hidden?.()) : null;
    const em3d = !q && (p.ray3d || p.hitZ !== undefined) ? alvoDeTubo3d(this.env, p.raw, this.tolTubo(), p) : null;
    const T = q ? (emVista?.alvo ?? null) : em3d ? em3d.alvo : alvoDeTuboEm(proj, this.env.levelId(), p.raw, this.tolTubo());
    if (!T) {
      this.alvo = null;
      this.plano = null;
      this.pontoSnap3d = null;
      this.motivoBloq = null;
      this.items = [];
      this.env.say(this.hint);
      return;
    }
    this.alvo = T;
    this.pontoSnap3d = em3d ? em3d.xyz : null;
    const giro = this.env.options().pecaLinhaGiro ?? this.giro;
    const famId = this.familiaEscolhida(T.id);
    const atAlvo = emVista ? { x: emVista.xyz[0], y: emVista.xyz[1] } : em3d ? { x: em3d.xyz[0], y: em3d.xyz[1] } : p.raw;
    const zAlvo = emVista ? emVista.xyz[2] : em3d ? em3d.xyz[2] : p.hitZ;
    const pl = planejarPecaEmLinha(proj, T.id, famId, {
      at: atAlvo,
      giro,
      ...(zAlvo !== undefined ? { zAlvo } : {}),
    });
    this.plano = pl;
    this.motivoBloq = pl.bloqueado ?? null;
    const snaps: PreviewItem[] = snapsDoEixoPecaLinha(T).map((s) => {
      if (q) {
        const mv = mundoParaVista(q, s.xyz);
        return { kind: 'point', at: { x: mv.t, y: mv.z } };
      }
      return { kind: 'point', at: { x: s.xyz[0], y: s.xyz[1] } };
    });
    const itens = q ? itensPlanoNaVista(proj, q, pl) : itensDoPlanoTrecho(proj, pl);
    this.items = [{ kind: 'highlight', ids: [T.id] }, ...snaps, ...itens];
    if (pl.bloqueado !== undefined) {
      this.env.say(`Bloqueado: ${pl.bloqueado}`);
    } else {
      this.env.say(`Peça em linha (${ROTULO_REF[this.refAtual()]}, ${(giro % 4) * 90}°): clique ou digite distância + Enter.`);
    }
  }

  override click(p: PointerInfo): void {
    this.move(p);
    if (!this.alvo || !this.plano) {
      this.env.say('Passe o cursor sobre um tubo ou eletroduto compatível.');
      return;
    }
    this.executarPlano(this.plano);
  }

  override type(text: string): boolean {
    if (!this.alvo) return false;
    const v = lerComprimentoDigitado(this.env, text);
    if (v === null || v < 0) return false;
    const famId = this.familiaEscolhida(this.alvo.id);
    const giro = this.env.options().pecaLinhaGiro ?? this.giro;
    const pl = planejarPecaEmLinha(this.env.project(), this.alvo.id, famId, {
      distancia: v,
      ref: this.refAtual(),
      giro,
    });
    return this.executarPlano(pl);
  }

  override tab(reverso = false): void {
    this.refIdx = reverso ? (this.refIdx - 1 + REFS.length) % REFS.length : (this.refIdx + 1) % REFS.length;
    this.env.say(`Referência da distância: ${ROTULO_REF[this.refAtual()]}.`);
    this.refreshPreviewAtPointer();
  }

  override space(): void {
    this.giro = (this.giro + 1) % 4;
    this.env.setOptions?.({ pecaLinhaGiro: this.giro });
    this.env.say(`Giro da peça: ${this.giro * 90}° em torno do eixo.`);
    this.refreshPreviewAtPointer();
  }

  private executarPlano(pl: PlanoTrecho): boolean {
    const r = aplicarPlanoTrecho(this.env, pl, 'Inserir peça em linha');
    if (!r.ok) {
      this.motivoBloq = r.motivo;
      this.env.say(`Bloqueado: ${r.motivo}`);
      return false;
    }
    this.reset();
    this.env.say('Peça em linha inserida e tubo conectado.');
    return true;
  }
}
