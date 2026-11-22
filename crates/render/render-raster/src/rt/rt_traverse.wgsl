// F4.1/F4.2: entry point em lote da travessia BVH2 (closest-hit e any-hit). O núcleo (`traverse`,
// `tri_hit`, `slab`) está em `rt_core.wgsl`, concatenado antes deste arquivo em `bvh_gpu.rs`.

const MODE_ANY: u32 = 1u;
const FLAG_VISITS: u32 = 1u;

struct Params {
    ray_count: u32,
    mode: u32,
    flags: u32,
    pad: u32,
}

struct Ray {
    origin: vec3<f32>,
    t_min: f32,
    dir: vec3<f32>,
    t_max: f32,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> nodes: array<Node>;
@group(0) @binding(2) var<storage, read> tris: array<Tri>;
@group(0) @binding(3) var<storage, read> rays: array<Ray>;
@group(0) @binding(4) var<storage, read_write> hits: array<Hit>;
@group(0) @binding(5) var<storage, read_write> visits: array<u32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let id = gid.x;
    if (id >= params.ray_count) {
        return;
    }
    let ray = rays[id];
    let result = traverse(ray.origin, ray.dir, ray.t_min, ray.t_max, params.mode == MODE_ANY);
    hits[id] = result.hit;
    if ((params.flags & FLAG_VISITS) != 0u) {
        visits[id] = result.visited;
    }
}
