//! Perfil IES nas luzes (W22a): empacotamento da textura e o índice por luz.
//!
//! Fonte: [`SPEC-ILUMINACAO-ARTIFICIAL §8.7`](docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md)
//! e o parser LM-63 de [`render_core::ies`]. O contrato de cena só traz o **caminho** do arquivo em
//! [`SceneLight::ies`]; quem lê o disco (o serviço) chama [`render_core::ies::parse`] e entrega os
//! perfis aqui, num mapa `id da luz → perfil`. Este módulo é **puro CPU** (sem GPU, rede ou
//! aleatoriedade): devolve os texels `R16Float` e o mapa determinístico de camadas.
//!
//! ## Textura
//!
//! Uma `texture_2d_array<f32>` (`R16Float`, 128 × 64, no máximo [`IES_PROFILE_MAX`] camadas), uma
//! camada por luz com perfil, em **ordem de `id`** (determinística). Linha `y` = ângulo polar
//! `θ = y · 180 / 63` a partir do eixo de emissão (`0` na primeira linha e `180` na última, como o
//! LM-63; ver [`ies_grid`]). Coluna `x` = azimute `φ = x · 360 / 128`, periódica.
//! `R16Float` porque o perfil é normalizado pelo pico (0…1) e o f16 tem folga de sobra; o
//! `f16` é convertido aqui sem crate nova ([`f32_para_f16_bits`]).
//!
//! ## Índice por luz (`info.w`)
//!
//! `info.w = camada + 1`; **`0` = sem perfil**. O sentinela é `0` (e não `0xFFFF_FFFF`) porque o
//! `info.w` de hoje é `0`: assim a cena sem IES continua **bit a bit** a de hoje e o shader só
//! consulta a textura quando `info.w != 0`. A §8.7 pede um sentinela explícito diferente do `255`
//! do Enscape; o `0` cumpre o papel sem tocar o registro neutro (desvio declarado nesta nota e em
//! `SPEC-ILUMINACAO-ARTIFICIAL §8.7`).
//!
//! ## Cena sem perfil
//!
//! Nenhuma camada é escrita e todos os `info.w` ficam `0`; o `fs_direct` não consulta a textura e a
//! saída é a de hoje. Um perfil **isotrópico** (todas as candelas iguais) devolve fator `1.0`
//! exato (a interpolação é feita como `a + (b − a)·t`, que preserva o valor quando as pontas são
//! iguais) e também reproduz a luz de hoje.

use std::collections::BTreeMap;

use render_core::ies::IesProfile;
use render_core::scene::{LightKind, SceneLight};

use crate::area_lights::AreaLightPack;
use crate::lights::LightPack;
use crate::params::{IES_PROFILE_MAX, IES_TEXTURE_HEIGHT, IES_TEXTURE_WIDTH};

/// Shader do módulo (`shaders/ies.wgsl`): só constantes e funções, sem bindings.
pub const IES_SHADER: &str = include_str!("shaders/ies.wgsl");

/// `info.w` de uma luz **sem** perfil IES (o valor de hoje, `0`).
pub const IES_LAYER_NONE: u32 = 0;

/// Aviso: a luz traz `ies`, mas o serviço não entregou o perfil lido (luz igual a hoje).
pub const IES_PROFILE_MISSING: &str = "ies_profile_missing";
/// Aviso: perfil pedido por um tipo de luz que o render não desenha (`Unsupported`).
pub const IES_KIND_NOT_RENDERED: &str = "ies_kind_not_rendered";
/// Aviso: mais perfis que [`IES_PROFILE_MAX`]; o excesso (maiores `id`) fica de fora.
pub const IES_LIMIT_REACHED: &str = "ies_limit_reached";

/// Aviso de empacotamento IES (determinístico, na ordem dos ids ordenados).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct IesWarning {
    /// Um dos códigos `IES_*` deste módulo.
    pub code: &'static str,
    /// `id` da luz do contrato.
    pub light_id: String,
}

impl IesWarning {
    fn new(code: &'static str, light_id: &str) -> Self {
        Self {
            code,
            light_id: light_id.to_owned(),
        }
    }
}

/// Resultado do empacotamento: camadas, texels `R16Float` e avisos.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct IesPack {
    /// `id` de cada camada, na ordem da textura (crescente por bytes do `id`).
    pub layers: Vec<String>,
    /// `largura × altura × camadas` texels `R16Float` em bits, linha maior, camada por camada.
    pub texels: Vec<u16>,
    /// Avisos na ordem dos ids ordenados.
    pub warnings: Vec<IesWarning>,
    /// Perfis válidos que não couberam em [`IES_PROFILE_MAX`].
    pub truncated: usize,
}

