//! Validação na CPU dos shaders do denoiser (F5.4), sem dispositivo: `naga` faz o parse e a
//! validação completa. Também fixa o contrato do uniform (`DenoiseFrame` = 240 B) e as constantes
//! do kernel B3 espelhadas de `atrous.rs`.

use crate::denoise::atrous::B3_KERNEL;
use crate::denoise::gpu::{DenoiseUniform, DENOISE_ATROUS_SHADER, DENOISE_LOCAL_SIZE, DENOISE_TEMPORAL_SHADER, DENOISE_TEMPORAL_STORAGE_BINDINGS};
use crate::denoise::{GI_DENOISE_LUMA_REL_STD_FLOOR, GI_DENOISE_LUMA_STD_FLOOR};
use wgpu::naga::valid::{Capabilities, ModuleInfo, ValidationFlags, Validator};
use wgpu::naga::{front::wgsl, Block, Expression, Function, Handle, ImageClass, Module, ShaderStage, Statement, TypeInner};

fn validate(name: &str, source: &str) -> (Module, ModuleInfo) {
    let module = wgsl::parse_str(source).unwrap_or_else(|error| panic!("{name}: parse WGSL falhou:\n{}", error.emit_to_string(source)));
    let info = Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .unwrap_or_else(|error| panic!("{name}: validação naga falhou:\n{}", error.emit_to_string(source)));
    (module, info)
}

fn entries(module: &Module) -> Vec<(&str, ShaderStage)> {
    module.entry_points.iter().map(|entry| (entry.name.as_str(), entry.stage)).collect()
}

/// Valor literal de `const NOME: f32 = valor;` no WGSL.
fn wgsl_const_f32(source: &str, name: &str) -> f32 {
    let prefix = format!("const {name}: f32 = ");
    let line = source
        .lines()
        .find(|line| line.starts_with(&prefix))
        .unwrap_or_else(|| panic!("const {name} ausente no WGSL"));
    line[prefix.len()..].trim_end_matches(';').parse().expect("literal f32")
}

fn frame_span(module: &Module, name: &str) -> (u32, usize) {
    let ty = module
        .types
        .iter()
        .find_map(|(_, ty)| (ty.name.as_deref() == Some(name)).then_some(ty))
        .unwrap_or_else(|| panic!("struct {name}"));
    let TypeInner::Struct { members, span } = &ty.inner else {
        panic!("{name} não é struct");
    };
    (*span, members.len())
}

/// Chamadas diretas de uma função (inclusive dentro de blocos, `if`, `switch` e laços).
fn called_functions(function: &Function) -> Vec<Handle<Function>> {
    fn walk(block: &Block, out: &mut Vec<Handle<Function>>) {
        for statement in block {
            match statement {
                Statement::Block(block) => walk(block, out),
                Statement::If { accept, reject, .. } => {
                    walk(accept, out);
                    walk(reject, out);
                }
                Statement::Switch { cases, .. } => {
                    for case in cases {
                        walk(&case.body, out);
                    }
                }
                Statement::Loop { body, continuing, .. } => {
                    walk(body, out);
                    walk(continuing, out);
                }
                Statement::Call { function, .. } => out.push(*function),
                _ => {}
            }
        }
    }
    let mut out = Vec::new();
    walk(&function.body, &mut out);
    out
}

/// Nomes das texturas de armazenamento usadas por um ponto de entrada (as suas e as das funções
/// que ele chama). É exatamente o que `max_storage_textures_per_shader_stage` limita por estágio.
fn storage_textures_used_by(module: &Module, info: &ModuleInfo, entry: &wgpu::naga::EntryPoint) -> Vec<String> {
    let mut used = vec![false; module.global_variables.len()];
    for (_, expression) in entry.function.expressions.iter() {
        if let Expression::GlobalVariable(global) = expression {
            used[global.index()] = true;
        }
    }
    for function in called_functions(&entry.function) {
        for (index, usage) in info[function].global_uses.iter().enumerate() {
            if !usage.is_empty() {
                used[index] = true;
            }
        }
    }
    let mut names: Vec<String> = module
        .global_variables
        .iter()
        .zip(used)
        .filter_map(|((_, global), used)| {
            if !used {
                return None;
            }
            let TypeInner::Image {
                class: ImageClass::Storage { .. },
                ..
            } = &module.types[global.ty].inner
            else {
                return None;
            };
            Some(global.name.clone().unwrap_or_default())
        })
        .collect();
    names.sort();
    names
}

#[test]
fn shaders_do_denoiser_parseiam_e_validam_na_cpu() {
    for (name, source) in [("denoise_temporal", DENOISE_TEMPORAL_SHADER), ("denoise_atrous", DENOISE_ATROUS_SHADER)] {
        let (module, _) = validate(name, source);
        for entry in module.entry_points {
            assert_eq!(entry.workgroup_size[..2], [DENOISE_LOCAL_SIZE, DENOISE_LOCAL_SIZE], "{name}: {}", entry.name);
        }
    }
}

#[test]
fn temporal_tem_um_compute_e_atrous_tem_dois() {
    let (temporal, _) = validate("denoise_temporal", DENOISE_TEMPORAL_SHADER);
    assert_eq!(entries(&temporal), vec![("cs_temporal", ShaderStage::Compute)]);
    let (atrous, _) = validate("denoise_atrous", DENOISE_ATROUS_SHADER);
    let names = entries(&atrous);
    assert_eq!(names.len(), 2, "{names:?}");
    assert!(names.contains(&("cs_atrous", ShaderStage::Compute)), "{names:?}");
    assert!(names.contains(&("cs_remodulate", ShaderStage::Compute)), "{names:?}");
}

