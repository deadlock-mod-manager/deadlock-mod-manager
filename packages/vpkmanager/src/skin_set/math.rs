//! Rest-pose transforms for model skeleton bones.

/// A bone transform: translation, rotation quaternion (x, y, z, w), uniform scale.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) struct Transform {
    pub pos: [f64; 3],
    pub rot: [f64; 4],
    pub scale: f64,
}

impl Transform {
    pub const IDENTITY: Self = Self {
        pos: [0.0; 3],
        rot: [0.0, 0.0, 0.0, 1.0],
        scale: 1.0,
    };

    /// `child` expressed in this transform's frame, in this frame's parent space.
    pub fn then(&self, child: &Self) -> Self {
        let offset = rotate(self.rot, child.pos.map(|c| c * self.scale));
        Self {
            pos: [0, 1, 2].map(|i| self.pos[i] + offset[i]),
            rot: multiply(self.rot, child.rot),
            scale: self.scale * child.scale,
        }
    }

    pub fn inverse(&self) -> Self {
        let rot = [-self.rot[0], -self.rot[1], -self.rot[2], self.rot[3]];
        let back = rotate(rot, self.pos);
        Self {
            pos: back.map(|c| -c / self.scale),
            rot,
            scale: 1.0 / self.scale,
        }
    }

    /// The row-major 3x4 inverse bind matrix Source 2 stores per mesh bone.
    pub fn inverse_bind(&self) -> [f64; 12] {
        let r = matrix(self.rot);
        let inv = [0, 1, 2].map(|i| [0, 1, 2].map(|j| r[j][i] / self.scale));
        let t = [0, 1, 2].map(|i| {
            -(inv[i][0] * self.pos[0] + inv[i][1] * self.pos[1] + inv[i][2] * self.pos[2])
        });
        [
            inv[0][0], inv[0][1], inv[0][2], t[0], inv[1][0], inv[1][1], inv[1][2], t[1],
            inv[2][0], inv[2][1], inv[2][2], t[2],
        ]
    }
}

fn multiply(a: [f64; 4], b: [f64; 4]) -> [f64; 4] {
    let [ax, ay, az, aw] = a;
    let [bx, by, bz, bw] = b;
    [
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz,
    ]
}

fn rotate(q: [f64; 4], v: [f64; 3]) -> [f64; 3] {
    let r = matrix(q);
    [0, 1, 2].map(|i| r[i][0] * v[0] + r[i][1] * v[1] + r[i][2] * v[2])
}

fn matrix(q: [f64; 4]) -> [[f64; 3]; 3] {
    let [x, y, z, w] = q;
    [
        [
            1.0 - 2.0 * (y * y + z * z),
            2.0 * (x * y - z * w),
            2.0 * (x * z + y * w),
        ],
        [
            2.0 * (x * y + z * w),
            1.0 - 2.0 * (x * x + z * z),
            2.0 * (y * z - x * w),
        ],
        [
            2.0 * (x * z - y * w),
            2.0 * (y * z + x * w),
            1.0 - 2.0 * (x * x + y * y),
        ],
    ]
}

pub(super) fn distance(a: [f64; 3], b: [f64; 3]) -> f64 {
    ((a[0] - b[0]).powi(2) + (a[1] - b[1]).powi(2) + (a[2] - b[2]).powi(2)).sqrt()
}
