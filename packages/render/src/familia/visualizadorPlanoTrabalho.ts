import * as THREE from 'three';

/*
 * Plano de trabalho no visualizador 3D da família (proposta/plano-trabalho-3d): um quadrado translúcido com borda e uma grade leve
 * no plano em que o arrasto livre do editor de malha anda (chão, frente, lado ou a face fixada). Quem chama passa o ponto e os
 * eixos (u, v) do plano, em metros no quadro da família; aqui só se desenha.
 */

export interface DadosPlanoTrabalhoFamilia {
  ponto: readonly [number, number, number];
  u: readonly [number, number, number];
  v: readonly [number, number, number];
  /** Metade do lado do quadrado (m). */
  meioLado: number;
  /** Passo da grade (m); 0 sem grade. */
  passoGrade?: number;
}

export class PlanoTrabalhoNaCena {
  readonly grupo = new THREE.Group();
  private readonly matPreenchimento = new THREE.MeshBasicMaterial({ color: 0x2f7fd8, transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false });
  private readonly matBorda = new THREE.LineBasicMaterial({ color: 0x2f7fd8, transparent: true, opacity: 0.85 });
  private readonly matGrade = new THREE.LineBasicMaterial({ color: 0x2f7fd8, transparent: true, opacity: 0.22 });
  private geometrias: THREE.BufferGeometry[] = [];

  constructor() {
    this.grupo.name = 'planoTrabalho';
    this.grupo.renderOrder = 5;
  }

  definir(d: DadosPlanoTrabalhoFamilia | null): void {
    this.limpar();
    this.grupo.visible = d !== null;
    if (d === null) return;
    const P = (a: number, b: number): [number, number, number] => [
      d.ponto[0] + d.u[0] * a + d.v[0] * b,
      d.ponto[1] + d.u[1] * a + d.v[1] * b,
      d.ponto[2] + d.u[2] * a + d.v[2] * b,
    ];
    const h = d.meioLado;
    const c = [P(-h, -h), P(h, -h), P(h, h), P(-h, h)];
    const quad = new THREE.BufferGeometry();
    quad.setAttribute('position', new THREE.Float32BufferAttribute([...c[0]!, ...c[1]!, ...c[2]!, ...c[0]!, ...c[2]!, ...c[3]!], 3));
    this.grupo.add(new THREE.Mesh(quad, this.matPreenchimento));
    const borda = new THREE.BufferGeometry();
    borda.setAttribute('position', new THREE.Float32BufferAttribute([...c[0]!, ...c[1]!, ...c[1]!, ...c[2]!, ...c[2]!, ...c[3]!, ...c[3]!, ...c[0]!], 3));
    this.grupo.add(new THREE.LineSegments(borda, this.matBorda));
    this.geometrias.push(quad, borda);
    const passo = d.passoGrade ?? 0;
    if (passo > 0) {
      const k = Math.min(Math.floor(h / passo), 40);
      const pts: number[] = [];
      for (let i = -k; i <= k; i++) {
        const t = i * passo;
        pts.push(...P(-h, t), ...P(h, t), ...P(t, -h), ...P(t, h));
      }
      const grade = new THREE.BufferGeometry();
      grade.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      this.grupo.add(new THREE.LineSegments(grade, this.matGrade));
      this.geometrias.push(grade);
    }
  }

  limpar(): void {
    for (const g of this.geometrias) g.dispose();
    this.geometrias = [];
    this.grupo.clear();
  }

  destruir(): void {
    this.limpar();
    this.matPreenchimento.dispose();
    this.matBorda.dispose();
    this.matGrade.dispose();
  }
}
