import * as THREE from 'three';
import type { Viewport } from '../viewport.ts';
import type { FillOp, PlanDrawList, StrokeOp } from './types.ts';
import { CamadaGpu } from './camadaGpu.ts';
import { FINA_LINHA_PX, FINA_PONTO_PX, PISO_LINHA_PX, PISO_PONTO_PX } from './hatch.ts';
import { hatchDensity, hatchMinPitch } from '@hestia/model';
import { hatchIsDense } from './hatchGen.ts';
import { criarTexturaHachura, hatchTexture } from './hatchTexture.ts';
import { CODIGO_HACHURA, HACHURA_GPU, montarLotesAgrupados, SEM_TETO, type LoteGpu } from './lotesGpu.ts';

export { PlanFrame, planFrameUpdateOf, sameView } from './planFrame.ts';

/**
 * Camadas da cena da planta, na ordem de desenho: preenchimentos da geometria, da seleção, do hover, da camada viva e da
 * sobreposição provisória; a grade; e os traços das mesmas camadas. Cada uma tem o seu grupo e as suas malhas: refazer a
 * seleção, o hover ou o cursor não toca as outras.
 */
export type PlanSlot = 'fillsBase' | 'fillsSel' | 'fillsHover' | 'fillsLive' | 'fillsOver' | 'grid' | 'strokesGuarda' | 'strokesBase' | 'strokesSel' | 'strokesHover' | 'strokesLive' | 'strokesOver';
export const PLAN_SLOTS: readonly PlanSlot[] = ['grid', 'fillsBase', 'fillsSel', 'fillsHover', 'fillsLive', 'fillsOver', 'strokesGuarda', 'strokesBase', 'strokesSel', 'strokesHover', 'strokesLive', 'strokesOver'];
/** Faixa de `renderOrder` por camada: a ordem dentro de uma camada não alcança a seguinte. */
const SLOT_STRIDE = 1_000_000;

/**
 * Traço no vertex shader: cada vértice é deslocado em tela (metros = pixels / zoom). `aExt` é (ao longo, lado, largura, fator),
 * `aDir` é (ux, uy, distância ao início do traço em metros) e `aPadrao` é (traço, período em px, zoom mínimo). Com `uPapel` ligado,
 * a largura é `kPapel` (mm × escala ÷ 1000) e vira pixels pelo zoom, com piso de 1 px (como `paperMmToPx`), depois o
 * fator (`aExt.w`) e o teto (`uTeto`) do peso de papel; senão, é a largura em pixels de `aExt.z`.
 */
const CORES_VERTICE = /* glsl */ `
attribute vec4 aCor;
uniform float uCorPorVertice;
uniform vec3 uCor;
uniform float uAlfa;
varying vec4 vCor;
`;
const COR_VERTICE = /* glsl */ `  vCor = uCorPorVertice > 0.5 ? aCor : vec4(uCor, uAlfa);`;

const VERTEX_TRACO = /* glsl */ `
attribute vec4 aExt;
attribute vec3 aDir;
attribute vec3 aPadrao;
${CORES_VERTICE}
uniform float uZoom;
uniform float uPapel;
uniform float uTeto;
varying float vDist;
varying float vMeia;
varying vec2 vPadrao;
void main() {
  ${COR_VERTICE}
  float larg = uPapel > 0.5 ? min(uTeto, aExt.w * max(1.0, aExt.z * uZoom)) : aExt.z;
  float meia = 0.5 * larg / uZoom;
  vec2 u = aDir.xy;
  vec2 n = vec2(-u.y, u.x);
  vec2 p = position.xy + u * (aExt.x * meia) + n * (aExt.y * meia);
  vDist = aDir.z * uZoom + aExt.x * 0.5 * larg;
  vMeia = 0.5 * larg;
  vPadrao = aPadrao.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, position.z, 1.0);
  // Zoom mínimo do traço (hachura e linhas de interface): abaixo dele o vértice sai da tela e o traço some.
  if (uZoom < aPadrao.z) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;

/** Traço-marcador: o deslocamento em pixels (`aDesl`) entra antes da espessura; o tamanho na tela não depende do zoom. */
const VERTEX_TRACO_MARCADOR = /* glsl */ `
attribute vec4 aExt;
attribute vec3 aDir;
attribute vec3 aPadrao;
attribute vec2 aDesl;
${CORES_VERTICE}
uniform float uZoom;
uniform float uPapel;
uniform float uTeto;
varying float vDist;
varying float vMeia;
varying vec2 vPadrao;
void main() {
  ${COR_VERTICE}
  float larg = uPapel > 0.5 ? min(uTeto, aExt.w * max(1.0, aExt.z * uZoom)) : aExt.z;
  float meia = 0.5 * larg / uZoom;
  vec2 u = aDir.xy;
  vec2 n = vec2(-u.y, u.x);
  vec2 p = position.xy + aDesl / uZoom + u * (aExt.x * meia) + n * (aExt.y * meia);
  vDist = aDir.z * uZoom + aExt.x * 0.5 * larg;
  vMeia = 0.5 * larg;
  vPadrao = aPadrao.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, position.z, 1.0);
  if (uZoom < aPadrao.z) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;

