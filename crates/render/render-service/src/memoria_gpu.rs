//! Estimativa pura de memória de GPU para uma cena e plano automático de redução.
//!
//! O bloco roda antes de subir a cena (sem GPU, sem `Instant` e sem ambiente): soma malhas,
//! texturas (com mip chain), BVH, buffers de acumulação e memória de bloco da captura. Se o total
//! passa do limite informado, reduz primeiro o lado máximo das texturas (mip), depois a escala
//! interna e por fim o lado do bloco, registrando cada redução para o aviso da interface.
//!
//! Os números são uma estimativa conservadora, não leitura do driver; o teste usa limites falsos
//! e literais calculados à mão.

use render_core::scene::SceneSnapshot;

/// Bytes por triângulo do BVH (nó + triângulo + índices, estimativa conservadora).
pub const BYTES_BVH_POR_TRIANGULO: u64 = 96;
/// Bytes por pixel de um buffer de acumulação RGBA16F (`half` × 4 canais).
pub const BYTES_ACUMULACAO_POR_PIXEL: u64 = 8;
/// Bytes por pixel de trabalho de um bloco de captura (HDR + albedo + normal, 3 × f32).
pub const BYTES_BLOCO_POR_PIXEL: u64 = 3 * 4;
/// Lado máximo de textura no primeiro degrau de redução.
pub const TEXTOURA_LADO_MIN: u32 = 64;
/// Escala interna mínima depois das reduções.
pub const ESCALA_INTERNA_MIN_PCT: u32 = 50;
/// Passo da redução da escala interna.
pub const ESCALA_INTERNA_PASSO_PCT: u32 = 25;
/// Lado mínimo de bloco da captura.
pub const BLOCO_LADO_MIN: u32 = 64;
/// Teto padrão quando o adaptador não informa VRAM (MiB).
pub const LIMITE_PADRAO_SEM_VRAM_MB: u64 = 1_024;
/// Fração da VRAM informada que pode ser usada pela cena (60 %).
pub const FRACAO_VRAM_UTILIZAVEL: u64 = 60;
/// Divisor percentual de [`FRACAO_VRAM_UTILIZAVEL`].
pub const PERCENTUAL: u64 = 100;

/// Textura da cena já com dimensão declarada (quando ausente, assume [`TEXTOURA_PADRAO_LADO`]).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TexturaGpu {
    pub largura: u32,
    pub altura: u32,
    /// Canais por texel (4 = RGBA8, 2 = RG/R16F etc.).
    pub canais: u32,
}

/// Lado considerado quando a cena não declara a dimensão da textura.
pub const TEXTOURA_PADRAO_LADO: u32 = 1_024;

/// Entrada da estimativa: tudo o que a subida da cena pode alocar na GPU.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct OrcamentoCenaGpu {
    pub malhas_bytes: u64,
    pub texturas: Vec<TexturaGpu>,
    pub triangulos_bvh: u64,
    pub largura_interna: u32,
    pub altura_interna: u32,
    pub buffers_acumulacao: u32,
    pub lado_bloco: u32,
    pub blocos_em_voo: u32,
    pub extras_bytes: u64,
}

/// Redução aplicada pelo plano de memória.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum ReducaoMemoria {
    /// Texturas limitadas por mip (lado máximo reduzido).
    TexturasMip,
    /// Resolução interna reduzida.
    ResolucaoInterna,
    /// Lado do bloco da captura reduzido.
    Blocos,
}

impl ReducaoMemoria {
    /// Código estável para log/aviso (a interface traduz na sua tabela de i18n).
    #[must_use]
    pub const fn codigo(self) -> &'static str {
        match self {
            Self::TexturasMip => "texturas_mip",
            Self::ResolucaoInterna => "resolucao_interna",
            Self::Blocos => "blocos",
        }
    }
}

/// Resultado do planejamento: parâmetros ajustados, estimativa final e reduções aplicadas.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlanoMemoriaGpu {
    pub texturas_lado_max: u32,
    pub escala_interna_pct: u32,
    pub lado_bloco: u32,
    pub estimado_bytes: u64,
    pub limite_bytes: u64,
    pub reducoes: Vec<ReducaoMemoria>,
    /// `true` quando a estimativa final cabe no limite (mesmo depois das reduções máximas).
    pub cabe: bool,
}

