//! Testes da cena por partes.

use crate::vista3d_bvh::{construir_bvh, criar_cena, linhas_ocultas_de_cena};
use crate::vista3d_bvh::{para_papel, ParamsVista3d};
use crate::vista3d_partes::CenaPartesVista3d;
use crate::vista3d_partes_linhas::linhas_ocultas_partes;
use crate::vista3d_zbuf::ZBufConservador;

fn params_teste() -> ParamsVista3d {
    ParamsVista3d {
        view_proj: [
            0.25, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.25, 0.0, 0.0, -0.5, -0.5, 0.0, 1.0,
        ],
        view: [
            1.0, 0.0, 0.0, 0.0, 0.0, 0.0, -1.0, 0.0, 0.0, 1.0, 0.0, 0.0, -2.0, -2.0, -5.0, 1.0,
        ],
        cam_pos: [2.0, 5.0, 2.0],
        dir_para_cam: [0.0, 1.0, 0.0],
        perspectiva: false,
        eps_perto: 0.1,
        bias: 0.002,
        raio_max: 50.0,
        vp_x: 0.0,
        vp_y: 0.0,
        vp_w: 100.0,
        vp_h: 100.0,
    }
}

#[test]
fn incremental_reaproveita_partes_e_mantem_paridade() {
    let p = params_teste();
    let pos0 = vec![0.0, 1.0, 0.0, 4.0, 1.0, 0.0, 4.0, 1.0, 3.0, 0.0, 1.0, 3.0];
    let idx0 = vec![0, 1, 2, 0, 2, 3];
    let ed0 = vec![0.5, 0.0, 1.5, 3.5, 0.0, 1.5, 0.5, 0.0, 5.0, 3.5, 0.0, 5.0];
    let pos1 = vec![
        10.0, 1.0, 0.0, 14.0, 1.0, 0.0, 14.0, 1.0, 3.0, 10.0, 1.0, 3.0,
    ];
    let ed1 = vec![10.5, 0.0, 5.0, 13.5, 0.0, 5.0];

    let mut cp = CenaPartesVista3d::default();
    cp.definir_parte(0, pos0.clone(), idx0.clone(), &ed0);
    cp.definir_parte(1, pos1.clone(), idx0.clone(), &ed1);
    let segs1 = linhas_ocultas_partes(&mut cp, &p);

    cp.definir_parte(0, pos0.clone(), idx0.clone(), &ed0);
    let segs2 = linhas_ocultas_partes(&mut cp, &p);
    assert_eq!(segs1, segs2);
    assert!(cp.last_stats[1] >= 1, "parte 1 deve ser reaproveitada");
    assert!(
        cp.last_stats[2] >= 1,
        "arestas da parte 1 devem ser reaproveitadas"
    );

    let mut all_pos = pos0;
    all_pos.extend_from_slice(&pos1);
    let mut all_idx = idx0.clone();
    all_idx.extend(idx0.iter().map(|i| i + 4));
    let mut all_ed = ed0;
    all_ed.extend_from_slice(&ed1);
    let mono = criar_cena(all_pos, all_idx, &all_ed);
    assert_eq!(segs2, linhas_ocultas_de_cena(&mono, &p));
}

#[test]
fn parte_suja_reaproveita_arestas_intactas_com_paridade() {
    let p = params_teste();
    // Parte 0 com parede esquerda em x=[0, 4] e parede direita em x=[20, 24]
    let pos0 = vec![
        0.0, 1.0, 0.0, 4.0, 1.0, 0.0, 4.0, 1.0, 3.0, 0.0, 1.0, 3.0, 20.0, 1.0, 0.0, 24.0, 1.0, 0.0,
        24.0, 1.0, 3.0, 20.0, 1.0, 3.0,
    ];
    let idx0 = vec![0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7];
    let ed0 = vec![0.5, 0.0, 1.5, 3.5, 0.0, 1.5, 20.5, 0.0, 5.0, 23.5, 0.0, 5.0];
    let mut cp = CenaPartesVista3d::default();
    cp.definir_parte(0, pos0.clone(), idx0.clone(), &ed0);
    let _ = linhas_ocultas_partes(&mut cp, &p);

    // Move somente a aresta esquerda em x=[0, 4] -> parte 0 fica suja, mas a aresta direita e intacta.
    let ed0_novo = vec![0.5, 0.0, 4.0, 3.5, 0.0, 4.0, 20.5, 0.0, 5.0, 23.5, 0.0, 5.0];
    cp.definir_parte(0, pos0.clone(), idx0.clone(), &ed0_novo);
    let segs_inc = linhas_ocultas_partes(&mut cp, &p);
    assert!(
        cp.last_stats[2] >= 1,
        "aresta intacta dentro da parte suja deve ser reaproveitada"
    );
    assert_eq!(
        cp.last_stats[3], 1,
        "somente a aresta alterada deve ser recalculada"
    );
    assert!(
        cp.partes[&0].prev_data.is_none(),
        "prev_data deve ser limpo apos o uso"
    );

    let mono = criar_cena(pos0, idx0, &ed0_novo);
    assert_eq!(segs_inc, linhas_ocultas_de_cena(&mono, &p));
}

#[test]
fn hiz_conservador_equivale_a_sem_hiz() {
    let p = params_teste();
    let pos = vec![0.0, 1.0, 0.0, 4.0, 1.0, 0.0, 4.0, 1.0, 3.0, 0.0, 1.0, 3.0];
    let idx = vec![0, 1, 2, 0, 2, 3];
    let bvh = construir_bvh(pos, idx);
    let zb = ZBufConservador::construir(&bvh, &p).unwrap();
    let a = [0.5, 0.0, 1.5];
    let b = [3.5, 0.0, 1.5];
    let pa = para_papel(a, &p);
    let pb = para_papel(b, &p);
    assert!(
        zb.aresta_definitivamente_ocluida(a, b, pa, pb, &p)
            || !zb.definitivamente_ocluido([2.0, 0.0, 5.0], &p)
    );
    assert!(!zb.definitivamente_ocluido([2.0, 0.0, 5.0], &p));
}

#[test]
fn triangulo_que_muda_invalida_o_que_ficava_atras_dele() {
    // O reaproveitamento compara profundidades: a matriz de vista tem de concordar com o lado da câmera (em +y).
    let mut p = params_teste();
    p.view[6] = 1.0;
    let fundo = vec![0.5, 0.0, 1.5, 3.5, 0.0, 1.5];
    let longe = vec![4.5, 0.0, 1.5, 5.5, 0.0, 1.5];
    let anteparo = vec![0.0, 1.0, 0.0, 4.0, 1.0, 0.0, 4.0, 1.0, 3.0, 0.0, 1.0, 3.0];
    let idx = vec![0, 1, 2, 0, 2, 3];

    let mut cp = CenaPartesVista3d::default();
    cp.definir_parte(0, Vec::new(), Vec::new(), &fundo);
    cp.definir_parte(1, Vec::new(), Vec::new(), &longe);
    assert_eq!(linhas_ocultas_partes(&mut cp, &p).len(), 8);

    // Surge um anteparo na frente da primeira aresta, redefinido de novo antes do próximo cálculo.
    cp.definir_parte(2, anteparo.clone(), idx.clone(), &[]);
    cp.definir_parte(2, anteparo, idx, &[]);
    assert_eq!(linhas_ocultas_partes(&mut cp, &p).len(), 4);

    cp.remover_parte(2);
    assert_eq!(linhas_ocultas_partes(&mut cp, &p).len(), 8);
}
