//! Ligação de produção do DDGI em espaço de mundo no frame graph (`ddgi_link.rs`, W37).
//!
//! Mantém o volume `16×16×8` (`2.048` sondas) entre quadros e o atualiza por fatias cíclicas,
//! adaptando o orçamento ao estado da câmera (andando × parada × captura) e disparando histerese
//! rápida quando sol ou luminárias mudam sem reiniciar o volume para preto.

use crate::caixas_mudanca::{uniao, Caixa};
use render_atmosphere::SkyParams;
use render_core::scene::SceneHash;
use render_core::{Tier, Vec3};
use render_raster::ddgi::{DdgiCompositeInputs, DdgiFrameDesc, DdgiPass, DdgiTraceInputs};
use render_raster::ddgi_cpu::DdgiGrid;
use render_raster::params::{
    DDGI_BOUNCE_WARMUP_PASSES, DDGI_CAPTURE_PASSES, DDGI_HYSTERESIS_FAST, DDGI_HYSTERESIS_STEADY, DDGI_INTERIOR_RECENTER_STEPS, DDGI_PROBES_CAPTURE,
    DDGI_PROBES_HIGH, DDGI_PROBES_MOVING, DDGI_PROBES_STILL, DDGI_RAYS_CAPTURE, DDGI_RAYS_HIGH, DDGI_RAYS_MOVING, DDGI_RAYS_STILL,
};
use render_raster::{FrameTargets, GpuContext};

// fonte: câmera em prévia W37 — abaixo de 1 mm entre quadros consecutivos é tratada como parada.
const DDGI_CAMERA_STILL_EPS_M: f32 = 1e-3;
// fonte: histerese de grade W37 — só reinicia o volume quando a câmera anda mais que 1 passo da grade fora do miolo.
const DDGI_GRID_RECENTER_STEPS: f32 = 1.0;
// fonte: histerese rápida de iluminação W37 — diferença > 0,04 na assinatura normalizada aciona adaptação rápida.
const DDGI_LIGHT_CHANGE_EPS: f32 = 0.04;
// fonte: contagem de passes W37 (rodada 2) — converge 6 passadas completas antes de parar `settling` (~576 raios/sonda).
const DDGI_MIN_SETTLED_PASSES: u32 = 6;

/// Raios por sonda após o divisor do orçamento W60 (`1` mantém, `4` deixa ¼; nunca zero).
#[must_use]
pub const fn ddgi_rays_with_divisor(rays: u32, divisor: u32) -> u32 {
    let divisor = if divisor == 0 { 1 } else { divisor };
    let rays = rays / divisor;
    if rays == 0 {
        1
    } else {
        rays
    }
}

/// Orçamento `(sondas, raios_por_sonda)` deste frame segundo o preset e o movimento da câmera.
#[must_use]
pub const fn ddgi_step_budget(tier: Tier, camera_moving: bool) -> (u32, u32) {
    match tier {
        Tier::Draft => (0, 0),
        Tier::Medium if camera_moving => (DDGI_PROBES_MOVING, DDGI_RAYS_MOVING),
        Tier::Medium => (DDGI_PROBES_STILL, DDGI_RAYS_STILL),
        Tier::High | Tier::Ultra => (DDGI_PROBES_HIGH, DDGI_RAYS_HIGH),
        Tier::Capture => (DDGI_PROBES_CAPTURE, DDGI_RAYS_CAPTURE),
    }
}

/// Parâmetros de cena/luz de um passo do DDGI fornecidos pelo `FrameGraph`.
#[derive(Debug, Clone)]
pub struct DdgiSceneLighting<'a> {
    pub scene_hash: &'a SceneHash,
    pub scene_bounds: ([f32; 3], [f32; 3]),
    pub camera_pos: Vec3,
    /// Câmera dentro de um volume fechado (de dia ou de noite): as sondas se concentram ao redor dela.
    pub enclosed: bool,
    pub sky: &'a SkyParams,
    pub night: f32,
    pub light_night_boost: f32,
    pub ambient_strength: f32,
    /// Multiplicador global da luz rebatida (W68; `1` = comportamento anterior).
    // spec: ficha W68 §"Campos novos" — `lighting.giIntensity`.
    pub gi_scale: f32,
    pub point_light_count: u32,
    pub ground_enabled: bool,
    pub ground_color: [f32; 3],
}

