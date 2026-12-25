import * as THREE from 'three';
import {
  baseDaFiacao3d,
  circuitoDoFioDoQuadro,
  destaqueDaFiacao3d,
  dimensoesBasicasDoQuadro,
  fiosEmDestaqueDoQuadro,
  isComponent,
  layoutDosModulosDoQuadro,
  levelElevation,
  matrizDoComponente,
  portasDosCircuitosDoQuadro,
  resultadoFiacaoDoQuadro,
  retanguloDoModuloDisposto,
  trilhosDoQuadro,
  type Component,
  type CorFioQuadro,
  type Id,
  type Project,
} from '@hestia/model';
import { destacarNoQuadro, quadroDoDestaque } from './destaqueFiacao.ts';
import { useUi } from './state.ts';

/*
 * Destaque da fiação do quadro no 3D: uma camada sobre os condutores já desenhados (os escolhidos vivos, os demais
 * velados). Só monta malhas a partir das rotas em cache; a cena do projeto não muda.
 */

const COR_DO_FIO: Readonly<Record<CorFioQuadro, number>> = {
  vermelho: 0xff2318, azul: 0x1466ff, verde: 0x10a83a, amarelo: 0xffd200, verdeAmarelo: 0x7fce12,
  preto: 0x101010, branco: 0xffffff, marrom: 0x8a4a20, cinza: 0x7c848c,
};
const COR_VELADA = 0xd9dde2;

interface Estado { grupo: THREE.Group; chave: string; projeto: Project | null }
const POR_CENA = new WeakMap<THREE.Object3D, Estado>();

/** Remove o grupo de destaque de fiação da cena, descarta malhas e limpa a entrada do WeakMap. */
export function limparDestaqueFiacao3dDaCena(cena: THREE.Object3D): void {
  const est = POR_CENA.get(cena);
  if (!est) return;
  limpar(est.grupo);
  est.grupo.removeFromParent();
  est.projeto = null;
  POR_CENA.delete(cena);
}

function matrizNoMundo(p: Project, c: Component): THREE.Matrix4 {
  const m = new THREE.Matrix4().fromArray(matrizDoComponente(c));
  m.elements[14]! += levelElevation(p, c.levelId);
  return m;
}

function limpar(grupo: THREE.Group): void {
  for (const o of [...grupo.children]) {
    const m = o as THREE.Mesh;
    m.geometry.dispose();
    (m.material as THREE.Material).dispose();
    grupo.remove(m);
  }
}

function malha(dados: { posicoes: number[]; indices: number[] }, cor: number, opacidade: number): THREE.Mesh {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(dados.posicoes, 3));
  g.setIndex(dados.indices);
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: cor, transparent: opacidade < 1, opacity: opacidade, depthWrite: opacidade >= 1, side: THREE.DoubleSide }));
  mesh.userData = { semPick: true, naoCapturar: true };
  return mesh;
}

/** Chamado a cada quadro do 3D: só refaz quando o destaque ou o projeto mudam. */
export function sincronizarDestaqueFiacao3d(cena: THREE.Object3D, p: Project, moduloDestaque: { quadroId: Id; moduloId: Id } | null, circuitoId: Id | null): void {
  let est = POR_CENA.get(cena);
  if (!moduloDestaque && !circuitoId) {
    if (est && est.chave !== '') { limpar(est.grupo); est.chave = ''; est.projeto = null; }
    return;
  }
  if (!est) {
    const grupo = new THREE.Group();
    grupo.userData = { semPick: true, naoCapturar: true };
    grupo.matrixAutoUpdate = false;
    est = { grupo, chave: '', projeto: null };
    POR_CENA.set(cena, est);
  }
  if (est.grupo.parent !== cena) cena.add(est.grupo);
  const chave = `${moduloDestaque?.quadroId ?? ''}|${moduloDestaque?.moduloId ?? ''}|${circuitoId ?? ''}`;
  if (est.chave === chave && est.projeto === p) return;
  est.chave = chave;
  est.projeto = p;
  limpar(est.grupo);
  const quadro = quadroDoDestaque(p, moduloDestaque, circuitoId);
  if (!quadro || !quadro.modulos?.length) return;
  const portas = portasDosCircuitosDoQuadro(p, quadro);
  const fios = fiosEmDestaqueDoQuadro(p, quadro, { circuitoId, moduloId: moduloDestaque?.moduloId ?? null }, portas);
  const dados = fios.size > 0 ? destaqueDaFiacao3d(p, quadro, fios, portas) : null;
  if (!dados) return;
  est.grupo.matrix.copy(matrizNoMundo(p, quadro));
  est.grupo.matrixWorldNeedsUpdate = true;
  est.grupo.add(malha(dados.apagados, COR_VELADA, 0.82));
  for (const d of dados.destacados) est.grupo.add(malha(d, COR_DO_FIO[d.cor as CorFioQuadro] ?? 0xff8800, 1));
}