impl IesPack {
    /// Número de camadas (luzes com perfil no buffer).
    #[must_use]
    pub fn count(&self) -> u32 {
        self.layers.len() as u32
    }

    /// Camada (0-based) de uma luz, ou `None` se ela não tem perfil na textura.
    #[must_use]
    pub fn layer_of(&self, id: &str) -> Option<u32> {
        self.layers.binary_search_by(|layer| layer.as_str().cmp(id)).ok().map(|index| index as u32)
    }

    /// Valor de `info.w` para uma luz: `camada + 1`, ou [`IES_LAYER_NONE`] sem perfil.
    #[must_use]
    pub fn layer_plus_one(&self, id: &str) -> u32 {
        match self.layer_of(id) {
            Some(layer) => layer + 1,
            None => IES_LAYER_NONE,
        }
    }

    /// Texels de uma camada (vazio se o índice não existe).
    #[must_use]
    pub fn layer_texels(&self, layer: u32) -> &[u16] {
        let side = (IES_TEXTURE_WIDTH * IES_TEXTURE_HEIGHT) as usize;
        let start = layer as usize * side;
        let end = start + side;
        if end <= self.texels.len() {
            &self.texels[start..end]
        } else {
            &[]
        }
    }

    /// Bytes da textura `R16Float` (contabilidade do working set).
    #[must_use]
    pub fn bytes(&self) -> u64 {
        self.texels.len() as u64 * 2
    }
}

/// Empacota os perfis das luzes que pedem IES, em ordem estável de `id`.
///
/// `profiles` é o mapa `id da luz → perfil` já lido do disco pelo serviço. Luz com `ies` e sem
/// perfil no mapa entra em [`IesPack::warnings`] como [`IES_PROFILE_MISSING`] e fica **igual a
/// hoje** (`info.w = 0`); tipo `Unsupported` vira [`IES_KIND_NOT_RENDERED`]. Nada é erro.
#[must_use]
pub fn resolve_ies(lights: &[SceneLight], profiles: &BTreeMap<String, IesProfile>) -> IesPack {
    let mut ordered: Vec<&SceneLight> = lights
        .iter()
        .filter(|light| light.ies.is_some() || light.ies_data.is_some() || light.ies_profile.is_some())
        .collect();
    // Estável por bytes do id (determinístico; ids são únicos no contrato).
    ordered.sort_by(|a, b| a.id.cmp(&b.id));

    let mut pack = IesPack::default();
    for light in ordered {
        if !matches!(light.kind, LightKind::Point | LightKind::Spot | LightKind::Area) {
            pack.warnings.push(IesWarning::new(IES_KIND_NOT_RENDERED, &light.id));
            continue;
        }
        if pack.count() >= IES_PROFILE_MAX {
            if pack.truncated == 0 {
                pack.warnings.push(IesWarning::new(IES_LIMIT_REACHED, &light.id));
            }
            pack.truncated += 1;
            continue;
        }
        let Some(profile) = profiles.get(&light.id) else {
            pack.warnings.push(IesWarning::new(IES_PROFILE_MISSING, &light.id));
            continue;
        };
        let grid = ies_grid(profile);
        pack.texels.extend(grid.into_iter().map(f32_para_f16_bits));
        pack.layers.push(light.id.clone());
    }
    pack
}

/// Grade `largura × altura` do perfil na convenção da textura: linha `y` = `θ = y · 180/(altura−1)`
/// (linha 0 é o eixo de emissão, a última é `180°`) e coluna `x` = `φ = x · 360/largura` (periódica,
/// sem duplicar o `360°`).
///
/// Escolha nossa (desvio declarado): `IesProfile::reamostrar` amostra no **centro** de cada texel;
/// aqui alinhamos as pontas (`θ = 0` e `θ = 180` exatos) e fechamos o azimute por módulo, para o
/// polo do perfil não perder ~0,8 % do pico e a volta de `φ` não duplicar a coluna.
#[must_use]
pub fn ies_grid(profile: &IesProfile) -> Vec<f32> {
    let width = IES_TEXTURE_WIDTH;
    let height = IES_TEXTURE_HEIGHT;
    let mut grid = Vec::with_capacity((width * height) as usize);
    for y in 0..height {
        // spec: SPEC-ILUMINACAO-ARTIFICIAL §3.1 — θ vertical do LM-63 cobre 0…180°.
        let theta = y as f32 * 180.0 / (height - 1) as f32;
        for x in 0..width {
            // spec: SPEC-ILUMINACAO-ARTIFICIAL §3.1 — azimute do LM-63 cobre 0…360° (periódico).
            let phi = x as f32 * 360.0 / width as f32;
            grid.push(profile.intensidade(theta, phi));
        }
    }
    grid
}

