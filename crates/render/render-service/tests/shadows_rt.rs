//! F4.3: sombra do sol por raio (RT) híbrida com a CSM, e cone solar. Os testes de GPU pulam sem
//! adaptador, como `shadow_frame.rs`. A régua de IoU é o oráculo (`examples/oraculo`), incluído aqui
//! pelo caminho do arquivo, com a mesma cena e câmera.

#[allow(dead_code)]
#[path = "../examples/oraculo/cena.rs"]
mod cena;
#[allow(dead_code)]
#[path = "../examples/oraculo/trace.rs"]
mod trace;

use std::path::PathBuf;

use render_atmosphere::SkyParams;
use render_core::scene::{SceneEntity, SceneSnapshot};
use render_core::settings::{GroundMode, RenderSettings};
use render_core::{Camera, QualityPlan, Tier, Vec3};
use render_raster::params::RT_SUN_HALF_ANGLE_RAD;
use render_raster::rt::{sun_cone_directions, sun_cos_max};
use render_service::frame_graph::{Frame, FrameGraph, PassStatus};

/// Ângulo máximo entre uma direção do cone e o eixo do sol (ficha F4.3), em rad.
const CONE_MAX_ANGLE_RAD: f32 = 0.004_651;
/// Hash FNV-1a do frame de referência sem RT (`REF-praca-v1`, 320×180, prévia padrão), igual ao da
/// principal `feat/render-enscape-like` (conferido no merge): sem RT a imagem não pode mudar.
/// O valor é do primeiro frame da principal, já com o TAA (F4.5) do merge (o RT fica desligado no
/// preset `balanced`). Atualizado quando a reconstrução da posição de mundo passou a remover o jitter do
/// TAA (`world_from_depth` em `screen.wgsl`/`ao.wgsl`): o primeiro frame usa a amostra de jitter 1, então a
/// sombra CSM e o AO mudaram sub-pixel; o hash anterior era `0x8db2_a7b8_8279_ec7f`.
/// Atualizado de novo quando o plano do chão sintético desceu 1 cm (`ground.rs`, z-fighting com o topo do
/// piso em z = 0), sem outra mudança na imagem; o anterior era `0x808d_ad6f_403f_b558`.
// Atualizado em 2026-11-25: o sol passou a seguir data, hora e local (antes arco fixo 6–18 h), e o céu, a névoa
// e as nuvens entraram no grafo; a imagem de referência foi conferida visualmente antes da troca.
// 2026-11-25 (W26b): o GTAO deixou de usar o chão sintético como oclusor do projeto coplanar; anterior 0xa9a1_b685_2fce_37ed.
const HASH_REFERENCIA_SEM_RT: u64 = 0x3cd1_cd13_eab0_a321;

/// Os testes de GPU criam um `FrameGraph` cada um. Com `--test-threads=4` o llvmpipe (Vulkan
/// por software) derruba o processo com SIGSEGV ao criar e submeter vários dispositivos em
/// paralelo; a trava serializa só os testes de GPU, mantendo o paralelismo dos testes de CPU.
static GPU_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn gpu_lock() -> std::sync::MutexGuard<'static, ()> {
    GPU_LOCK.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

fn root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..")
}

fn fnv1a(bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf2_9ce4_8422_2325_u64, |hash, byte| {
        (hash ^ u64::from(*byte)).wrapping_mul(0x0000_0100_0000_01b3)
    })
}

fn hash_f32(values: &[f32]) -> u64 {
    let bytes: Vec<u8> = values.iter().flat_map(|v| v.to_le_bytes()).collect();
    fnv1a(&bytes)
}

fn settings_fixture() -> RenderSettings {
    let mut settings: RenderSettings =
        serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json")).expect("settings.default.json");
    // W14a: o hash de referência (`HASH_REFERENCIA_SEM_RT`) é do caminho neutro do pós. O default do
    // projeto traz `grade.bloom = 0,1`, que agora liga a pirâmide e mudaria os bytes por desenho;
    // este teste mede a sombra RT, então fixa o bloom em 0 (neutro).
    settings.atmosphere.grade.bloom = 0.0;
    settings
}

fn referencia() -> (SceneSnapshot, RenderSettings) {
    let raw = std::fs::read_to_string(root().join("tests/render/reference/scenes/REF-praca-v1.json")).expect("cena de referência");
    let envelope: serde_json::Value = serde_json::from_str(&raw).expect("JSON da cena");
    let snapshot: SceneSnapshot = serde_json::from_value(envelope["snapshot"].clone()).expect("snapshot render-scene/1.2");
    (snapshot, settings_fixture())
}

