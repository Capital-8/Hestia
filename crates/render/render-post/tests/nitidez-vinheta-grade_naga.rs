//! Validação na CPU do shader do `grade` (W13d), sem dispositivo: `naga` (a crate que o wgpu usa)
//! faz o parse e a validação completa do módulo. Também fixa o contrato do uniform (`struct Grade`
//! = 96 B = 6 × vec4, o mesmo layout de `GradeParams`) e os quatro pontos de entrada.

use render_post::grade::{GradeParams, GRADE_SHADER};
use wgpu::naga::valid::{Capabilities, ModuleInfo, ValidationFlags, Validator};
use wgpu::naga::{front::wgsl, Module, ShaderStage, TypeInner};

fn validate(name: &str, source: &str) -> (Module, ModuleInfo) {
    let module = wgsl::parse_str(source).unwrap_or_else(|error| panic!("{name}: parse WGSL falhou:\n{}", error.emit_to_string(source)));
    let info = Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .unwrap_or_else(|error| panic!("{name}: validação naga falhou:\n{}", error.emit_to_string(source)));
    (module, info)
}

#[test]
fn shader_do_grade_parseia_e_valida_na_cpu() {
    let (module, _) = validate("grade", GRADE_SHADER);
    let entries: Vec<(&str, ShaderStage)> = module.entry_points.iter().map(|entry| (entry.name.as_str(), entry.stage)).collect();
    assert_eq!(
        entries,
        vec![
            ("vs_grade", ShaderStage::Vertex),
            ("fs_sharpen", ShaderStage::Fragment),
            ("fs_grade", ShaderStage::Fragment),
            ("fs_vignette", ShaderStage::Fragment),
        ]
    );
}

#[test]
fn uniform_do_grade_tem_seis_vec4_como_o_rust() {
    let (module, _) = validate("grade", GRADE_SHADER);
    let ty = module
        .types
        .iter()
        .find_map(|(_, ty)| (ty.name.as_deref() == Some("Grade")).then_some(ty))
        .expect("struct Grade no WGSL");
    let TypeInner::Struct { members, span } = &ty.inner else {
        panic!("Grade não é struct");
    };
    assert_eq!(*span, 96, "span do struct Grade");
    assert_eq!(members.len(), 6, "membros do struct Grade");
    assert_eq!(std::mem::size_of::<GradeParams>(), 96, "tamanho de GradeParams");
}

#[test]
fn os_tres_passes_usam_os_grupos_zero_e_um() {
    let (module, info) = validate("grade", GRADE_SHADER);
    for name in ["fs_sharpen", "fs_grade", "fs_vignette"] {
        let index = module.entry_points.iter().position(|entry| entry.name == name).expect("ponto de entrada");
        let function = info.get_entry_point(index);
        let mut groups: Vec<u32> = module
            .global_variables
            .iter()
            .filter(|(handle, _)| function[*handle] != wgpu::naga::valid::GlobalUse::empty())
            .filter_map(|(_, variable)| variable.binding.map(|binding| binding.group))
            .collect();
        groups.sort_unstable();
        groups.dedup();
        assert_eq!(groups, vec![0, 1], "{name}: grupos de bind");
    }
}