impl PlanoMemoriaGpu {
    /// Códigos das reduções, na ordem aplicada (vazio = plano original já cabia).
    #[must_use]
    pub fn avisos(&self) -> Vec<&'static str> {
        self.reducoes.iter().map(|r| r.codigo()).collect()
    }
}

/// Bytes da cadeia de mips de uma textura limitada ao lado máximo `lado_max`.
#[must_use]
pub fn textura_bytes_mip(tex: TexturaGpu, lado_max: u32) -> u64 {
    let max = lado_max.max(1);
    let w = u64::from(tex.largura.min(max).max(1));
    let h = u64::from(tex.altura.min(max).max(1));
    let base = w.saturating_mul(h).saturating_mul(u64::from(tex.canais.max(1)));
    // Cadeia completa de mips ≈ base + base/3 (série 1/4 + 1/16 + …).
    base.saturating_add(base / 3)
}

/// Estima os bytes da cena no plano pedido (sem aplicar reduções).
#[must_use]
pub fn estimar_bytes(orcamento: &OrcamentoCenaGpu, texturas_lado_max: u32, escala_pct: u32, lado_bloco: u32) -> u64 {
    let texturas = orcamento
        .texturas
        .iter()
        .map(|tex| textura_bytes_mip(*tex, texturas_lado_max))
        .fold(0_u64, u64::saturating_add);
    let bvh = orcamento.triangulos_bvh.saturating_mul(BYTES_BVH_POR_TRIANGULO);
    let escala_num = u64::from(escala_pct.clamp(1, 100));
    let largura = u64::from(orcamento.largura_interna).max(1).saturating_mul(escala_num) / 100;
    let altura = u64::from(orcamento.altura_interna).max(1).saturating_mul(escala_num) / 100;
    let pixels = largura.max(1).saturating_mul(altura.max(1));
    let acumulacao = pixels
        .saturating_mul(BYTES_ACUMULACAO_POR_PIXEL)
        .saturating_mul(u64::from(orcamento.buffers_acumulacao));
    let bloco_px = u64::from(lado_bloco).max(1).saturating_mul(u64::from(lado_bloco).max(1));
    let blocos = bloco_px
        .saturating_mul(BYTES_BLOCO_POR_PIXEL)
        .saturating_mul(u64::from(orcamento.blocos_em_voo.max(1)));
    orcamento
        .malhas_bytes
        .saturating_add(texturas)
        .saturating_add(bvh)
        .saturating_add(acumulacao)
        .saturating_add(blocos)
        .saturating_add(orcamento.extras_bytes)
}