/// Lugar, data e hora que dão o sol de `elevation_deg` apontando para −X (oeste), pelo modelo solar do
/// projeto (`render_atmosphere::solar`): Equador, 21/03 (declinação −0,017°), à tarde o sol desce a oeste
/// passando pelo zênite, então a elevação é `90° − ângulo horário` (15° por hora depois do meio-dia).
fn settings_sol_em(elevation_deg: f64) -> RenderSettings {
    let mut settings = settings_fixture();
    settings.atmosphere.latitude = 0.0;
    settings.atmosphere.longitude = 0.0;
    settings.atmosphere.time_zone = 0;
    settings.atmosphere.date = "2026-03-21".to_owned();
    settings.atmosphere.true_north_offset = 0.0;
    settings.atmosphere.time_of_day = 12.0 + (90.0 - elevation_deg) / 15.0;
    settings.ground.mode = GroundMode::None;
    settings.shadows.enabled = true;
    // O TAA (F4.5) jitteriza a projeção a cada frame: a máscara do RT muda de frame para frame
    // por construção. Os testes de RT medem a máscara de um frame, então o padrão fixo é o sem
    // jitter (o mesmo do F4.3 antes do merge).
    settings.quality.temporal_aa = false;
    settings
}

/// Caixa com normal por face (malha para a GBuffer) — 24 vértices, 12 triângulos.
fn caixa(min: [f32; 3], max: [f32; 3]) -> (Vec<f32>, Vec<f32>, Vec<u32>) {
    let [x0, y0, z0] = min;
    let [x1, y1, z1] = max;
    let faces: [([f32; 3], [[f32; 3]; 4]); 6] = [
        ([0.0, 0.0, 1.0], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]),
        ([0.0, 0.0, -1.0], [[x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0]]),
        ([1.0, 0.0, 0.0], [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]]),
        ([-1.0, 0.0, 0.0], [[x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0]]),
        ([0.0, 1.0, 0.0], [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]]),
        ([0.0, -1.0, 0.0], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]),
    ];
    let mut positions = Vec::new();
    let mut normals = Vec::new();
    let mut indices = Vec::new();
    for (normal, corners) in faces {
        let base = (positions.len() / 3) as u32;
        for c in corners {
            positions.extend_from_slice(&c);
            normals.extend_from_slice(&normal);
        }
        // Enrolamento (0,1,2),(0,2,3); a geometria é de dupla face para o BVH, a normal é a da face.
        indices.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
    }
    (positions, normals, indices)
}

/// Plano horizontal `x0..x1` × `y0..y1` em `z`, normal para cima.
fn plano(x0: f32, x1: f32, y0: f32, y1: f32, z: f32) -> (Vec<f32>, Vec<f32>, Vec<u32>) {
    let positions = vec![x0, y0, z, x1, y0, z, x1, y1, z, x0, y1, z];
    let normals = vec![0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0];
    (positions, normals, vec![0, 1, 2, 0, 2, 3])
}

fn entidade(id: &str, malha: (Vec<f32>, Vec<f32>, Vec<u32>)) -> SceneEntity {
    let mut entity = SceneEntity::new(id, "mesh");
    entity.mesh = Some(
        serde_json::from_value(serde_json::json!({
            "hash": id,
            "positions": malha.0,
            "normals": malha.1,
            "indices": malha.2,
        }))
        .expect("malha de teste"),
    );
    entity
}

fn cena(entidades: Vec<SceneEntity>, camera: Camera) -> SceneSnapshot {
    let (mut snapshot, _) = referencia();
    snapshot.entities = entidades;
    snapshot.camera = camera;
    snapshot
}

/// Piso 40×40 com a caixa 4×4×4 centrada na origem; câmera zenital a 20 m cobrindo ±16 m em X.
fn cena_caixa() -> (SceneSnapshot, Camera) {
    let camera = zenital(Vec3::new(0.0, 0.0, 0.0), 20.0, 0.8);
    let entidades = vec![
        entidade("piso", plano(-20.0, 20.0, -20.0, 20.0, 0.0)),
        entidade("caixa", caixa([-2.0, -2.0, 0.0], [2.0, 2.0, 4.0])),
    ];
    (cena(entidades, camera), camera)
}