/** Distância do ponto ao segmento no espaço (mm). */
function distancia(p: readonly number[], a: readonly number[], b: readonly number[]): number {
  const d = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
  const l2 = d[0]! * d[0]! + d[1]! * d[1]! + d[2]! * d[2]!;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((p[0]! - a[0]!) * d[0]! + (p[1]! - a[1]!) * d[1]! + (p[2]! - a[2]!) * d[2]!) / l2)) : 0;
  return Math.hypot(p[0]! - a[0]! - d[0]! * t, p[1]! - a[1]! - d[1]! * t, p[2]! - a[2]! - d[2]! * t);
}

/** O que há de um quadro no ponto do mundo atingido: um condutor (o mais próximo) ou um módulo. */
export function escolhaNaFiacao(p: Project, ponto: { x: number; y: number; z: number }): { quadro: Component; moduloId?: Id; circuitoId?: Id } | null {
  for (const el of Object.values(p.elements)) {
    if (!isComponent(el) || !el.modulos?.length) continue;
    const local = new THREE.Vector3(ponto.x, ponto.y, ponto.z).applyMatrix4(matrizNoMundo(p, el).invert()).multiplyScalar(1000);
    // Fora do alcance de qualquer quadro (folga para a altura de instalação): nem calcula as rotas.
    if (Math.hypot(local.x, local.y) > 1500) continue;
    const dim = dimensoesBasicasDoQuadro(p, el);
    const portas = portasDosCircuitosDoQuadro(p, el);
    const res = resultadoFiacaoDoQuadro(p, el, portas);
    const base = baseDaFiacao3d(res.chaveLayout);
    if (!base) continue;
    const q = [local.x - base[0], local.y - base[1], local.z - base[2]];
    if (q[0]! < 0 || q[0]! > dim.L || q[2]! < 0 || q[2]! > dim.A || q[1]! < -40 || q[1]! > dim.P + 40) continue;
    let melhor: { fio: string; d: number } | null = null;
    for (const rota of res.roteamento.lista) {
      for (let i = 0; i + 1 < rota.pontos.length; i++) {
        const d = distancia(q, rota.pontos[i]!, rota.pontos[i + 1]!) - (rota.espessuras?.[i] ?? rota.diametroMm) / 2;
        if (d <= 2.5 && (!melhor || d < melhor.d)) melhor = { fio: rota.fioId, d };
      }
    }
    if (melhor) {
      const circuitoId = circuitoDoFioDoQuadro(p, el, melhor.fio, portas);
      if (circuitoId) return { quadro: el, circuitoId };
      const fio = res.fios.find((f) => f.id === melhor!.fio)!;
      const moduloId = res.pontos.get(fio.para)?.moduloId ?? res.pontos.get(fio.de)?.moduloId;
      return moduloId ? { quadro: el, moduloId } : { quadro: el };
    }
    for (const d of layoutDosModulosDoQuadro(el.modulos, dim, trilhosDoQuadro(p, el))) {
      const r = retanguloDoModuloDisposto(d);
      if (q[0]! >= r.x && q[0]! <= r.x + r.largura && q[2]! >= r.z && q[2]! <= r.z + r.altura) return { quadro: el, moduloId: d.moduloId };
    }
    return { quadro: el };
  }
  return null;
}

const raio = new THREE.Raycaster();

/** Clique no 3D: se atingiu um condutor ou módulo de um quadro aberto, destaca o circuito; no resto do quadro, limpa. */
export function clicarNaFiacao3d(cena: THREE.Object3D, camera: THREE.Camera, ndc: { x: number; y: number }, p: Project): void {
  if (!Object.values(p.elements).some((el) => isComponent(el) && el.modulos?.length)) return;
  const alvos: THREE.Object3D[] = [];
  cena.updateMatrixWorld(true);
  cena.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && o.userData.semPick !== true && o.visible) alvos.push(o);
  });
  raio.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), camera);
  const [hit] = raio.intersectObjects(alvos, false);
  const escolha = hit ? escolhaNaFiacao(p, hit.point) : null;
  if (escolha) destacarNoQuadro(escolha.quadro, escolha);
  // Clique fora do quadro desfaz o destaque escolhido num módulo dele.
  else if (useUi.getState().moduloDestaque) useUi.setState({ moduloDestaque: null, circuitoDestaque: null });
}