#[test]
fn texturas_de_armazenamento_por_ponto_de_entrada_cabem_no_limite_do_dispositivo() {
    // `wgpu::Limits::default()` (o que o sidecar pede em `render-raster/src/gpu.rs`) tem
    // `max_storage_textures_per_shader_stage = 4`; a janela de GPU T2 recusou o temporal com 5
    // ("Too many bindings of type StorageTextures in Stage COMPUTE, limit is 4"). O temporal agora
    // escreve 2 (cor e momentos) e a geometria vai por `copy_texture_to_texture`.
    const LIMITE: usize = 4;
    assert_eq!(LIMITE, wgpu::Limits::default().max_storage_textures_per_shader_stage as usize);
    // (shader, fonte, entrada, contagem literal esperada).
    let cases = [
        ("denoise_temporal", DENOISE_TEMPORAL_SHADER, "cs_temporal", 2),
        ("denoise_atrous", DENOISE_ATROUS_SHADER, "cs_atrous", 1),
        ("denoise_atrous", DENOISE_ATROUS_SHADER, "cs_remodulate", 1),
    ];
    for (name, source, entry_name, expected) in cases {
        let (module, info) = validate(name, source);
        let entry = module
            .entry_points
            .iter()
            .find(|entry| entry.name == entry_name)
            .unwrap_or_else(|| panic!("{name}: entrada {entry_name}"));
        let storage = storage_textures_used_by(&module, &info, entry);
        assert!(
            storage.len() <= LIMITE,
            "{name}:{entry_name} usa {} texturas de armazenamento {storage:?}, limite {LIMITE}",
            storage.len()
        );
        assert_eq!(storage.len(), expected, "{name}:{entry_name}: {storage:?}");
    }
}

#[test]
fn bindings_de_armazenamento_do_temporal_batem_com_o_layout() {
    // O layout é montado em `gpu.rs` a partir de `DENOISE_TEMPORAL_STORAGE_BINDINGS`; aqui o mesmo
    // conjunto é lido do WGSL validado. Uma binding de armazenamento órfã no layout (o erro da
    // janela) reprova antes de qualquer GPU.
    let (module, _) = validate("denoise_temporal", DENOISE_TEMPORAL_SHADER);
    let mut bindings: Vec<u32> = module
        .global_variables
        .iter()
        .filter_map(|(_, global)| {
            let TypeInner::Image {
                class: ImageClass::Storage { .. },
                ..
            } = &module.types[global.ty].inner
            else {
                return None;
            };
            let binding = global.binding.as_ref()?;
            (binding.group == 1).then_some(binding.binding)
        })
        .collect();
    bindings.sort_unstable();
    assert_eq!(bindings, DENOISE_TEMPORAL_STORAGE_BINDINGS.to_vec());
}

#[test]
fn struct_do_uniforme_bate_com_o_tamanho_rust() {
    // DenoiseFrame: 2 matrizes (128 B) + 8 vetores de 16 B (128 B) = 256 B, o mesmo de `DenoiseUniform`.
    for (name, source) in [("denoise_temporal", DENOISE_TEMPORAL_SHADER), ("denoise_atrous", DENOISE_ATROUS_SHADER)] {
        let (module, _) = validate(name, source);
        let (span, members) = frame_span(&module, "DenoiseFrame");
        assert_eq!(span as usize, std::mem::size_of::<DenoiseUniform>(), "{name}");
        assert_eq!(span, 256, "{name}");
        assert_eq!(members, 10, "{name}");
    }
}

#[test]
fn constantes_do_kernel_b3_no_wgsl_batem_com_atrous_rs() {
    assert_eq!(wgsl_const_f32(DENOISE_ATROUS_SHADER, "K0"), B3_KERNEL[0]);
    assert_eq!(wgsl_const_f32(DENOISE_ATROUS_SHADER, "K1"), B3_KERNEL[1]);
    assert_eq!(wgsl_const_f32(DENOISE_ATROUS_SHADER, "K2"), B3_KERNEL[2]);
    // Piso relativo da guia de luma do à-trous (W26a): o denominador não pode congelar em face plana.
    assert_eq!(
        wgsl_const_f32(DENOISE_ATROUS_SHADER, "LUMA_GUIDE_FLOOR_REL"),
        crate::denoise::GI_DENOISE_LUMA_FLOOR_REL
    );
}

#[test]
fn pisos_do_desvio_de_luma_batem_com_rust() {
    // O reinício do histórico a cada quadro pela luma era o grão da W25d; os pisos têm de ser os
    // mesmos nos dois lados (0,1 absoluto e 20 % relativo).
    assert_eq!(wgsl_const_f32(DENOISE_TEMPORAL_SHADER, "LUMA_STD_FLOOR"), GI_DENOISE_LUMA_STD_FLOOR);
    assert_eq!(wgsl_const_f32(DENOISE_TEMPORAL_SHADER, "LUMA_REL_STD_FLOOR"), GI_DENOISE_LUMA_REL_STD_FLOOR);
    assert_eq!(GI_DENOISE_LUMA_STD_FLOOR, 0.1);
    assert_eq!(GI_DENOISE_LUMA_REL_STD_FLOOR, 0.2);
}