/// Câmera olhando para baixo, a `altura` acima de `centro`, com `fov_y` em rad.
fn zenital(centro: Vec3, altura: f32, fov_y: f32) -> Camera {
    let mut camera = Camera::look_at(Vec3::new(centro.x, centro.y, centro.z + altura), centro, Vec3::new(0.0, 1.0, 0.0));
    camera.fov_y = fov_y;
    camera
}

/// Pixel (x, y) da projeção do ponto de mundo `p` na câmera, em tela `w × h`.
fn pixel_de(camera: &Camera, p: [f32; 3], w: u32, h: u32) -> (usize, usize) {
    let view = camera.view_matrix().expect("view");
    let v = view.transform_point(Vec3::new(p[0], p[1], p[2]));
    let ndc = camera.project_view_to_ndc(v, w as f32 / h as f32, true).expect("ndc");
    let x = ((ndc.x * 0.5 + 0.5) * w as f32).floor().clamp(0.0, w as f32 - 1.0) as usize;
    let y = ((0.5 - ndc.y * 0.5) * h as f32).floor().clamp(0.0, h as f32 - 1.0) as usize;
    (x, y)
}

fn plano_quadro(samples: u32) -> QualityPlan {
    let mut plan = QualityPlan::for_tier(Tier::High);
    plan.rt_shadow_samples = samples;
    plan
}

/// Direção do sol (para o sol) do modelo de céu com estas configurações.
fn sol(settings: &RenderSettings) -> [f32; 3] {
    SkyParams::from_settings(settings).sun_direction
}

/// Roda um frame com `samples` raios e devolve a máscara `shadow.rt` (visibilidade por pixel).
fn mascara(graph: &mut FrameGraph, snapshot: &SceneSnapshot, settings: &RenderSettings, samples: u32) -> Vec<f32> {
    let frame: Frame = graph
        .run_frame_with_plan(snapshot, &snapshot.camera, settings, &plano_quadro(samples))
        .expect("frame");
    assert_eq!(status_de(&frame, "shadows-rt"), PassStatus::Executed, "o RT deveria executar");
    graph.debug_shadow_rt().expect("máscara do RT")
}

fn status_de(frame: &Frame, id: &str) -> PassStatus {
    frame.stats.passes.iter().find(|pass| pass.id == id).expect("nó do grafo").status
}

fn grafo(w: u32, h: u32) -> Option<FrameGraph> {
    match FrameGraph::new(w, h) {
        Ok(graph) => Some(graph),
        Err(error) => {
            eprintln!("shadows_rt: teste ignorado — sem GPU/wgpu nesta máquina ({error})");
            None
        }
    }
}

// ---------------------------------------------------------------- cone solar (sem GPU)

#[test]
fn cone_um_raio_e_o_eixo_exato() {
    let axis = [0.0, 0.6, 0.8];
    assert_eq!(sun_cone_directions(axis, 1, 0.3, sun_cos_max()), vec![axis]);
}

#[test]
fn cone_oito_raios_cobrem_o_meio_angulo_e_a_media_e_o_eixo() {
    let axis = [0.6_f32, 0.0, 0.8];
    let dirs = sun_cone_directions(axis, 8, 0.37, sun_cos_max());
    assert_eq!(dirs.len(), 8);
    let mut maior = 0.0_f32;
    let mut soma = [0.0_f32; 3];
    for d in &dirs {
        let len = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt();
        assert!((len - 1.0).abs() < 1e-5, "direção não unitária: {len}");
        let cos = (d[0] * axis[0] + d[1] * axis[1] + d[2] * axis[2]) / len;
        maior = maior.max(cos.clamp(-1.0, 1.0).acos());
        for k in 0..3 {
            soma[k] += d[k] / len;
        }
    }
    assert!(maior <= CONE_MAX_ANGLE_RAD, "ângulo máximo {maior} acima de 0,004651 rad");
    assert!(maior > 0.5 * RT_SUN_HALF_ANGLE_RAD, "as amostras não cobrem o cone: {maior}");
    // Média das direções ≈ eixo (pares de φ opostos anulam a parte transversal).
    let media = [soma[0] / 8.0, soma[1] / 8.0, soma[2] / 8.0];
    let m_len = (media[0] * media[0] + media[1] * media[1] + media[2] * media[2]).sqrt();
    let angulo = ((media[0] * axis[0] + media[1] * axis[1] + media[2] * axis[2]) / m_len).clamp(-1.0, 1.0).acos();
    assert!(angulo < 1e-4, "média fora do eixo: {angulo} rad");
}