/// Escreve o índice da camada (`info.w`) nos registros pontual/spot. Devolve quantas luzes ganharam perfil.
pub fn stamp_point_pack(pack: &mut LightPack, ies: &IesPack) -> usize {
    let mut stamped = 0;
    for (record, id) in pack.lights.iter_mut().zip(pack.ids.iter()) {
        record.info[3] = ies.layer_plus_one(id);
        if record.info[3] != IES_LAYER_NONE {
            stamped += 1;
        }
    }
    stamped
}

/// Escreve o índice da camada (`info.w`) nos registros de luz de área. Devolve quantas ganharam perfil.
pub fn stamp_area_pack(pack: &mut AreaLightPack, ies: &IesPack) -> usize {
    let mut stamped = 0;
    for (record, id) in pack.lights.iter_mut().zip(pack.ids.iter()) {
        record.info[3] = ies.layer_plus_one(id);
        if record.info[3] != IES_LAYER_NONE {
            stamped += 1;
        }
    }
    stamped
}

/// Converte `f32` para os bits de um `f16` (arredondamento ao par mais próximo, IEEE 754).
///
/// Sem crate nova: a textura é `R16Float` e o perfil normalizado fica em `0…1`, mas a conversão é a
/// completa (subnormais, infinito e `NaN`) para não propagar lixo se um texel sair da faixa.
#[must_use]
pub fn f32_para_f16_bits(value: f32) -> u16 {
    let bits = value.to_bits();
    let sign = ((bits >> 16) & 0x8000) as u16;
    let exponent = ((bits >> 23) & 0xff) as i32;
    let mantissa = bits & 0x007f_ffff;
    if exponent == 0xff {
        // Infinito/NaN: satura o `NaN` para um quiet NaN (não propaga payload).
        return sign | 0x7c00 | if mantissa != 0 { 0x0200 } else { 0 };
    }
    let half_exponent = exponent - 112;
    if half_exponent >= 0x1f {
        return sign | 0x7c00;
    }
    if half_exponent <= 0 {
        if half_exponent < -10 {
            return sign;
        }
        let significand = mantissa | 0x0080_0000;
        let shift = (14 - half_exponent) as u32;
        let mut rounded = significand >> shift;
        let remainder = significand & ((1u32 << shift) - 1);
        let half = 1u32 << (shift - 1);
        if remainder > half || (remainder == half && (rounded & 1) == 1) {
            rounded += 1;
        }
        return sign | rounded as u16;
    }
    let mut half = sign | ((half_exponent as u16) << 10) | ((mantissa >> 13) as u16);
    let remainder = mantissa & 0x1fff;
    if remainder > 0x1000 || (remainder == 0x1000 && (half & 1) == 1) {
        half = half.wrapping_add(1);
    }
    half
}

#[cfg(test)]
mod tests {
    use super::*;
    use render_core::ies::parse_str;
    use render_core::Vec3;

    /// Rampa linear em `θ`: 1,0 em 0° e 0,0 em 180°; candelas 1000…0 (normaliza exato em f16).
    const RAMPA: &str = "\
IESNA:LM-63-2002
[TEST] rampa linear de teste W22a
TILT=NONE
1 1000 1 5 1 1 2 0.1 0.1 0.0
1.0 1.0 1.0
0 45 90 135 180
0
1000 750 500 250 0
";

    /// Perfil isotrópico: todas as candelas iguais a 1000 cd (normaliza para 1,0 em toda parte).
    const ISOTROPICO: &str = "\
IESNA91
[TEST] isotrópico de teste W22a
TILT=NONE
1 1000 1 3 1 1 2 0.1 0.1 0.0
1.0 1.0 1.0
0 90 180
0
1000 1000 1000
";

    fn luz(id: &str, kind: LightKind, intensity: f32) -> SceneLight {
        SceneLight {
            id: id.to_owned(),
            kind,
            position: Vec3::new(0.0, 0.0, 2.0),
            direction: Some(Vec3::new(0.0, 0.0, -1.0)),
            color: "#ffffff".to_owned(),
            intensity,
            unit: "cd".to_owned(),
            ies: Some(format!("{id}.ies")),
            ..SceneLight::default()
        }
    }

