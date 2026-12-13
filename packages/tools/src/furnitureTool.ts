import type { Vec2 } from '@hestia/geom';
import { levelElevation, newId, type Id } from '@hestia/model';
import { ToolBase } from './base.ts';
import { calcularPonto3d } from './calculadorPosicao3d.ts';
import { furnitureOutline, furniturePoseAt } from './furnitureFootprint.ts';
import type { PointerInfo, SegmentoPrevia3D } from './types.ts';

/**
 * Bloco pendente da ferramenta Móvel. A interface grava aqui o asset escolhido (Meus blocos ou logo após importar) e
 * ativa a ferramenta `furniture`; a ferramenta fica ativa para colocar várias cópias seguidas (Esc sai).
 */
let pendente: { assetId: Id; rotation: number; mirrored: boolean } | null = null;

export function setFurnitureToPlace(assetId: Id | null): void {
  pendente = assetId ? { assetId, rotation: pendente?.assetId === assetId ? pendente.rotation : 0, mirrored: false } : null;
}

export function furnitureToPlace(): Id | null {
  return pendente?.assetId ?? null;
}

/**
 * Colocar móvel importado: a prévia é o contorno do bloco seguindo o cursor (planta ou 3D, `pick3d`); cada clique grava
 * uma instância (`addFurniture`, um passo de desfazer) e a ferramenta continua ativa. Espaço gira 90°, Tab espelha.
 */
export class FurnitureTool extends ToolBase {
  readonly id = 'furniture';
  readonly label = 'Móvel';
  readonly pick3d = true;
  /** Recebe o ponteiro 3D também no movimento: a prévia do contorno aparece no 3D (0.2.9). */
  readonly hover3d = true;
  private copies = 0;
  private last: Vec2 | null = null;
  private segs3d: SegmentoPrevia3D[] = [];

  preview3d(): SegmentoPrevia3D[] {
    return this.segs3d;
  }

  override get hint(): string {
    const a = pendente ? this.env.project().furniture?.assets[pendente.assetId] : undefined;
    return this.t('tl_hint_furniture', { name: a?.name ?? '' });
  }

  override start(): void {
    this.reset();
    this.copies = 0;
    if (!pendente || !this.env.project().furniture?.assets[pendente.assetId]) {
      this.env.say(this.t('tl_msg_furniture_none'));
      this.env.done();
      return;
    }
    this.env.say(this.hint);
  }

  protected reset(): void {
    this.items = [];
    this.inf = null;
    this.last = null;
    this.segs3d = [];
  }

  /** Sem passo intermediário: o primeiro Esc já sai da ferramenta. */
  protected busy(): boolean {
    return false;
  }

  private draw(at: Vec2): void {
    this.items = [];
    const asset = pendente ? this.env.project().furniture?.assets[pendente.assetId] : undefined;
    if (!pendente || !asset) return;
    const pose = furniturePoseAt(asset, at, pendente.rotation, pendente.mirrored);
    this.items.push({ kind: 'polygon', ring: furnitureOutline(pose, asset), dashed: true }, { kind: 'point', at });
  }

  /** Ponto do cálculo único (plano de trabalho) quando o ponteiro vem do 3D; `null` em planta. */
  private resolver3d(p: PointerInfo): { at: Vec2; levelId: Id; z: number } | null {
    if (!p.ray3d && p.hitZ === undefined) return null;
    const r = calcularPonto3d(this.env, p, { ...(this.env.options().plano3d ? { plano: this.env.options().plano3d } : {}) });
    return { at: { x: r.x, y: r.y }, levelId: r.levelId, z: r.z };
  }

  private desenhar3d(at: Vec2, levelId: Id, z: number): void {
    const asset = pendente ? this.env.project().furniture?.assets[pendente.assetId] : undefined;
    if (!pendente || !asset) return;
    const pose = furniturePoseAt(asset, at, pendente.rotation, pendente.mirrored);
    const zAbs = levelElevation(this.env.project(), levelId) + z + 0.01;
    const anel = furnitureOutline(pose, asset);
    this.segs3d = anel.map((q, i) => {
      const r = anel[(i + 1) % anel.length]!;
      return { a: [q.x, q.y, zAbs] as const, b: [r.x, r.y, zAbs] as const, dashed: true };
    });
    this.segs3d.push({ a: [at.x, at.y, zAbs], b: [at.x, at.y, zAbs], point: [at.x, at.y, zAbs] });
  }

  override move(p: PointerInfo): void {
    const r3 = this.resolver3d(p);
    if (r3) {
      this.last = r3.at;
      this.items = [];
      this.desenhar3d(r3.at, r3.levelId, r3.z);
      this.draw(r3.at);
      return;
    }
    this.segs3d = [];
    const inf = this.snap(p);
    this.last = inf.point;
    this.draw(inf.point);
  }

  override space(): void {
    if (!pendente) return;
    pendente.rotation += Math.PI / 2;
    if (this.last) this.draw(this.last);
  }

  /** R gira 90° (Shift+R ao contrário), como no Componente. */
  key(tecla: string, shift = false): boolean {
    if (tecla.toLowerCase() !== 'r' || !pendente) return false;
    pendente.rotation += shift ? -Math.PI / 2 : Math.PI / 2;
    if (this.last) this.draw(this.last);
    return true;
  }

  override tab(): void {
    if (!pendente) return;
    pendente.mirrored = !pendente.mirrored;
    if (this.last) this.draw(this.last);
  }

  override click(p: PointerInfo): void {
    const asset = pendente ? this.env.project().furniture?.assets[pendente.assetId] : undefined;
    if (!pendente || !asset) {
      this.env.done();
      return;
    }
    const r3 = this.resolver3d(p);
    const inf = r3 ? { point: r3.at } : this.snap(p);
    const pose = furniturePoseAt(asset, inf.point, pendente.rotation, pendente.mirrored);
    const id = newId('fu');
    // 3D: o móvel nasce no nível do plano de trabalho, com a cota relativa a ele (nunca no nível ativo com z deslocado).
    const levelId = r3 ? r3.levelId : this.env.levelId();
    this.env.exec({
      type: 'addFurniture',
      furniture: { id, kind: 'furniture', assetId: asset.id, levelId, ...pose, z: pose.z + (r3?.z ?? 0), name: asset.name },
    });
    this.copies++;
    this.env.say(this.t('tl_msg_furniture_placed', { name: asset.name, n: this.copies }));
    this.last = inf.point;
    if (r3) this.desenhar3d(inf.point, r3.levelId, r3.z);
    this.draw(inf.point);
  }
}