#[test]
fn cone_uniforme_em_angulo_solido_com_1024_raios() {
    let axis = [0.0_f32, 0.0, 1.0];
    let cos_max = sun_cos_max();
    let dirs = sun_cone_directions(axis, 1024, 0.11, cos_max);
    let bins = 10;
    let mut conta = vec![0_u32; bins];
    for d in &dirs {
        let z = d[2].clamp(cos_max, 1.0);
        let k = (((z - cos_max) / (1.0 - cos_max)) * bins as f32).floor().clamp(0.0, bins as f32 - 1.0) as usize;
        conta[k] += 1;
    }
    let min = *conta.iter().min().expect("bins") as f32;
    let max = *conta.iter().max().expect("bins") as f32;
    assert!(min > 0.0 && max / min <= 1.2, "bins de áreas iguais desiguais: {conta:?}");
}

// ---------------------------------------------------------------- GPU

#[test]
fn sem_rt_a_imagem_e_bit_a_bit_a_de_referencia() {
    let _guard = gpu_lock();
    let Some(mut graph) = grafo(320, 180) else { return };
    let (snapshot, settings) = referencia();
    let frame = graph.run_frame(&snapshot, &snapshot.camera, &settings).expect("frame");
    assert_eq!(fnv1a(&frame.pixels), HASH_REFERENCIA_SEM_RT, "a regressão sem RT mudou os bytes");
}

#[test]
fn rt_executa_so_em_high_e_still() {
    let _guard = gpu_lock();
    let Some(mut graph) = grafo(320, 180) else { return };
    let (snapshot, mut settings) = referencia();
    settings.quality.preview = render_core::settings::PreviewQuality::High;
    settings.shadows.quality = render_core::settings::QualityLevel::High;
    let high = graph.run_frame(&snapshot, &snapshot.camera, &settings).expect("frame high");
    assert_eq!(status_de(&high, "shadows-rt"), PassStatus::Executed);
    assert_eq!(high.stats.shadow_rt_rays, 320 * 180, "um raio por pixel no high");

    // O still (captura) liga o RT com 8 raios, mesmo com a prévia em `balanced`.
    let capture = graph
        .run_frame_with_plan(&snapshot, &snapshot.camera, &settings, &QualityPlan::for_capture(&settings))
        .expect("frame capture");
    assert_eq!(status_de(&capture, "shadows-rt"), PassStatus::Executed, "o still deveria executar o RT");
    assert_eq!(capture.stats.shadow_rt_rays, 320 * 180 * 8, "oito raios por pixel no still");

    settings.quality.preview = render_core::settings::PreviewQuality::Balanced;
    let medium = graph.run_frame(&snapshot, &snapshot.camera, &settings).expect("frame medium");
    assert_eq!(
        status_de(&medium, "shadows-rt"),
        PassStatus::NoOp("RT da sombra só em high e still (preset atual sem RT)")
    );
    assert_eq!(medium.stats.shadow_rt_rays, 0);

    settings.shadows.enabled = false;
    let dark = graph.run_frame(&snapshot, &snapshot.camera, &settings).expect("frame sem sombra");
    assert_eq!(status_de(&dark, "shadows-rt"), PassStatus::NoOp("sombras desligadas"));
}

#[test]
fn umbra_e_sol_no_piso() {
    let _guard = gpu_lock();
    let Some(mut graph) = grafo(256, 144) else { return };
    let (snapshot, camera) = cena_caixa();
    let settings = settings_sol_em(45.0);
    let s = sol(&settings);
    assert!(
        (s[0] + std::f32::consts::FRAC_1_SQRT_2).abs() < 2e-3 && s[1].abs() < 2e-3 && (s[2] - std::f32::consts::FRAC_1_SQRT_2).abs() < 2e-3,
        "sol a 45°: {s:?}"
    );
    let m = mascara(&mut graph, &snapshot, &settings, 8);
    // Umbra: 4 m do centro da caixa do lado oposto ao sol (a 45° a sombra cobre x ∈ [2, 6] m).
    let umbra = [4.0, 0.0, 0.0];
    let sol_piso = [8.0, 0.0, 0.0];
    let (ux, uy) = pixel_de(&camera, umbra, 256, 144);
    let (lx, ly) = pixel_de(&camera, sol_piso, 256, 144);
    let vu = m[uy * 256 + ux];
    let vl = m[ly * 256 + lx];
    assert!(vu < 0.05, "umbra com visibilidade {vu}");
    assert!(vl > 0.95, "ao sol com visibilidade {vl}");
}