/// Planeja a memória automática: reduz texturas (mip), resolução interna e blocos enquanto
/// passar do limite. Nunca aumenta um parâmetro acima do pedido original.
#[must_use]
pub fn planejar_memoria_gpu(orcamento: &OrcamentoCenaGpu, limite_bytes: u64) -> PlanoMemoriaGpu {
    let original_teto_textura = orcamento
        .texturas
        .iter()
        .map(|tex| tex.largura.max(tex.altura).max(1))
        .max()
        .unwrap_or(u32::MAX);
    let mut lado_textura = original_teto_textura;
    let mut escala = 100_u32;
    let mut lado_bloco = orcamento.lado_bloco.max(1);
    let mut reducoes = Vec::new();
    let mut estimado = estimar_bytes(orcamento, lado_textura, escala, lado_bloco);

    if estimado > limite_bytes && !orcamento.texturas.is_empty() {
        while estimado > limite_bytes && lado_textura > TEXTOURA_LADO_MIN {
            lado_textura = (lado_textura / 2).max(TEXTOURA_LADO_MIN);
            if !reducoes.contains(&ReducaoMemoria::TexturasMip) {
                reducoes.push(ReducaoMemoria::TexturasMip);
            }
            estimado = estimar_bytes(orcamento, lado_textura, escala, lado_bloco);
        }
    }
    if estimado > limite_bytes {
        while estimado > limite_bytes && escala > ESCALA_INTERNA_MIN_PCT {
            escala = escala.saturating_sub(ESCALA_INTERNA_PASSO_PCT).max(ESCALA_INTERNA_MIN_PCT);
            if !reducoes.contains(&ReducaoMemoria::ResolucaoInterna) {
                reducoes.push(ReducaoMemoria::ResolucaoInterna);
            }
            estimado = estimar_bytes(orcamento, lado_textura, escala, lado_bloco);
        }
    }
    if estimado > limite_bytes {
        while estimado > limite_bytes && lado_bloco > BLOCO_LADO_MIN {
            lado_bloco = (lado_bloco / 2).max(BLOCO_LADO_MIN);
            if !reducoes.contains(&ReducaoMemoria::Blocos) {
                reducoes.push(ReducaoMemoria::Blocos);
            }
            estimado = estimar_bytes(orcamento, lado_textura, escala, lado_bloco);
        }
    }
    PlanoMemoriaGpu {
        texturas_lado_max: lado_textura.min(original_teto_textura),
        escala_interna_pct: escala,
        lado_bloco,
        estimado_bytes: estimado,
        limite_bytes,
        reducoes,
        cabe: estimado <= limite_bytes,
    }
}

/// Estima a cena do contrato: malhas por hash único (sem contar duas vezes `shared`), texturas
/// declaradas (dimensão ausente assume [`TEXTOURA_PADRAO_LADO`]), triângulos do BVH e buffers de
/// acumulação na resolução interna informada.
#[must_use]
pub fn estimar_cena_gpu(scene: &SceneSnapshot, largura_interna: u32, altura_interna: u32, buffers_acumulacao: u32, lado_bloco: u32) -> OrcamentoCenaGpu {
    let mut malhas_por_hash = std::collections::BTreeMap::<&str, u64>::new();
    let mut triangulos = 0_u64;
    for entity in &scene.entities {
        let Some(mesh) = &entity.mesh else { continue };
        let tri = u64::from(mesh.index_count.max(1)) / 3;
        triangulos = triangulos.saturating_add(tri);
        let bytes = u64::from(mesh.vertex_count)
            .saturating_mul(3 + if mesh.normals.is_empty() { 0 } else { 3 } + if mesh.uvs.is_empty() { 0 } else { 2 })
            .saturating_mul(4)
            .saturating_add(u64::from(mesh.index_count).saturating_mul(4));
        malhas_por_hash
            .entry(mesh.hash.as_str())
            .and_modify(|current| *current = (*current).max(bytes))
            .or_insert(bytes);
    }
    let malhas_bytes = malhas_por_hash.values().copied().fold(0_u64, u64::saturating_add);
    let texturas = scene
        .textures
        .iter()
        .map(|tex| {
            let lado_w = tex.width.unwrap_or(TEXTOURA_PADRAO_LADO);
            let lado_h = tex.height.unwrap_or(TEXTOURA_PADRAO_LADO);
            TexturaGpu {
                largura: lado_w,
                altura: lado_h,
                canais: 4,
            }
        })
        .collect();
    OrcamentoCenaGpu {
        malhas_bytes,
        texturas,
        triangulos_bvh: triangulos,
        largura_interna: largura_interna.max(1),
        altura_interna: altura_interna.max(1),
        buffers_acumulacao,
        lado_bloco: lado_bloco.max(1),
        blocos_em_voo: 1,
        extras_bytes: 0,
    }
}