/// Estado persistente do volume DDGI no `FrameGraph`.
pub struct DdgiLink {
    pass: DdgiPass,
    grid: Option<DdgiGrid>,
    scene_hash: Option<SceneHash>,
    cursor: u32,
    pass_progress: u32,
    full_passes_done: u32,
    /// Passo da prévia ao vivo: o interior por completar usa a sequência fixa. A captura mantém o orçamento dela.
    pub(crate) sequencia_previa: bool,
    /// A luz mudou no último passo: a conta recomeça no primeiro passo em que ela parar de mudar.
    luz_mudando: bool,
    /// O volume de interior acabou de fechar: o que a imagem acumulou antes disso usava luz antiga ou incompleta.
    fechou: bool,
    /// Chaves da geometria e das superfícies vistas pelas sondas (texturas podem chegar depois da cena).
    superficies: Option<(u64, u64)>,
    /// Onde a geometria mudou desde a luz que está na tela.
    mudancas: [Option<Caixa>; 2],
    last_camera_pos: Option<Vec3>,
    last_lighting_sig: Option<[f32; 6]>,
    fast_adapt_probes: u32,
    frame_counter: u32,
}

impl DdgiLink {
    /// Cria o volume DDGI na GPU (atlas 2D + buffers).
    pub fn new(gpu: &GpuContext, frame_layout: &wgpu::BindGroupLayout) -> Result<Self, String> {
        let pass = DdgiPass::new(&gpu.device, &gpu.queue, frame_layout)?;
        Ok(Self {
            pass,
            grid: None,
            scene_hash: None,
            cursor: 0,
            pass_progress: 0,
            full_passes_done: 0,
            sequencia_previa: false,
            luz_mudando: false,
            fechou: false,
            superficies: None,
            mudancas: [None; 2],
            last_camera_pos: None,
            last_lighting_sig: None,
            fast_adapt_probes: 0,
            frame_counter: 0,
        })
    }

    /// Todas as luzes do projeto para os raios das sondas (ver `DdgiPass::upload_probe_lights`).
    pub fn upload_probe_lights(&self, queue: &wgpu::Queue, lights: &[render_core::scene::SceneLight]) {
        self.pass.upload_probe_lights(queue, lights);
    }

    /// Bytes em texturas GPU (para `gpu.texture_bytes`).
    #[must_use]
    pub const fn texture_bytes(&self) -> u64 {
        self.pass.texture_bytes()
    }

    /// Liga a coleta difusa por raio da prévia parada na composição (`None` = só sondas).
    pub fn set_idle_diffuse_view(&mut self, view: Option<wgpu::TextureView>) {
        self.pass.set_idle_diffuse_view(view);
    }

    /// A geometria nova difere da anterior nestas caixas (o que saiu, o que entrou); vale até a luz nova entrar.
    pub fn notar_mudanca(&mut self, caixas: [Option<Caixa>; 2]) {
        for (acumulada, nova) in self.mudancas.iter_mut().zip(caixas) {
            if let Some(nova) = nova {
                *acumulada = Some(uniao(*acumulada, nova));
            }
        }
    }

    /// Entrega à composição as caixas em que a luz mostrada não vale; `pendente` = sondas ainda sem a geometria nova.
    pub fn atualizar_defasagem(&mut self, queue: &wgpu::Queue, pendente: bool) {
        if !pendente && !self.pass.exibindo_copia() {
            self.mudancas = [None; 2];
        }
        let caixas: Vec<Caixa> = self.mudancas.iter().flatten().copied().collect();
        self.pass.definir_defasagem(queue, &caixas);
    }

    /// Ajusta a escala de pré-exposição do quadro para evitar esmagamento de GI noturno.
    pub fn set_pre_exp_scale(&mut self, scale: f32) {
        self.pass.set_pre_exp_scale(scale);
    }