/** Faixa de contorno: só o lado da região (`aBanda * lado`) é desenhado; o resto do traço é descartado no fragmento. */
const VERTEX_BANDA = /* glsl */ `
attribute vec4 aExt;
attribute vec3 aDir;
attribute vec3 aPadrao;
attribute float aBanda;
${CORES_VERTICE}
uniform float uZoom;
uniform float uPapel;
uniform float uTeto;
varying float vDist;
varying float vMeia;
varying vec2 vPadrao;
varying float vLado;
void main() {
  ${COR_VERTICE}
  float larg = uPapel > 0.5 ? min(uTeto, aExt.w * max(1.0, aExt.z * uZoom)) : aExt.z;
  float meia = 0.5 * larg / uZoom;
  vec2 u = aDir.xy;
  vec2 n = vec2(-u.y, u.x);
  vec2 p = position.xy + u * (aExt.x * meia) + n * (aExt.y * meia);
  vDist = aDir.z * uZoom + aExt.x * 0.5 * larg;
  vMeia = 0.5 * larg;
  vPadrao = aPadrao.xy;
  vLado = aBanda * aExt.y;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, position.z, 1.0);
}
`;

/** Traço no fragment shader: o tracejado recorta o fragmento pela distância em pixels; cada trecho ganha a ponta de meia espessura. */
const FRAGMENT_TRACO = /* glsl */ `
varying vec4 vCor;
varying float vDist;
varying float vMeia;
varying vec2 vPadrao;
void main() {
  if (vPadrao.y > 0.0) {
    float r = mod(vDist, vPadrao.y);
    if (r > vPadrao.x + vMeia && r < vPadrao.y - vMeia) discard;
  }
  gl_FragColor = vCor;
  #include <colorspace_fragment>
}
`;

/** Faixa: descarta a metade externa (o lado oposto ao da região) e pinta o resto como o traço. */
const FRAGMENT_BANDA = /* glsl */ `
varying vec4 vCor;
varying float vLado;
void main() {
  if (vLado < 0.0) discard;
  gl_FragColor = vCor;
  #include <colorspace_fragment>
}
`;

