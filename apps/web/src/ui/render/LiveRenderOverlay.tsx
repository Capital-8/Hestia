import { useEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { view3dOf, type Id, type Project } from '@hestia/model';
import { ModelScene } from '@hestia/render';
import { editor, useProjectVersion } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { useRenderLive } from '../../editor/renderLive.ts';
import { useUi } from '../../editor/state.ts';
import { texturas3d } from '../../editor/texturas3d.ts';
import { criarMontagemVista3d } from '../montagem3dProgressiva.ts';

/** Sem ocultos nem revelados: o render de apresentação mostra a construção inteira. */
const NADA: ReadonlySet<Id> = new Set();

/** Céu padrão da apresentação (o render usa uma cor de fundo clara, não o fundo do tema de edição). */
const CEU = '#a9c7e6';

/**
 * Projeto "visto pelo render": vista 3D realista, sem arestas, com sombras e o sol escolhido. Só serve ao desenho;
 * nunca é gravado. A identidade de `elements`/`levels` é preservada para a montagem aproveitar os níveis já prontos.
 */
function projetoDeRender(p: Project, sunAzimuth: number, sunElevation: number): Project {
  const v = view3dOf(p);
  return {
    ...p,
    view3d: {
      ...v,
      style: 'realistic',
      shadows: true,
      edges: false,
      background: CEU,
      sunAzimuth,
      sunElevation,
      showLevels: false,
    },
  };
}

/**
 * Render ao vivo no princípio do Enscape: uma janela de apresentação ligada à cena atual, com sol, exposição e câmera
 * próprios, sem exportar o modelo. WebGL2 + pós-processamento (bloom/tonemap) nesta primeira fatia.
 */
export function LiveRenderOverlay(): ReactElement | null {
  const aberto = useRenderLive((s) => s.aberto);
  return aberto ? <RenderLivePanel /> : null;
}

function RenderLivePanel(): ReactElement {
  const { t } = useT();
  const version = useProjectVersion();
  const fechar = useRenderLive((s) => s.fechar);
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const modelRef = useRef<ModelScene | null>(null);
  const montagemRef = useRef<ReturnType<typeof criarMontagemVista3d> | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const composerRef = useRef<EffectComposer | null>(null);
  const groundRef = useRef<THREE.Mesh | null>(null);
  const resizeRef = useRef<(() => void) | null>(null);
  const precisaRef = useRef(true);
  const enquadrouRef = useRef(false);
  const geracaoRef = useRef<number>(-1);
  const exposureRef = useRef(1);
  const [sunAz, setSunAz] = useState(() => view3dOf(editor.project).sunAzimuth);
  const [sunEl, setSunEl] = useState(() => view3dOf(editor.project).sunElevation);
  const [exposure, setExposure] = useState(1);
  const [qualidade, setQualidade] = useState<'rascunho' | 'alta'>('rascunho');
  const [pronto, setPronto] = useState(false);

  // Backend, cena e laço de desenho. O render tem GPU própria: a vista de edição continua montada por baixo.
  useEffect(() => {
    const canvas = canvasRef.current;
    const host = hostRef.current;
    if (!canvas || !host) return;

    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = exposureRef.current;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    rendererRef.current = renderer;

    const model = new ModelScene();
    model.texturas = texturas3d;
    modelRef.current = model;

    // Chão neutro de apresentação: o chão do `ModelScene` é só de sombra (transparente); aqui o piso precisa aparecer.
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(600, 600),
      new THREE.MeshStandardMaterial({ color: 0x9d9c96, roughness: 0.95, metalness: 0 }),
    );
    ground.receiveShadow = true;
    ground.position.z = -0.05;
    groundRef.current = ground;
    model.scene.add(ground);

    // Céu de apresentação: gradiente vertical atrás do modelo, independente do fundo do tema de edição.
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(900, 32, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          topo: { value: new THREE.Color('#6fa8dc') },
          base: { value: new THREE.Color('#e6eef6') },
        },
        vertexShader: 'varying vec3 vPos; void main() { vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: 'uniform vec3 topo; uniform vec3 base; varying vec3 vPos; void main() { float h = clamp(normalize(vPos).z * 0.5 + 0.5, 0.0, 1.0); gl_FragColor = vec4(mix(base, topo, pow(h, 1.4)), 1.0); }',
      }),
    );
    sky.frustumCulled = false;
    sky.renderOrder = -1;
    model.scene.add(sky);

    const montagem = criarMontagemVista3d(model, (id) => editor.resolved(id), (id) => editor.resolucaoPronta(id));
    montagemRef.current = montagem;

    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(model.scene, model.orbit.camera));
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.22, 0.35, 0.85));
    composer.addPass(new OutputPass());
    composerRef.current = composer;

    const resize = (): void => {
      const r = host.getBoundingClientRect();
      const w = Math.max(1, Math.round(r.width));
      const h = Math.max(1, Math.round(r.height));
      renderer.setSize(w, h, false);
      composer.setSize(w, h);
      model.orbit.setAspect(w, h);
      precisaRef.current = true;
    };
    resizeRef.current = resize;
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    resize();

    let arrasto: { x: number; y: number; botao: number } | null = null;
    const aoDescer = (e: PointerEvent): void => {
      arrasto = { x: e.clientX, y: e.clientY, botao: e.button };
      canvas.setPointerCapture(e.pointerId);
      e.preventDefault();
    };
    const aoMover = (e: PointerEvent): void => {
      if (!arrasto) return;
      const dx = e.clientX - arrasto.x;
      const dy = e.clientY - arrasto.y;
      arrasto.x = e.clientX;
      arrasto.y = e.clientY;
      if (arrasto.botao === 0) model.orbit.orbit(dx, dy);
      else model.orbit.pan(dx, dy);
      precisaRef.current = true;
    };
    const aoSoltar = (e: PointerEvent): void => {
      arrasto = null;
      if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    };
    const aoRolar = (e: WheelEvent): void => {
      e.preventDefault();
      model.orbit.zoom(e.deltaY);
      precisaRef.current = true;
    };
    const semMenu = (e: Event): void => e.preventDefault();
    canvas.addEventListener('pointerdown', aoDescer);
    canvas.addEventListener('pointermove', aoMover);
    canvas.addEventListener('pointerup', aoSoltar);
    canvas.addEventListener('pointercancel', aoSoltar);
    canvas.addEventListener('wheel', aoRolar, { passive: false });
    canvas.addEventListener('contextmenu', semMenu);

    let raf = 0;
    const laco = (): void => {
      raf = requestAnimationFrame(laco);
      if (!precisaRef.current) return;
      precisaRef.current = false;
      const m = modelRef.current;
      const r = rendererRef.current;
      const c = composerRef.current;
      if (!m || !r || !c) return;
      try {
        r.toneMappingExposure = exposureRef.current;
        m.sombra.aplicar(r, false);
        c.render();
      } catch {
        // Bloom/RT pode falhar em GPUs antigas: o render direto mantém a janela utilizável.
        try {
          r.render(m.scene, m.orbit.camera);
        } catch {
          /* contexto perdido: o fechamento libera os recursos */
        }
      }
    };
    raf = requestAnimationFrame(laco);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      canvas.removeEventListener('pointerdown', aoDescer);
      canvas.removeEventListener('pointermove', aoMover);
      canvas.removeEventListener('pointerup', aoSoltar);
      canvas.removeEventListener('pointercancel', aoSoltar);
      canvas.removeEventListener('wheel', aoRolar);
      canvas.removeEventListener('contextmenu', semMenu);
      montagem.cancelar();
      composer.dispose();
      model.scene.remove(ground);
      model.scene.remove(sky);
      ground.geometry.dispose();
      (ground.material as THREE.Material).dispose();
      sky.geometry.dispose();
      (sky.material as THREE.Material).dispose();
      model.dispose();
      renderer.dispose();
      rendererRef.current = null;
      composerRef.current = null;
      modelRef.current = null;
      montagemRef.current = null;
      resizeRef.current = null;
    };
  }, []);

  // Projeto, sol e nível: atualiza a cena e força um quadro. `elements`/`levels` continuam os mesmos, então a montagem
  // só reaplica a vista (sem re-resolver os níveis) quando muda apenas o sol.
  useEffect(() => {
    const model = modelRef.current;
    const montagem = montagemRef.current;
    if (!model || !montagem) return;
    // Projeto novo ou aberto: a câmera de outro projeto não serve para este; reenquadra uma vez.
    if (geracaoRef.current !== editor.geracaoDoProjeto) {
      geracaoRef.current = editor.geracaoDoProjeto;
      enquadrouRef.current = false;
    }
    setPronto(false);
    const proj = projetoDeRender(editor.project, sunAz, sunEl);
    montagem.atualizar(proj, { edges: false, shadows: true, dark: false, hidden: NADA, revealed: NADA }, useUi.getState().levelId);
    model.modoApresentacao(true);
    montagem.montarTudo();

    const caixa = model.bounds();
    if (!caixa.isEmpty()) {
      const centro = caixa.getCenter(new THREE.Vector3());
      const tamanho = caixa.getSize(new THREE.Vector3()).length();
      const ground = groundRef.current;
      if (ground) {
        const escala = Math.max(200, tamanho * 4) / 600;
        ground.scale.setScalar(escala);
        ground.position.set(centro.x, centro.y, caixa.min.z - 0.03);
      }
      if (!enquadrouRef.current) {
        model.orbit.fit(caixa);
        enquadrouRef.current = true;
      }
    }
    precisaRef.current = true;
    setPronto(true);
  }, [version, sunAz, sunEl]);

  useEffect(() => {
    exposureRef.current = exposure;
    const r = rendererRef.current;
    if (r) r.toneMappingExposure = exposure;
    precisaRef.current = true;
  }, [exposure]);

  useEffect(() => {
    const r = rendererRef.current;
    if (!r) return;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, qualidade === 'alta' ? 2 : 1));
    resizeRef.current?.();
    precisaRef.current = true;
  }, [qualidade]);

  const salvar = (): void => {
    const r = rendererRef.current;
    const c = composerRef.current;
    const m = modelRef.current;
    if (!r || !c || !m) return;
    r.toneMappingExposure = exposureRef.current;
    m.sombra.aplicar(r, false);
    c.render();
    r.domElement.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'render.png';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, 'image/png');
  };

  const botao: CSSProperties = { background: '#1d2733', color: '#e8eef5', border: '1px solid #33465a', borderRadius: 6, padding: '4px 10px', cursor: 'pointer' };
  const campo: CSSProperties = { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#c9d5e1' };

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 3000, display: 'flex', flexDirection: 'column', background: '#0b0f14' }}>
      <header style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '8px 14px', background: '#111820', borderBottom: '1px solid #243244', color: '#e8eef5', flexWrap: 'wrap' }}>
        <strong style={{ fontSize: 14 }}>{t('rl_title')}</strong>
        <span style={{ fontSize: 11, padding: '2px 7px', borderRadius: 999, background: pronto ? '#17452c' : '#4a3410', color: pronto ? '#8be0a8' : '#f3c969' }}>
          {pronto ? t('rl_ready') : t('rl_loading')}
        </span>
        <label style={campo}>
          {t('rl_sun')}
          <input type="range" min={-360} max={360} step={5} value={sunAz} onChange={(e) => setSunAz(Number(e.target.value))} />
          <span>{t('rl_azimuth')} {sunAz}°</span>
        </label>
        <label style={campo}>
          <input type="range" min={1} max={90} step={5} value={sunEl} onChange={(e) => setSunEl(Number(e.target.value))} />
          <span>{t('rl_elevation')} {sunEl}°</span>
        </label>
        <label style={campo}>
          {t('rl_exposure')}
          <input type="range" min={0.2} max={2.5} step={0.1} value={exposure} onChange={(e) => setExposure(Number(e.target.value))} />
          <span>{exposure.toFixed(1)}</span>
        </label>
        <label style={campo}>
          {t('rl_quality')}
          <select value={qualidade} onChange={(e) => setQualidade(e.target.value === 'alta' ? 'alta' : 'rascunho')} style={{ background: '#1d2733', color: '#e8eef5', border: '1px solid #33465a', borderRadius: 4 }}>
            <option value="rascunho">{t('rl_draft')}</option>
            <option value="alta">{t('rl_high')}</option>
          </select>
        </label>
        <span style={{ flex: 1 }} />
        <button type="button" style={botao} onClick={salvar}>{t('rl_save')}</button>
        <button type="button" style={botao} onClick={fechar} title={t('rl_close')} aria-label={t('rl_close')}>×</button>
      </header>
      <div ref={hostRef} style={{ position: 'relative', flex: 1, minHeight: 0, overflow: 'hidden' }}>
        <canvas ref={canvasRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block', cursor: 'grab' }} />
        <div style={{ position: 'absolute', left: 16, bottom: 14, fontSize: 12, color: '#dfe8f2', background: 'rgba(10, 16, 24, 0.55)', padding: '6px 10px', borderRadius: 6, pointerEvents: 'none' }}>
          {t('rl_hint')}
        </div>
      </div>
    </div>
  );
}