#[test]
fn lado_oposto_ao_sol_umbra_perto_e_sol_longe() {
    let _guard = gpu_lock();
    let Some(mut graph) = grafo(256, 144) else { return };
    let (snapshot, camera) = cena_caixa();
    let settings = settings_sol_em(45.0);
    let m = mascara(&mut graph, &snapshot, &settings, 8);
    // Sombra da caixa para +X: r ∈ [2, 6] m do centro. Perto (4 m) é umbra; longe (12 m) é sol.
    let (px, py) = pixel_de(&camera, [4.0, 0.0, 0.0], 256, 144);
    let (qx, qy) = pixel_de(&camera, [12.0, 0.0, 0.0], 256, 144);
    assert!(m[py * 256 + px] < 0.05, "4 m do lado oposto deveria ser umbra: {}", m[py * 256 + px]);
    assert!(m[qy * 256 + qx] > 0.95, "12 m do lado oposto deveria ser sol: {}", m[qy * 256 + qx]);
}

#[test]
fn concorda_com_o_oraculo_iou_maior_que_09() {
    let _guard = gpu_lock();
    let Some(mut graph) = grafo(256, 144) else { return };
    let (snapshot, camera) = cena_caixa();
    let settings = settings_sol_em(45.0);
    let rt = mascara(&mut graph, &snapshot, &settings, 8);
    let scene = cena::Scene::from_snapshot(&snapshot).expect("cena do oráculo");
    let rig = trace::CameraRig::from_camera(&camera, 256, 144).expect("câmera do oráculo");
    let sun = trace::Sun::new(sol(&settings), [1.0, 1.0, 1.0], RT_SUN_HALF_ANGLE_RAD);
    let oraculo = trace::sun_visibility_map(&scene, &rig, &sun, 256, 144, 256, 7);
    let (mut inter, mut uniao, mut n_rt, mut n_or) = (0_u32, 0_u32, 0_u32, 0_u32);
    for (a, b) in rt.iter().zip(&oraculo) {
        let (sa, sb) = (*a < 0.5, *b < 0.5);
        inter += u32::from(sa && sb);
        uniao += u32::from(sa || sb);
        n_rt += u32::from(sa);
        n_or += u32::from(sb);
    }
    let iou = inter as f32 / uniao.max(1) as f32;
    eprintln!("IoU RT×oráculo = {iou:.4} (interseção {inter}, união {uniao}; sombra RT {n_rt} px, oráculo {n_or} px)");
    assert!(uniao > 500, "sombra pequena demais para medir: {uniao} px");
    assert!(iou >= 0.90, "IoU {iou} abaixo de 0,90");
}

/// Mede a largura (em m) da zona 0,05 < v < 0,95 na linha central da janela de 0,8 m centrada na
/// borda de sombra de uma placa de altura `h`.
fn largura_da_penumbra(h: f32) -> f32 {
    let (w, hgt) = (1024_u32, 1024_u32);
    let mut graph = grafo(w, hgt).expect("GPU");
    let settings = settings_sol_em(45.0);
    let s = sol(&settings);
    // Placa x∈[−20, 0] em z=h: a borda de sombra no piso fica em x = h·|s_x|/s_z.
    let borda = h * (s[0].abs() / s[2]);
    let placa = entidade("placa", caixa([-20.0, -20.0, h], [0.0, 20.0, h + 0.2]));
    let piso = entidade("piso", plano(-40.0, 40.0, -40.0, 40.0, 0.0));
    let camera = zenital(Vec3::new(borda, 0.0, 0.0), 10.0, 2.0 * (0.4_f32 / 10.0).atan());
    let snapshot = cena(vec![piso, placa], camera);
    let m = mascara(&mut graph, &snapshot, &settings, 8);
    let linha = &m[(hgt as usize / 2) * w as usize..(hgt as usize / 2 + 1) * w as usize];
    let zona = linha.iter().filter(|&&v| v > 0.05 && v < 0.95).count();
    let metros_por_pixel = 0.8 / w as f32;
    zona as f32 * metros_por_pixel
}

#[test]
fn penumbra_cresce_com_a_distancia_do_bloqueador() {
    let _guard = gpu_lock();
    if grafo(8, 8).is_none() {
        return;
    }
    let perto = largura_da_penumbra(2.0);
    let longe = largura_da_penumbra(8.0);
    eprintln!("penumbra: 2 m = {perto:.4} m, 8 m = {longe:.4} m");
    assert!(perto > 0.0, "sem penumbra a 2 m");
    assert!(longe / perto >= 1.5, "razão {} abaixo de 1,5", longe / perto);
}