    fn perfil(texto: &str) -> IesProfile {
        parse_str(texto).expect("fixture IES válida")
    }

    #[test]
    fn f16_do_perfil_bate_com_valores_literais() {
        assert_eq!(f32_para_f16_bits(0.0), 0x0000);
        assert_eq!(f32_para_f16_bits(1.0), 0x3c00);
        assert_eq!(f32_para_f16_bits(0.5), 0x3800);
        assert_eq!(f32_para_f16_bits(0.875), 0x3b00);
        assert_eq!(f32_para_f16_bits(0.25), 0x3400);
        assert_eq!(f32_para_f16_bits(-0.5), 0xb800);
        // 0,1 no f32 vira 0,0999755859375 no f16 (0x2E66).
        assert_eq!(f32_para_f16_bits(0.1), 0x2e66);
        // Menor subnormal (2^-24) e o primeiro normal (2^-14).
        assert_eq!(f32_para_f16_bits(5.960_464_5e-8), 0x0001);
        assert_eq!(f32_para_f16_bits(6.103_515_6e-5), 0x0400);
        // Abaixo de metade do menor subnormal: zero; acima de 65504: infinito.
        assert_eq!(f32_para_f16_bits(1.0e-9), 0x0000);
        assert_eq!(f32_para_f16_bits(1.0e6), 0x7c00);
        assert_eq!(f32_para_f16_bits(f32::NAN) & 0x7c00, 0x7c00);
    }

    #[test]
    fn rampa_vira_uma_camada_de_texels_em_ordem_de_id() {
        let mut profiles = BTreeMap::new();
        profiles.insert("b".to_owned(), perfil(RAMPA));
        profiles.insert("a".to_owned(), perfil(ISOTROPICO));
        let lights = vec![luz("b", LightKind::Area, 10.0), luz("a", LightKind::Point, 1000.0)];
        let pack = resolve_ies(&lights, &profiles);
        assert_eq!(pack.count(), 2);
        assert_eq!(pack.layers, vec!["a".to_owned(), "b".to_owned()]);
        assert_eq!(pack.texels.len(), 2 * 128 * 64);
        assert_eq!(pack.bytes(), 32_768);
        assert!(pack.warnings.is_empty());
        // `a` é isotrópico: 1,0 (0x3C00) em todo texel. `b` é a rampa: 1,0 na primeira linha.
        assert!(pack.layer_texels(0).iter().all(|texel| *texel == 0x3c00));
        assert!(pack.layer_texels(1).iter().all(|texel| *texel <= 0x3c00));
        // Linha 0 da rampa = θ = 0 ⇒ 1,0; última linha = θ = 180 ⇒ 0,0.
        assert_eq!(pack.layer_texels(1)[0], 0x3c00);
        assert_eq!(pack.layer_texels(1)[127], 0x3c00, "a rampa é axial: a linha toda vale 1,0");
        assert_eq!(pack.layer_texels(1)[63 * 128], 0x0000, "última linha: θ = 180°");
        assert_eq!(pack.layer_of("a"), Some(0));
        assert_eq!(pack.layer_of("b"), Some(1));
        assert_eq!(pack.layer_plus_one("a"), 1);
        assert_eq!(pack.layer_plus_one("z"), IES_LAYER_NONE);
    }

    #[test]
    fn perfil_ausente_e_tipo_desconhecido_viram_aviso_sem_camada() {
        let profiles = BTreeMap::new();
        let mut unsupported = luz("u", LightKind::Unsupported, 10.0);
        unsupported.ies = Some("u.ies".to_owned());
        let pack = resolve_ies(&[luz("a", LightKind::Point, 1000.0), unsupported], &profiles);
        assert_eq!(pack.count(), 0);
        assert_eq!(pack.warnings.len(), 2);
        assert_eq!(pack.warnings[0].code, IES_PROFILE_MISSING, "ordem por id: a antes de u");
        assert_eq!(pack.warnings[1].code, IES_KIND_NOT_RENDERED);
    }

    #[test]
    fn ordem_dos_avisos_e_por_id() {
        let profiles = BTreeMap::new();
        let lights = vec![luz("z", LightKind::Point, 1000.0), luz("a", LightKind::Spot, 1000.0)];
        let pack = resolve_ies(&lights, &profiles);
        assert_eq!(pack.warnings.iter().map(|w| w.light_id.as_str()).collect::<Vec<_>>(), vec!["a", "z"]);
        assert!(pack.warnings.iter().all(|w| w.code == IES_PROFILE_MISSING));
    }