    /// Sobrescreve o teto de radiância por sonda do DDGI durante pré-exposição noturna.
    pub fn set_max_radiance_override(&mut self, max_rad: Option<f32>) {
        self.pass.set_max_radiance_override(max_rad);
    }

    /// Bytes em buffers GPU (para `gpu.buffer_bytes`).
    #[must_use]
    pub const fn buffer_bytes(&self) -> u64 {
        self.pass.buffer_bytes()
    }

    /// Memória total exclusiva do DDGI (texturas + buffers).
    #[must_use]
    pub const fn total_bytes(&self) -> u64 {
        self.pass.texture_bytes() + self.pass.buffer_bytes()
    }

    /// Verdadeiro se a câmera se moveu entre o quadro anterior e o atual.
    #[must_use]
    pub fn camera_moving(&self, camera_pos: Vec3) -> bool {
        self.last_camera_pos.is_some_and(|prev| (camera_pos - prev).length() > DDGI_CAMERA_STILL_EPS_M)
    }

    /// Ainda convergindo após corte de cena, troca de grade ou mudança brusca de luz?
    #[must_use]
    pub const fn settling(&self) -> bool {
        self.full_passes_done < DDGI_MIN_SETTLED_PASSES || self.fast_adapt_probes > 0
    }

    /// Falta trabalho no volume de interior? Verdadeiro até fechar as [`PASSADAS_INTERIOR`], ou quando a cena, a grade ou a
    /// luz mudaram. A comparação da luz é contra a do último passo, então mudança lenta se acumula até ser vista.
    #[must_use]
    pub fn precisa_atualizar(&self, info: &DdgiSceneLighting<'_>) -> bool {
        if self.full_passes_done < PASSADAS_INTERIOR || self.fast_adapt_probes > 0 || self.luz_mudando {
            return true;
        }
        if self.scene_hash.as_ref() != Some(info.scene_hash) || self.grid.is_none_or(|cur| needs_new_grid(cur, info)) {
            return true;
        }
        let sig = lighting_signature(info.sky, info.night, info.point_light_count);
        self.last_lighting_sig.is_none_or(|prev| sig_delta(prev, sig) > DDGI_LIGHT_CHANGE_EPS)
    }

    /// Geometria ou médias das texturas mudaram sem a cena mudar de versão: a conta do interior recomeça.
    pub fn notar_superficies(&mut self, chaves: (u64, u64)) {
        if self.superficies.replace(chaves).is_some_and(|anteriores| anteriores != chaves) {
            self.recomecar_interior();
        }
    }

    /// Estado de uma grade recém-aberta; a imagem segue com o volume anterior até a conta nova fechar.
    fn recomecar_interior(&mut self) {
        self.cursor = 0;
        self.pass_progress = 0;
        self.full_passes_done = 0;
        self.fast_adapt_probes = 0;
        self.frame_counter = 0;
        self.pass.recomecar();
    }

    /// Verdadeiro uma única vez depois de cada fechamento do volume de interior.
    pub fn tomar_fechamento(&mut self) -> bool {
        std::mem::take(&mut self.fechou)
    }

    /// A composição tem o que mostrar: ao menos uma passada completa, ou a cópia do volume anterior.
    #[must_use]
    pub fn tem_luz(&self) -> bool {
        self.grid.is_some() && (self.full_passes_done >= 1 || self.pass.exibindo_copia())
    }

    /// Passadas de interior ainda por fechar.
    #[must_use]
    pub const fn interior_incompleto(&self) -> bool {
        self.full_passes_done < PASSADAS_INTERIOR
    }