/** Preenchimento sólido: a cor/alfa vem por vértice (lote agrupado) ou dos uniformes (lote de cor única). */
const VERTEX_PREENCHIMENTO = /* glsl */ `
${CORES_VERTICE}
void main() {
  ${COR_VERTICE}
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/** Preenchimento-marcador: a posição anda em pixels (`aDesl`) com o zoom corrente; a forma na tela fica fixa. */
const VERTEX_MARCADOR = /* glsl */ `
attribute vec2 aDesl;
${CORES_VERTICE}
uniform float uZoom;
void main() {
  ${COR_VERTICE}
  vec3 p = position;
  p.xy += aDesl / uZoom;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

const FRAGMENT_COR = /* glsl */ `
varying vec4 vCor;
void main() {
  gl_FragColor = vCor;
  #include <colorspace_fragment>
}
`;

/**
 * Hachura procedural: o polígono triangulado é só o recorte; as linhas/pontos saem do fragmento em coordenadas do mundo
 * (espaçamento de 0,05 m, linha de 1 px e ponto de 2 px — os mesmos números do padrão vetorial antigo). O zoom mínimo vem
 * por vértice em `position.z`; abaixo dele o fragmento some, sem refazer a geometria.
 */
const VERTEX_HACHURA = /* glsl */ `
${CORES_VERTICE}
varying vec2 vMundoBruto;
varying float vZoomMin;
void main() {
  ${COR_VERTICE}
  vMundoBruto = position.xy;
  vZoomMin = position.z;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy, 0.0, 1.0);
}
`;

const FRAGMENT_HACHURA = /* glsl */ `
varying vec4 vCor;
uniform float uZoom;
uniform int uKind;
uniform float uEspaco;
uniform float uLinhaPx;
uniform float uPontoPx;
uniform float uLinhaM;
uniform float uPontoE;
uniform float uLinhaTeto;
uniform float uPontoTeto;
// Rotação do padrão (rad, anti-horária): 0 nas hachuras dos materiais.
uniform float uAng;
// Mínimo entre linhas do padrão, em unidades da textura: com tamanho real, abaixo de 3 px o padrão é omitido.
uniform float uPitchMin;
// Famílias do padrão (hatchTexture.ts), em múltiplos do passo base, e a densidade para o tom médio de longe.
uniform highp sampler2D uFam;
uniform int uNFam;
uniform float uDenso;
uniform vec2 uMedia;
varying vec2 vMundoBruto;
varying float vZoomMin;
void main() {
  if (uZoom < vZoomMin) discard;
  // Em prancha a espessura vem do papel (uLinhaM, uPontoE em metros de mundo) com um piso em px (uLinhaPx, uPontoPx);
  // sem papel esses dois são 0 e valem os pixels fixos de sempre.
  // O teto (uLinhaTeto, uPontoTeto) é o das "Linhas finas (tela)": um fio. Sem a opção ele não limita nada.
  float linhaPx = min(uLinhaTeto, max(uLinhaPx, uLinhaM * uZoom));
  float pontoPx = min(uPontoTeto, max(uPontoPx, uPontoE * uZoom));
  float ca = cos(uAng);
  float sa = sin(uAng);
  // Daqui em diante as medidas são em passos base; z = pixels por passo.
  vec2 m = vec2(ca * vMundoBruto.x + sa * vMundoBruto.y, -sa * vMundoBruto.x + ca * vMundoBruto.y) / uEspaco;
  float z = uEspaco * uZoom;
  if (uPitchMin > 0.0 && uPitchMin * z < 3.0) discard;
  float c = 0.0;
  if (uKind == 0) {
    // Sólido: a cor de preenchimento inteira (o zoom mínimo continua valendo).
    c = 1.0;
  } else if (uDenso > 0.5 && z < 3.0 && uPitchMin <= 0.0) {
    // Longe demais: tom médio (a mesma conta de coberturaMediaHachura).
    float pd = 0.75 * pontoPx / z;
    c = min(0.18, uMedia.x * linhaPx / z + uMedia.y * pd * pd);
  } else {
    for (int i = 0; i < 64; i++) {
      if (i >= uNFam) break;
      vec4 A = texelFetch(uFam, ivec2(0, i), 0);
      vec4 B = texelFetch(uFam, ivec2(1, i), 0);
      vec4 D0 = texelFetch(uFam, ivec2(2, i), 0);
      vec4 D1 = texelFetch(uFam, ivec2(3, i), 0);
      float grosso = D1.w;
      float w = grosso > 0.5 ? pontoPx : linhaPx;
      float raio = 0.375 * pontoPx;
      float s = -A.y * m.x + A.x * m.y - A.z;
      float k = floor(s / B.x + 0.5);
      float d = abs(s - k * B.x) * z;
      float passoPx = B.x * z;
      if (passoPx >= 1.0 && d > max(0.5 * w, raio) + 0.5) continue;
      float linha = passoPx < 1.0 ? min(1.0, w / passoPx) : min(w, clamp(0.5 * w + 0.5 - d, 0.0, 1.0));
      int n = int(B.w + 0.5);
      if (n == 0) {
        c = max(c, linha);
        continue;
      }
      float per = B.z;
      float f = mod(A.x * m.x + A.y * m.y - A.w - k * B.y, per);
      float ini = 0.0;
      for (int j = 0; j < 8; j++) {
        if (j >= n) break;
        float v = j < 4 ? D0[j] : D1[j - 4];
        float len = abs(v);
        if (v > 0.0) {
          float sd = max(min(f - ini, ini + len - f), max(min(f - per - ini, ini + len - f + per), min(f + per - ini, ini + len - f - per)));
          c = max(c, linha * clamp(0.5 + sd * z, 0.0, 1.0));
        } else if (v == 0.0) {
          float du = abs(f - ini);
          du = min(du, per - du);
          c = max(c, clamp(raio + 0.5 - length(vec2(du * z, d)), 0.0, 1.0));
        }
        ini += len;
      }
    }
  }
  if (c < 0.02) discard;
  gl_FragColor = vec4(vCor.rgb, vCor.a * c);
  #include <colorspace_fragment>
}
`;

/** Configuração comum dos materiais: tudo transparente desenha na ordem da lista (`renderOrder`), como no CPU. */
const MATERIAL_COMUM = { transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide };

/** Cena ortográfica 2D: consome as camadas de desenho neutras e as transforma em malhas na GPU. */
export class PlanScene {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -100, 100);
  /** Zoom da vista, compartilhado por todos os materiais: trocá-lo não refaz a geometria. */
  private readonly uZoom = { value: 1 };
  private camadas = new Map<PlanSlot, CamadaGpu>();
  private mats = new Map<string, THREE.Material>();
  /** Uma textura por padrão dentro desta cena; sai em `dispose()` junto com os materiais. */
  private texturasHachura = new Map<object, THREE.DataTexture>();

  constructor() {
    PLAN_SLOTS.forEach((s, i) => {
      const grupo = new THREE.Group();
      this.scene.add(grupo);
      this.camadas.set(s, new CamadaGpu(grupo, (lote) => this.materialDo(lote), i * SLOT_STRIDE));
    });
    this.camera.position.set(0, 0, 10);
  }

  /**
   * Todo material é transparente (mesmo opaco): o three.js desenha os opacos antes dos transparentes, e isso poria a hachura
   * por cima das paredes, que vêm depois na lista. Com tudo transparente, a ordem é a da lista (`renderOrder`),
   * como no CPU (decisão 0015 §2.4).
   */
  private materialDo(lote: LoteGpu): THREE.Material {
    const key = lote.material ?? (lote.corRgba ? `prog:${lote.key}` : `lote:${lote.key}|${lote.color}|${lote.alpha}`);
    let m = this.mats.get(key);
    if (!m) {
      if (lote.hatch) m = this.materialHachura(lote);
      else if (lote.banda) m = this.materialBanda(lote);
      else if (lote.traco && lote.traco.desl) m = this.materialTracoMarcador(lote);
      else if (lote.traco) m = this.materialTraco(lote);
      else if (lote.desl) m = this.materialPreenchimentoMarcador(lote);
      else m = this.materialPreenchimento(lote);
      this.mats.set(key, m);
    }
    return m;
  }

  private materialPreenchimento(lote: LoteGpu): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      uniforms: {
        uCorPorVertice: { value: lote.corRgba ? 1 : 0 },
        uCor: { value: new THREE.Color(lote.color) },
        uAlfa: { value: lote.alpha },
        uTipo: { value: 0 },
      },
      vertexShader: VERTEX_PREENCHIMENTO,
      fragmentShader: FRAGMENT_COR,
      ...MATERIAL_COMUM,
    });
  }

  /** Material de traço: a espessura e o tracejado saem do shader, com o zoom compartilhado (`uZoom`). */
  private materialTraco(lote: LoteGpu): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      uniforms: { uZoom: this.uZoom, uPapel: { value: lote.papel ? 1 : 0 }, uTeto: { value: lote.papel?.teto ?? SEM_TETO }, uCorPorVertice: { value: lote.corRgba ? 1 : 0 }, uCor: { value: new THREE.Color(lote.color) }, uAlfa: { value: lote.alpha }, uTipo: { value: 1 } },
      vertexShader: VERTEX_TRACO,
      fragmentShader: FRAGMENT_TRACO,
      ...MATERIAL_COMUM,
    });
  }

  private materialTracoMarcador(lote: LoteGpu): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      uniforms: { uZoom: this.uZoom, uPapel: { value: lote.papel ? 1 : 0 }, uTeto: { value: lote.papel?.teto ?? SEM_TETO }, uCorPorVertice: { value: lote.corRgba ? 1 : 0 }, uCor: { value: new THREE.Color(lote.color) }, uAlfa: { value: lote.alpha }, uTipo: { value: 4 } },
      vertexShader: VERTEX_TRACO_MARCADOR,
      fragmentShader: FRAGMENT_TRACO,
      ...MATERIAL_COMUM,
    });
  }

  private materialBanda(lote: LoteGpu): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      uniforms: { uZoom: this.uZoom, uPapel: { value: lote.papel ? 1 : 0 }, uTeto: { value: lote.papel?.teto ?? SEM_TETO }, uCorPorVertice: { value: lote.corRgba ? 1 : 0 }, uCor: { value: new THREE.Color(lote.color) }, uAlfa: { value: lote.alpha }, uTipo: { value: 5 } },
      vertexShader: VERTEX_BANDA,
      fragmentShader: FRAGMENT_BANDA,
      ...MATERIAL_COMUM,
    });
  }

  private materialPreenchimentoMarcador(lote: LoteGpu): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      uniforms: { uZoom: this.uZoom, uCorPorVertice: { value: lote.corRgba ? 1 : 0 }, uCor: { value: new THREE.Color(lote.color) }, uAlfa: { value: lote.alpha }, uTipo: { value: 3 } },
      vertexShader: VERTEX_MARCADOR,
      fragmentShader: FRAGMENT_COR,
      ...MATERIAL_COMUM,
    });
  }

  private materialHachura(lote: LoteGpu): THREE.ShaderMaterial {
    const h = lote.hatch!;
    const papel = h.papel;
    const real = h.tamanho && Number.isFinite(h.tamanho.larguraM) && Number.isFinite(h.tamanho.alturaM) && h.tamanho.larguraM > 0 && h.tamanho.alturaM > 0 ? h.tamanho : undefined;
    const dados = hatchTexture(h.kind, real);
    let textura = this.texturasHachura.get(dados);
    if (!textura) {
      textura = criarTexturaHachura(dados);
      this.texturasHachura.set(dados, textura);
    }
    const familias = dados.familias;
    const densidade = hatchDensity(h.kind, real);
    return new THREE.ShaderMaterial({
      uniforms: {
        uZoom: this.uZoom,
        uCorPorVertice: { value: lote.corRgba ? 1 : 0 },
        uCor: { value: new THREE.Color(lote.color) },
        uAlfa: { value: lote.alpha },
        uKind: { value: CODIGO_HACHURA[h.kind] },
        uEspaco: { value: real ? 1 : papel ? papel.pitchMm * (papel.escala / 1000) : HACHURA_GPU.espaco },
        uLinhaPx: { value: papel ? PISO_LINHA_PX : HACHURA_GPU.linhaPx },
        uPontoPx: { value: papel ? PISO_PONTO_PX : HACHURA_GPU.pontoPx },
        uLinhaM: { value: papel ? papel.lineMm * (papel.escala / 1000) : 0 },
        uPontoE: { value: papel ? papel.dotMm * (papel.escala / 1000) : 0 },
        uAng: { value: ((h.angulo ?? 0) * Math.PI) / 180 },
        uPitchMin: { value: real ? hatchMinPitch(h.kind, real) : 0 },
        uTamanho: { value: new THREE.Vector2(real ? real.larguraM : 0, real ? real.alturaM : 0) },
        uFam: { value: textura },
        uNFam: { value: familias },
        uDenso: { value: hatchIsDense(h.kind, real) ? 1 : 0 },
        uMedia: { value: new THREE.Vector2(densidade.lines, densidade.dots) },
        uLinhaTeto: { value: papel && h.fina ? FINA_LINHA_PX : SEM_TETO },
        uPontoTeto: { value: papel && h.fina ? FINA_PONTO_PX : SEM_TETO },
        uTipo: { value: 2 },
      },
      vertexShader: VERTEX_HACHURA,
      fragmentShader: FRAGMENT_HACHURA,
      ...MATERIAL_COMUM,
    });
  }

  setViewport(v: Viewport): void {
    const hw = v.width / 2 / v.zoom;
    const hh = v.height / 2 / v.zoom;
    this.camera.left = -hw;
    this.camera.right = hw;
    this.camera.top = hh;
    this.camera.bottom = -hh;
    this.camera.position.set(v.cx, v.cy, 10);
    this.camera.updateProjectionMatrix();
    // Zoom só muda o uniform: nenhum buffer é reescrito, os lotes já são independentes do zoom.
    this.uZoom.value = v.zoom;
  }

  setBackground(color: string): void {
    this.scene.background = new THREE.Color(color);
  }

  /**
   * Refaz uma camada: preenchimentos (com a hachura procedural), traços, faixas e marcadores. A espessura dos traços, a
   * hachura e os marcadores usam o zoom corrente no shader, então `v` só atualiza o uniform. Listas vazias limpam a camada.
   * Só a camada indicada é tocada; as malhas e os buffers que já existem são reaproveitados.
   */
  setSlot(slot: PlanSlot, fills: FillOp[], strokes: StrokeOp[], v: Viewport): void {
    this.uZoom.value = v.zoom;
    this.camadas.get(slot)!.aplicar(montarLotesAgrupados(fills, strokes));
  }

  /** Lista de desenho inteira (fundo, preenchimentos e traços) numa só troca: as camadas de sobreposição e grade ficam vazias. */
  setDrawList(dl: PlanDrawList, v: Viewport): void {
    this.setBackground(dl.background);
    for (const s of PLAN_SLOTS) this.setSlot(s, [], [], v);
    this.setSlot('fillsBase', dl.fills, [], v);
    this.setSlot('strokesBase', [], dl.strokes, v);
  }

  dispose(): void {
    for (const c of this.camadas.values()) c.dispose();
    for (const m of this.mats.values()) m.dispose();
    this.mats.clear();
    for (const t of this.texturasHachura.values()) t.dispose();
    this.texturasHachura.clear();
  }
}