    #[test]
    fn limite_de_camadas_corta_pelos_menores_ids() {
        let profiles: BTreeMap<String, IesProfile> = (0..40).map(|i| (format!("luz{i:02}"), perfil(ISOTROPICO))).collect();
        let lights: Vec<SceneLight> = (0..40).map(|i| luz(&format!("luz{i:02}"), LightKind::Point, 1000.0)).collect();
        let pack = resolve_ies(&lights, &profiles);
        assert_eq!(pack.count(), IES_PROFILE_MAX);
        assert_eq!(pack.truncated, 8);
        assert_eq!(pack.warnings.len(), 1);
        assert_eq!(pack.warnings[0].code, IES_LIMIT_REACHED);
        assert_eq!(pack.layers.first().map(String::as_str), Some("luz00"));
        assert_eq!(pack.layers.last().map(String::as_str), Some("luz31"));
    }

    #[test]
    fn carimbo_do_indice_fica_zero_sem_perfil_e_camada_mais_um_com_perfil() {
        use crate::area_lights::resolve_area_lights;
        use crate::lights::resolve_lights;

        let mut profiles = BTreeMap::new();
        profiles.insert("a".to_owned(), perfil(ISOTROPICO));
        let com_perfil = luz("a", LightKind::Point, 1000.0);
        let mut sem_perfil = luz("b", LightKind::Point, 1000.0);
        sem_perfil.ies = None;
        let ies = resolve_ies(&[com_perfil.clone(), sem_perfil.clone()], &profiles);
        let mut pack = resolve_lights(&[com_perfil, sem_perfil], 8);
        assert_eq!(pack.ids, vec!["a".to_owned(), "b".to_owned()]);
        assert_eq!(stamp_point_pack(&mut pack, &ies), 1);
        assert_eq!(pack.lights[0].info[3], 1, "camada 0 ⇒ info.w = 1");
        assert_eq!(pack.lights[1].info[3], IES_LAYER_NONE, "sem perfil ⇒ 0, o valor de hoje");

        let area = SceneLight {
            kind: LightKind::Area,
            width: Some(2.0),
            height: Some(1.0),
            intensity: 5.0,
            unit: "cd/m2".to_owned(),
            ..luz("a", LightKind::Area, 5.0)
        };
        let area_ies = resolve_ies(std::slice::from_ref(&area), &profiles);
        let mut area_pack = resolve_area_lights(std::slice::from_ref(&area), 8);
        assert_eq!(stamp_area_pack(&mut area_pack, &area_ies), 1);
        assert_eq!(area_pack.lights[0].info[3], 1);
    }

    #[test]
    fn empacotamento_e_deterministico_em_tres_execucoes() {
        let mut profiles = BTreeMap::new();
        profiles.insert("c".to_owned(), perfil(RAMPA));
        profiles.insert("a".to_owned(), perfil(ISOTROPICO));
        let lights = vec![
            luz("c", LightKind::Area, 10.0),
            luz("a", LightKind::Spot, 1000.0),
            luz("b", LightKind::Point, 1000.0),
        ];
        let first = resolve_ies(&lights, &profiles);
        for _ in 0..2 {
            assert_eq!(resolve_ies(&lights, &profiles), first);
        }
        // `b` não tem perfil ⇒ aviso; `a` e `c` compartilham a textura.
        assert_eq!(first.count(), 2);
        assert_eq!(first.warnings.len(), 1);
        assert_eq!(first.warnings[0].light_id, "b");
    }

    #[test]
    fn resolve_ies_aceita_ies_profile_e_ies_data_inline() {
        use render_core::scene::IesPreset;

        let mut com_preset = luz("p", LightKind::Spot, 1000.0);
        com_preset.ies = None;
        com_preset.ies_profile = Some(IesPreset::WallWasher);

        let mut com_data = luz("d", LightKind::Point, 800.0);
        com_data.ies = None;
        com_data.ies_data = Some("IESNA:LM-63-2002\nTILT=NONE\n1 100 1 2 1 1 1 0 0 0\n1 1 1\n0 90\n0\n1000 100\n".to_owned());

        let mut profiles = BTreeMap::new();
        profiles.insert("p".to_owned(), IesPreset::WallWasher.profile());
        profiles.insert("d".to_owned(), perfil(RAMPA));

        let pack = resolve_ies(&[com_preset, com_data], &profiles);
        assert_eq!(pack.count(), 2);
        assert!(pack.warnings.is_empty());
        assert_eq!(pack.layer_plus_one("d"), 1);
        assert_eq!(pack.layer_plus_one("p"), 2);
    }
}