    /// Expõe os recursos do volume DDGI ao traceador de caminhos quando há ao menos uma passada
    /// completa e nenhuma adaptação pendente para o mesmo hash de cena.
    #[must_use]
    pub fn cache_for_pt(&self, scene_hash: &SceneHash) -> Option<render_raster::PathTracerDdgiCache<'_>> {
        if self.grid.is_none()
            || self.full_passes_done < 1
            || self.fast_adapt_probes > 0
            || self.pass.exibindo_copia()
            || self.scene_hash.as_ref() != Some(scene_hash)
        {
            return None;
        }
        Some(render_raster::PathTracerDdgiCache {
            uniform: self.pass.uniform_buffer(),
            probe_offsets: self.pass.probe_offsets_buffer(),
            irradiance_view: self.pass.irradiance_view(),
            depth_view: self.pass.depth_view(),
        })
    }

    /// Verdadeiro quando o volume já convergiu para o mesmo hash/iluminação/posição da captura e
    /// pode ser reutilizado diretamente no clique sem refazer `prepare_capture_gi` do zero.
    #[must_use]
    pub fn warm_for_capture(&self, info: &DdgiSceneLighting<'_>) -> bool {
        if self.settling() || self.full_passes_done < DDGI_CAPTURE_PASSES {
            return false;
        }
        if self.scene_hash.as_ref() != Some(info.scene_hash) {
            return false;
        }
        if self.grid.is_none_or(|cur| needs_new_grid(cur, info)) {
            return false;
        }
        let sig = lighting_signature(info.sky, info.night, info.point_light_count);
        !self.last_lighting_sig.is_none_or(|prev| sig_delta(prev, sig) > DDGI_LIGHT_CHANGE_EPS)
    }

    /// Já completou as passadas de aquecimento de captura (`DDGI_CAPTURE_PASSES`)?
    #[must_use]
    pub const fn capture_passes_done(&self, start_passes: u32) -> bool {
        self.full_passes_done.saturating_sub(start_passes) >= DDGI_CAPTURE_PASSES
    }

    /// Quantas passadas completas de 2.048 sondas já fecharam desde o último reset.
    #[must_use]
    pub const fn full_passes_done(&self) -> u32 {
        self.full_passes_done
    }

    /// Verdadeiro quando o volume já completou ao menos 1 passada e não está em adaptação rápida:
    /// durante movimento contínuo da câmera pode atualizar em cadência alternada mantendo 60 fps.
    #[must_use]
    pub const fn ready_for_motion_cadence(&self) -> bool {
        self.full_passes_done >= 1 && self.fast_adapt_probes == 0
    }

    /// Reinicia o volume ao detectar troca de cena ou deslocamento de grade.
    pub fn reset(&mut self, queue: &wgpu::Queue) {
        self.pass.reset_probes(queue);
        self.cursor = 0;
        self.pass_progress = 0;
        self.full_passes_done = 0;
        self.fast_adapt_probes = 0;
        self.frame_counter = 0;
    }

    /// Troca de cena sem mudar a grade: recomeça a varredura das sondas com adaptação rápida, sem apagar o volume.
    pub fn soft_reset(&mut self, total_probes: u32) {
        self.cursor = 0;
        self.pass_progress = 0;
        self.full_passes_done = 0;
        self.fast_adapt_probes = total_probes;
        self.frame_counter = 0;
    }

    /// Prepara o próximo passo de atualização do volume, rastreando grade e histerese.
    ///
    /// `rays_divisor` reduz os raios por sonda: `1` mantém o orçamento do preset e `4` é o traço
    /// em ¼ do nível 2 do orçamento W60. A captura passa sempre `1`.
    pub fn begin_step(
        &mut self,
        queue: &wgpu::Queue,
        tier: Tier,
        info: &DdgiSceneLighting<'_>,
        budget_override: Option<(u32, u32)>,
        rays_divisor: u32,
    ) -> DdgiFrameDesc {
        let moving = self.camera_moving(info.camera_pos);
        self.last_camera_pos = Some(info.camera_pos);

        let target_grid = grid_for(info);
        let scene_changed = self.scene_hash.as_ref() != Some(info.scene_hash);
        let grid_shifted = self.grid.is_none_or(|cur| needs_new_grid(cur, info));
        if grid_shifted {
            self.grid = Some(target_grid);
            self.scene_hash = Some(info.scene_hash.clone());
            self.reset(queue);
            self.pass.terminar_exibicao();
        } else if scene_changed {
            // Edição na mesma casa (grade igual): mantém sondas e irradiância e só relê o volume na histerese
            // rápida. Zerar as sondas deixava a prévia a ~60 % do brilho por ~1,5 s a cada edição, porque as
            // sondas ainda não revisitadas saíam do cálculo (a cena escurecia e depois "acendia").
            self.scene_hash = Some(info.scene_hash.clone());
            if info.enclosed && self.sequencia_previa {
                self.recomecar_interior();
            } else {
                self.soft_reset(total_probes_of(target_grid));
            }
        }
        let grid = self.grid.expect("grade DDGI definida logo acima");
        let total = grid.total_probes();

        let sig = lighting_signature(info.sky, info.night, info.point_light_count);
        if self.last_lighting_sig.is_some_and(|prev| sig_delta(prev, sig) > DDGI_LIGHT_CHANGE_EPS) {
            self.fast_adapt_probes = total;
            // Durante o arraste a varredura segue; só quando a luz para é que a conta recomeça.
            self.luz_mudando = info.enclosed;
        } else if self.luz_mudando {
            self.luz_mudando = false;
            if self.sequencia_previa {
                self.recomecar_interior();
            }
        }
        self.last_lighting_sig = Some(sig);

        // Interior por completar: orçamento fixo. O que cada sonda acumula (número de raios, sementes e ordem) passa a
        // depender só da grade e da cena — nunca da carga da máquina, do movimento ou do estágio do repouso. Com poucas
        // passadas no valor final, qualquer diferença aqui virava mancha diferente a cada sessão.
        let (probe_count, rays_per_probe) = if self.sequencia_previa && info.enclosed && self.full_passes_done < PASSADAS_INTERIOR {
            (DDGI_PROBES_STILL.min(total).max(1), DDGI_RAYS_STILL)
        } else {
            let (probe_count, rays_per_probe) = budget_override.unwrap_or_else(|| ddgi_step_budget(tier, moving));
            let probe_count = probe_count.clamp(1, DDGI_PROBES_STILL.max(DDGI_PROBES_CAPTURE).min(total).max(1));
            // W60: nível 2 do orçamento reduz os raios por sonda (¼); 0/1 não mexem no preset.
            (probe_count, ddgi_rays_with_divisor(rays_per_probe, rays_divisor))
        };
        let start_probe = self.cursor % total.max(1);
        let hysteresis = if self.fast_adapt_probes > 0 {
            self.fast_adapt_probes = self.fast_adapt_probes.saturating_sub(probe_count);
            DDGI_HYSTERESIS_FAST
        } else {
            DDGI_HYSTERESIS_STEADY
        };

        self.cursor = (start_probe + probe_count) % total.max(1);
        self.pass_progress += probe_count;
        if self.pass_progress >= total {
            let antes = self.full_passes_done;
            self.fechou |= self.sequencia_previa && info.enclosed && antes < PASSADAS_INTERIOR && antes + self.pass_progress / total >= PASSADAS_INTERIOR;
            self.full_passes_done = self.full_passes_done.saturating_add(self.pass_progress / total);
            self.pass_progress %= total;
        }
        if self.full_passes_done >= PASSADAS_INTERIOR {
            self.pass.terminar_exibicao();
        }
        self.frame_counter = self.frame_counter.wrapping_add(1);

        let len = (info.sky.sun_direction[0] * info.sky.sun_direction[0]
            + info.sky.sun_direction[1] * info.sky.sun_direction[1]
            + info.sky.sun_direction[2] * info.sky.sun_direction[2])
            .sqrt()
            .max(1e-12);
        let sun_dir = [
            info.sky.sun_direction[0] / len,
            info.sky.sun_direction[1] / len,
            info.sky.sun_direction[2] / len,
        ];

        DdgiFrameDesc {
            grid,
            start_probe,
            probe_count,
            rays_per_probe,
            // Enquanto as sondas se realocam os raios são sempre os mesmos: o lugar final não depende do caminho.
            seed: if self.full_passes_done < DDGI_BOUNCE_WARMUP_PASSES as u32 {
                0
            } else {
                self.frame_counter
            },
            hysteresis,
            ambient_strength: info.ambient_strength,
            sun_dir,
            sun_color: info.sky.sun_color,
            sky_zenith: info.sky.zenith,
            sky_horizon: info.sky.horizon,
            night: info.night,
            ground_enabled: info.ground_enabled,
            ground_color: info.ground_color,
            night_boost: info.light_night_boost,
            gi_scale: info.gi_scale,
            interior: info.enclosed,
        }
    }

    /// Grava apenas o traço + integração do próximo bloco (`gi-trace` e `gi-denoise`), sem compor.
    pub fn encode_update(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        desc: &DdgiFrameDesc,
        inputs: &DdgiTraceInputs<'_>,
    ) {
        self.pass.encode_trace(device, queue, encoder, desc, inputs);
        self.pass.encode_integrate(encoder, desc.probe_count);
    }

    /// Grava a composição em resolução cheia no `hdr` mantendo o uniforme atualizado quando congelado em captura.
    pub fn encode_composite(
        &self,
        device: &wgpu::Device,
        encoder: &mut wgpu::CommandEncoder,
        frame_bind: &wgpu::BindGroup,
        targets: &FrameTargets,
        ao_view: &wgpu::TextureView,
        sky_sh: &wgpu::Buffer,
    ) {
        self.pass.encode_composite(
            device,
            encoder,
            &DdgiCompositeInputs {
                frame_bind,
                targets,
                ao_view,
                sky_sh,
            },
        );
    }
}

