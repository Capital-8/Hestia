//! Exportações C (WebAssembly) da cena por partes.

use std::cell::RefCell;
use std::collections::HashMap;

use crate::vista3d_bvh::{definir_saida_segs, ParamsVista3d};
use crate::vista3d_partes::CenaPartesVista3d;
use crate::vista3d_partes_linhas::linhas_ocultas_partes;

thread_local! {
    static CENAS_PARTES: RefCell<HashMap<u32, CenaPartesVista3d>> = RefCell::new(HashMap::new());
    static PROX_HANDLE_PARTES: RefCell<u32> = const { RefCell::new(1) };
}

#[no_mangle]
pub extern "C" fn vista3d_partes_criar() -> u32 {
    let handle = PROX_HANDLE_PARTES.with(|h| {
        let mut g = h.borrow_mut();
        let a = *g;
        *g = a.wrapping_add(1).max(1);
        a
    });
    CENAS_PARTES.with(|m| {
        m.borrow_mut().insert(handle, CenaPartesVista3d::default());
    });
    handle
}

#[no_mangle]
pub extern "C" fn vista3d_partes_destruir(handle: u32) {
    CENAS_PARTES.with(|m| {
        m.borrow_mut().remove(&handle);
    });
}

#[no_mangle]
pub extern "C" fn vista3d_partes_definir(
    handle: u32,
    parte_id: u32,
    pos_ptr: *const f32,
    pos_len: usize,
    idx_ptr: *const u32,
    idx_len: usize,
    edges_ptr: *const f32,
    edges_len: usize,
) -> u32 {
    let pos = if pos_ptr.is_null() || pos_len == 0 {
        Vec::new()
    } else {
        unsafe { std::slice::from_raw_parts(pos_ptr, pos_len) }.to_vec()
    };
    let idx = if idx_ptr.is_null() || idx_len == 0 {
        Vec::new()
    } else {
        unsafe { std::slice::from_raw_parts(idx_ptr, idx_len) }.to_vec()
    };
    let edges = if edges_ptr.is_null() || edges_len == 0 {
        &[][..]
    } else {
        unsafe { std::slice::from_raw_parts(edges_ptr, edges_len) }
    };
    CENAS_PARTES.with(|m| {
        m.borrow_mut().get_mut(&handle).map_or(0, |c| {
            c.definir_parte(parte_id, pos, idx, edges);
            1
        })
    })
}

#[no_mangle]
pub extern "C" fn vista3d_partes_remover(handle: u32, parte_id: u32) {
    CENAS_PARTES.with(|m| {
        if let Some(c) = m.borrow_mut().get_mut(&handle) {
            c.remover_parte(parte_id);
        }
    });
}

#[no_mangle]
pub extern "C" fn vista3d_partes_linhas_ocultas(
    handle: u32,
    params_ptr: *const f64,
    caixas_ptr: *const f32,
    n_caixas: usize,
) -> usize {
    if params_ptr.is_null() {
        return 0;
    }
    let p = unsafe { std::slice::from_raw_parts(params_ptr, 46) };
    let mut view_proj = [0.0f64; 16];
    view_proj.copy_from_slice(&p[0..16]);
    let mut view = [0.0f64; 16];
    view.copy_from_slice(&p[16..32]);
    let params = ParamsVista3d {
        view_proj,
        view,
        cam_pos: [p[32], p[33], p[34]],
        dir_para_cam: [p[35], p[36], p[37]],
        perspectiva: p[38] != 0.0,
        eps_perto: p[39],
        bias: p[40],
        raio_max: p[41],
        vp_x: p[42],
        vp_y: p[43],
        vp_w: p[44],
        vp_h: p[45],
    };
    let mut caixas = Vec::with_capacity(n_caixas);
    if !caixas_ptr.is_null() && n_caixas > 0 {
        let raw = unsafe { std::slice::from_raw_parts(caixas_ptr, n_caixas * 6) };
        for i in 0..n_caixas {
            let o = i * 6;
            caixas.push([
                raw[o],
                raw[o + 1],
                raw[o + 2],
                raw[o + 3],
                raw[o + 4],
                raw[o + 5],
            ]);
        }
    }
    let segs = CENAS_PARTES.with(|m| {
        if let Some(c) = m.borrow_mut().get_mut(&handle) {
            linhas_ocultas_partes(c, &params, &caixas)
        } else {
            Vec::new()
        }
    });
    definir_saida_segs(segs)
}

#[no_mangle]
pub extern "C" fn vista3d_partes_stats(handle: u32, out_ptr: *mut u32) -> u32 {
    if out_ptr.is_null() {
        return 0;
    }
    CENAS_PARTES.with(|m| {
        let map = m.borrow();
        let Some(c) = map.get(&handle) else {
            return 0;
        };
        unsafe {
            for i in 0..4 {
                *out_ptr.add(i) = c.last_stats[i];
            }
        }
        1
    })
}