/// Limite de memória estimado a partir da VRAM informada pelo adaptador (MiB); sem VRAM usa o
/// teto conservador [`LIMITE_PADRAO_SEM_VRAM_MB`].
#[must_use]
pub fn limite_adaptador_bytes(vram_mb: Option<u32>) -> u64 {
    let mb = u64::from(vram_mb.filter(|v| *v > 0).unwrap_or(LIMITE_PADRAO_SEM_VRAM_MB as u32).min(u32::MAX));
    mb.saturating_mul(1024).saturating_mul(1024).saturating_mul(FRACAO_VRAM_UTILIZAVEL) / PERCENTUAL
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cena_base() -> OrcamentoCenaGpu {
        OrcamentoCenaGpu {
            malhas_bytes: 1_024,
            texturas: vec![TexturaGpu {
                largura: 1_024,
                altura: 1_024,
                canais: 4,
            }],
            triangulos_bvh: 2,
            largura_interna: 100,
            altura_interna: 100,
            buffers_acumulacao: 1,
            lado_bloco: 128,
            blocos_em_voo: 1,
            extras_bytes: 0,
        }
    }

    #[test]
    fn estimativa_soma_malhas_texturas_bvh_e_acumulacao_com_literais() {
        // Textura 1024² × 4 canais = 4 194 304; mip chain = base + base/3 = 5 592 405.
        let base = cena_base();
        assert_eq!(textura_bytes_mip(base.texturas[0], 1024), 5_592_405);
        // BVH: 2 triângulos × 96 = 192.
        // Acumulação: 100×100 × 8 = 80 000.
        // Bloco: 128×128 × 12 = 196 608.
        let esperado = 1_024 + 5_592_405 + 192 + 80_000 + 196_608;
        assert_eq!(estimar_bytes(&base, 1024, 100, 128), esperado);
    }

    #[test]
    fn abaixo_do_limite_nao_reduz_nada() {
        let base = cena_base();
        let limite = estimar_bytes(&base, 1024, 100, 128) + 1;
        let plano = planejar_memoria_gpu(&base, limite);
        assert!(plano.cabe);
        assert!(plano.reducoes.is_empty());
        assert!(plano.avisos().is_empty());
        assert_eq!(plano.texturas_lado_max, 1024);
        assert_eq!(plano.escala_interna_pct, 100);
        assert_eq!(plano.lado_bloco, 128);
    }

    #[test]
    fn limite_falso_reduz_texturas_por_mip_primeiro() {
        // Limite apertado que cabe só reduzindo a textura para 512 (mip):
        // texto 512² ×4 = 1 048 576; mip = 1 048 576 + 349 525 = 1 398 101.
        // Resto fixo (malhas + BVH + acumulação + bloco) = 1 024 + 192 + 80 000 + 196 608 = 277 824.
        let base = cena_base();
        let limite = 1_398_101 + 277_824;
        let plano = planejar_memoria_gpu(&base, limite);
        assert!(plano.cabe);
        assert_eq!(plano.reducoes, vec![ReducaoMemoria::TexturasMip]);
        assert_eq!(plano.texturas_lado_max, 512);
        assert_eq!(plano.escala_interna_pct, 100);
        assert_eq!(plano.lado_bloco, 128);
        assert_eq!(plano.estimado_bytes, limite);
    }

    #[test]
    fn depois_das_texturas_reduz_resolucao_interna_e_blocos_em_ordem() {
        // Limite entre a estimativa com textura em 64 e a resolução cheia:
        // textura 64² ×4 = 16 384; mip = 16 384 + 5 461 = 21 845.
        // resto fixo = 1 024 + 192 + 80 000 + 196 608 = 277 824; total = 299 669.
        // Com limite 250 000: textura já em 64, reduz escala 100→75→50 (acumulação cai 80k→45k→20k)
        // e ainda pode precisar de bloco. Calculamos literalmente:
        // 75%: acumulação 75×75×8 = 45 000; total = 1 024+21 845+192+45 000+196 608 = 264 669 > 250 000.
        // 50%: acumulação 50×50×8 = 20 000; total = 239 669 <= 250 000.
        let base = cena_base();
        let plano = planejar_memoria_gpu(&base, 250_000);
        assert!(plano.cabe);
        assert_eq!(plano.reducoes, vec![ReducaoMemoria::TexturasMip, ReducaoMemoria::ResolucaoInterna]);
        assert_eq!(plano.texturas_lado_max, 64);
        assert_eq!(plano.escala_interna_pct, 50);
        assert_eq!(plano.lado_bloco, 128);
        assert_eq!(plano.estimado_bytes, 239_669);
        assert_eq!(plano.avisos(), vec!["texturas_mip", "resolucao_interna"]);
    }

    #[test]
    fn limite_muito_apertado_reduz_blocos_e_assinala_quando_nao_cabe() {
        let base = cena_base();
        let plano = planejar_memoria_gpu(&base, 200_000);
        assert!(plano.cabe);
        assert!(plano.reducoes.contains(&ReducaoMemoria::Blocos));
        assert_eq!(plano.lado_bloco, 64);
        // 64×64 × 12 = 49 152; total = 1 024 + 21 845 + 192 + 20 000 + 49 152 = 92 213.
        assert_eq!(plano.estimado_bytes, 92_213);

        let impossivel = planejar_memoria_gpu(&base, 1_000);
        assert!(!impossivel.cabe);
        assert_eq!(impossivel.lado_bloco, 64);
        assert_eq!(impossivel.escala_interna_pct, 50);
        assert_eq!(impossivel.texturas_lado_max, 64);
        // Mesmo no piso, não inventa redução abaixo dos mínimos e avisa que não cabe.
        assert_eq!(impossivel.estimado_bytes, 92_213);
    }

    #[test]
    fn estimar_cena_conta_malha_shared_uma_vez_e_textura_declarada() {
        use render_core::scene::{SceneEntity, SceneHash, SceneMesh, SceneTexture};
        let mut snap = SceneSnapshot {
            contract: render_core::params::SCENE_CONTRACT.to_owned(),
            project_id: "p".to_owned(),
            project_name: "P".to_owned(),
            revision: 1,
            units: Default::default(),
            axes: Default::default(),
            scene_hash: SceneHash::sha256("0".repeat(64)),
            entities: Vec::new(),
            materials: Vec::new(),
            textures: Vec::new(),
            lights: Vec::new(),
            camera: Default::default(),
            terrain: Default::default(),
            visibility: Default::default(),
            overrides: Default::default(),
        };
        for id in ["e1", "e2"] {
            let mut entity = SceneEntity::new(id, "wall");
            entity.mesh = Some(SceneMesh {
                hash: "mesmo-hash".to_owned(),
                vertex_count: 10,
                index_count: 6,
                normals: vec![0.0; 30],
                ..Default::default()
            });
            snap.entities.push(entity);
        }
        snap.textures.push(SceneTexture {
            id: "t1".to_owned(),
            mime: "image/png".to_owned(),
            hash: "h".to_owned(),
            uri: "t.png".to_owned(),
            color_space: Default::default(),
            normal_convention: Default::default(),
            width: Some(256),
            height: Some(128),
        });
        let orc = estimar_cena_gpu(&snap, 200, 100, 2, 64);
        // Malha única: posições 10×3×4=120 + normais 30×4=120 + índices 6×4=24 = 264; mesmo hash conta uma vez.
        // BVH: 2 entidades × (6/3 = 2 triângulos) = 4 triângulos.
        assert_eq!(orc.malhas_bytes, 264);
        assert_eq!(orc.triangulos_bvh, 4);
        assert_eq!(
            orc.texturas,
            vec![TexturaGpu {
                largura: 256,
                altura: 128,
                canais: 4
            }]
        );
        assert_eq!(orc.largura_interna, 200);
        assert_eq!(orc.altura_interna, 100);
        assert_eq!(orc.buffers_acumulacao, 2);
        assert_eq!(orc.lado_bloco, 64);
    }

    #[test]
    fn limite_do_adaptador_usa_sessenta_por_cento_da_vram_ou_teto_conservador() {
        // 1000 MiB × 1 MiB × 60 % = 629 145 600 bytes.
        assert_eq!(limite_adaptador_bytes(Some(1_000)), 629_145_600);
        // Sem VRAM: 1024 MiB × 1 MiB × 60 % = 644 245 094 bytes (truncado pela divisão inteira).
        assert_eq!(limite_adaptador_bytes(None), 644_245_094);
        assert_eq!(limite_adaptador_bytes(Some(0)), 644_245_094);
    }
}