/// Passadas completas que fecham o volume de interior na prévia; depois delas ele fica parado até algo mudar.
// fonte: o dobro das passadas da captura; a 384 sondas por quadro são 86 quadros (~3 s na RX 580).
pub const PASSADAS_INTERIOR: u32 = 2 * DDGI_CAPTURE_PASSES;

fn total_probes_of(grid: DdgiGrid) -> u32 {
    grid.total_probes()
}

fn grid_for(info: &DdgiSceneLighting<'_>) -> DdgiGrid {
    let camera = [info.camera_pos.x, info.camera_pos.y, info.camera_pos.z];
    DdgiGrid::for_camera(info.scene_bounds, camera, info.enclosed)
}

/// A grade atual ainda serve à câmera? Na grade fina de interior a janela só anda quando a câmera sai do miolo dela.
fn needs_new_grid(cur: DdgiGrid, info: &DdgiSceneLighting<'_>) -> bool {
    let target = grid_for(info);
    let camera = [info.camera_pos.x, info.camera_pos.y, info.camera_pos.z];
    let anchored = target != DdgiGrid::for_camera(info.scene_bounds, camera, false);
    if anchored && cur.counts == target.counts && cur.spacing == target.spacing {
        return interior_needs_recenter(cur, target, camera);
    }
    grid_needs_recenter(cur, target)
}