#[test]
fn determinismo_tres_vezes() {
    let _guard = gpu_lock();
    let Some(mut graph) = grafo(256, 144) else { return };
    let (snapshot, _camera) = cena_caixa();
    let settings = settings_sol_em(45.0);
    let a = hash_f32(&mascara(&mut graph, &snapshot, &settings, 8));
    let b = hash_f32(&mascara(&mut graph, &snapshot, &settings, 8));
    let c = hash_f32(&mascara(&mut graph, &snapshot, &settings, 8));
    assert_eq!(a, b);
    assert_eq!(b, c);
}

#[test]
fn bvh_nao_e_reconstruido_sem_mudar_a_cena() {
    let _guard = gpu_lock();
    let Some(mut graph) = grafo(128, 72) else { return };
    let (snapshot, _camera) = cena_caixa();
    let settings = settings_sol_em(45.0);
    for _ in 0..10 {
        mascara(&mut graph, &snapshot, &settings, 1);
    }
    assert_eq!(graph.debug_rt_builds(), 1, "o BVH deveria ser construído uma única vez em 10 frames");
    // Mudar a geometria (a caixa sobe 1 m) reconstrói o BVH.
    let mut mudada = snapshot.clone();
    mudada.entities[1] = entidade("caixa", caixa([-2.0, -2.0, 1.0], [2.0, 2.0, 5.0]));
    mascara(&mut graph, &mudada, &settings, 1);
    assert_eq!(graph.debug_rt_builds(), 2, "mudança de geometria deveria reconstruir o BVH");
}

/// Largura (m) da penumbra na linha central, como em `largura_da_penumbra`, mas com o preset Alta da
/// prévia: 1 raio por pixel e TAA ligado. A máscara é a média de 16 quadros (o histórico do TAA).
fn largura_da_penumbra_alta(h: f32) -> f32 {
    let (w, hgt) = (1024_u32, 1024_u32);
    let mut graph = grafo(w, hgt).expect("GPU");
    let mut settings = settings_sol_em(45.0);
    settings.quality.temporal_aa = true;
    let s = sol(&settings);
    let borda = h * (s[0].abs() / s[2]);
    let placa = entidade("placa", caixa([-20.0, -20.0, h], [0.0, 20.0, h + 0.2]));
    let piso = entidade("piso", plano(-40.0, 40.0, -40.0, 40.0, 0.0));
    let camera = zenital(Vec3::new(borda, 0.0, 0.0), 10.0, 2.0 * (0.4_f32 / 10.0).atan());
    let snapshot = cena(vec![piso, placa], camera);
    let quadros = 16;
    let mut soma = vec![0.0_f32; (w * hgt) as usize];
    for _ in 0..quadros {
        let m = mascara(&mut graph, &snapshot, &settings, 1);
        for (acc, v) in soma.iter_mut().zip(&m) {
            *acc += v;
        }
    }
    let linha = &soma[(hgt as usize / 2) * w as usize..(hgt as usize / 2 + 1) * w as usize];
    let n = quadros as f32;
    let zona = linha.iter().filter(|&&v| v / n > 0.05 && v / n < 0.95).count();
    zona as f32 * (0.8 / w as f32)
}

/// Regressão da sombra "reta e feia" do preset Alta: com 1 raio por pixel o cone era o eixo exato
/// (binário) e, no `min(RT, CSM)`, escondia a penumbra da CSM. A penumbra tem que existir e crescer com a
/// distância do bloqueador (razão ≥ 1,5 entre 8 m e 2 m, `SPEC-GI-RT-SOMBRAS §7.4`).
#[test]
fn alta_com_um_raio_tem_penumbra_que_cresce_com_a_distancia() {
    let _guard = gpu_lock();
    if grafo(8, 8).is_none() {
        return;
    }
    let perto = largura_da_penumbra_alta(2.0);
    let longe = largura_da_penumbra_alta(8.0);
    eprintln!("penumbra Alta 1 raio: 2 m = {perto:.4} m, 8 m = {longe:.4} m");
    // Com sharpness 0,5: tan θ = 0,0275. A 2 m (sol a 45°) a faixa 5–95 % mede ≈ 0,13 m; o limite 0,05 m
    // está bem acima de um degrau binário (≈ 0,001 m).
    assert!(perto > 0.05, "penumbra de {perto} m a 2 m: sombra dura");
    assert!(longe / perto >= 1.5, "razão {} abaixo de 1,5", longe / perto);
}
