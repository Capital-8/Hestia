import type { Vec2 } from '@hestia/geom';
import type { Id } from '@hestia/model';
import { cotaLivre, pontoNaCota, type PontoDoGesto } from './ancoragemGesto.ts';
import type { Ancora } from './ancoras.ts';
import { SelectionTool } from './selectionTool.ts';
import type { PointerInfo } from './types.ts';

/** Parte do Mover e do Copiar que trabalha por pontos: a âncora informada pela vista, a cota e o destino. */
export abstract class MoveToolAncorado extends SelectionTool {
  abstract readonly copiaPecas: boolean;
  protected base: Vec2 | null = null;
  /** Última posição capturada do cursor (cota do deslocamento). */
  protected cursor: Vec2 | null = null;
  /** Cota do ponto base e âncora que a vista aponta (ver `ancoragemGesto`). */
  protected baseZ = 0;
  protected ancoraSob: Ancora | null = null;
  protected cursorZ = 0;
  /** O destino atual veio de uma âncora ou de número digitado: não passa pelo encaixe. */
  protected exato = false;
  readonly pick3d = true;
  readonly hover3d = true;

  /** A marcação na 3D é desenhada pela vista; a lista vazia só liga o caminho de ponteiro 3D. */
  preview3d(): never[] {
    return [];
  }

  /** Move a seleção em `d` exato (medida digitada na vista), pelas mesmas regras do gesto. */
  moverPor(d: Vec2): void {
    this.exato = true;
    this.apply(d);
    this.reset();
    this.env.done();
  }

  /** A vista informa a âncora sob o cursor (captura em pixels de tela). */
  definirAncoraSob(a: Ancora | null): void {
    this.ancoraSob = a;
  }

  /** Ponto base e destino atual do gesto, para a vista desenhar marcas e fantasma. */
  gesto(): { copia: boolean; base: PontoDoGesto | null; destino: PontoDoGesto | null } {
    const base = this.base ? { ...this.base, z: this.baseZ } : null;
    return { copia: this.copiaPecas, base, destino: this.base && this.cursor ? { ...this.cursor, z: this.cursorZ } : null };
  }

  protected abstract apply(d: Vec2): void;

  /** Âncora (exata) ou captura comum, com a 3D presa ao plano da cota do ponto base. */
  protected pontoDe(p: PointerInfo, ignorar: readonly Id[]): Vec2 {
    const a = this.ancoraSob;
    this.exato = a !== null;
    if (a) {
      this.inf = null;
      this.raw = p.raw;
      this.cursorZ = a.z;
      return { x: a.x, y: a.y };
    }
    const raw = this.base && p.ray3d ? (pontoNaCota(p.ray3d, this.baseZ) ?? p.raw) : p.raw;
    this.cursorZ = this.base ? this.baseZ : cotaLivre(this.env, p);
    return this.snap({ ...p, raw }, { from: this.base ?? undefined, ...(ignorar.length ? { ignore: new Set(ignorar) } : {}) }).point;
  }
}