fn interior_needs_recenter(cur: DdgiGrid, target: DdgiGrid, camera: [f32; 3]) -> bool {
    let off_center = (0..2).any(|axis| {
        let center = cur.origin[axis] + 0.5 * (cur.counts[axis] - 1) as f32 * cur.spacing[axis];
        // Eixo que já cobre a cena inteira não anda com a câmera.
        (cur.origin[axis] - target.origin[axis]).abs() > 1e-3 && (camera[axis] - center).abs() > DDGI_INTERIOR_RECENTER_STEPS * cur.spacing[axis]
    });
    off_center || (cur.origin[2] - target.origin[2]).abs() > 1.5 * cur.spacing[2]
}

fn grid_needs_recenter(cur: DdgiGrid, target: DdgiGrid) -> bool {
    if cur.counts != target.counts {
        return true;
    }
    cur.spacing
        .iter()
        .zip(target.spacing)
        .zip(cur.origin.iter().zip(target.origin))
        .any(|((&cs, ts), (&co, to))| {
            let spacing_diff = (cs - ts).abs();
            let origin_diff = (co - to).abs();
            spacing_diff > 0.05 * cs.max(0.1) || origin_diff > DDGI_GRID_RECENTER_STEPS * cs.max(0.1)
        })
}

fn lighting_signature(sky: &SkyParams, night: f32, lights: u32) -> [f32; 6] {
    [
        sky.sun_direction[0],
        sky.sun_direction[1],
        sky.sun_direction[2],
        (sky.sun_color[0] + sky.sun_color[1] + sky.sun_color[2]) * 0.1,
        night,
        lights as f32 * 0.1,
    ]
}

fn sig_delta(a: [f32; 6], b: [f32; 6]) -> f32 {
    a.iter().zip(b).map(|(x, y)| (x - y).abs()).fold(0.0_f32, f32::max)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn orcamento_por_preset_e_movimento() {
        assert_eq!(ddgi_step_budget(Tier::Draft, false), (0, 0));
        assert_eq!(ddgi_step_budget(Tier::Medium, true), (DDGI_PROBES_MOVING, DDGI_RAYS_MOVING));
        assert_eq!(ddgi_step_budget(Tier::Medium, false), (DDGI_PROBES_STILL, DDGI_RAYS_STILL));
        assert_eq!(ddgi_step_budget(Tier::High, true), (DDGI_PROBES_HIGH, DDGI_RAYS_HIGH));
        assert_eq!(ddgi_step_budget(Tier::Capture, false), (DDGI_PROBES_CAPTURE, DDGI_RAYS_CAPTURE));
    }

    #[test]
    fn raios_do_gi_em_quarto_tem_literais() {
        assert_eq!(ddgi_rays_with_divisor(DDGI_RAYS_MOVING, 1), 48);
        assert_eq!(ddgi_rays_with_divisor(DDGI_RAYS_MOVING, 4), 12);
        assert_eq!(ddgi_rays_with_divisor(DDGI_RAYS_STILL, 4), 24);
        assert_eq!(ddgi_rays_with_divisor(1, 4), 1, "nunca zero");
        assert_eq!(ddgi_rays_with_divisor(48, 0), 48, "divisor 0 é o preset");
    }

    #[test]
    fn recentralizacao_respeita_histerese_de_um_passo() {
        let a = DdgiGrid::from_scene(([-4.0, -4.0, 0.0], [4.0, 4.0, 4.0]), [0.0, 0.0, 1.5]);
        let mut b = a;
        b.origin[0] += a.spacing[0] * 0.4;
        assert!(!grid_needs_recenter(a, b));
        b.origin[0] += a.spacing[0] * 1.1;
        assert!(grid_needs_recenter(a, b));
    }

    #[test]
    fn grade_de_interior_nao_vai_e_volta_quando_a_camera_oscila() {
        let lote = ([-4.9, -12.5, -2.2], [24.9, 42.0, 7.25]);
        let grade = |p: [f32; 3]| DdgiGrid::for_camera(lote, p, true);
        let atual = grade([9.9, 16.9, 1.6]);
        for passo in [-2.0_f32, -1.0, 0.0, 1.0, 2.0] {
            let p = [9.9 + passo, 16.9 - passo, 1.6 + 0.2 * passo];
            assert!(!interior_needs_recenter(atual, grade(p), p), "{p:?}");
        }
        let longe = [9.9, 23.0, 1.6];
        assert!(interior_needs_recenter(atual, grade(longe), longe));
        let outro_piso = [9.9, 16.9, 4.8];
        assert!(interior_needs_recenter(atual, grade(outro_piso), outro_piso));
    }

    #[test]
    fn assinatura_de_luz_dispara_adaptacao_na_troca_de_sol() {
        let defaults = render_core::settings::RenderSettings::default();
        let s1 = lighting_signature(&SkyParams::from_settings(&defaults), 0.0, 0);
        let mut sky2 = SkyParams::from_settings(&defaults);
        sky2.sun_direction = [-0.5, 0.2, 0.3];
        let s2 = lighting_signature(&sky2, 0.0, 0);
        assert!(sig_delta(s1, s2) > DDGI_LIGHT_CHANGE_EPS);
        let s3 = lighting_signature(&SkyParams::from_settings(&defaults), 0.0, 1);
        assert!(sig_delta(s1, s3) > DDGI_LIGHT_CHANGE_EPS);
    }
}
