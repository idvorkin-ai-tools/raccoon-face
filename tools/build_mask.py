#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=2"]
# ///
"""Cut web/models/mask.bin out of Google's GNM v4 head (Apache 2.0).

    tools/build_mask.py gnm_openxr_head.npz

The model: https://huggingface.co/google/gnm-v4, file v4_0/gnm_openxr_head.npz,
sha256 92b12b27...544229. Kept: the front of the face, mouth and eyeballs, and the
expression shapes. Dropped: identity, neck, back of the head.

Layout: uint32 length of a JSON header, the header (padded to 4 bytes), then the
arrays it lists, each {name, type, shape}, back to back and padded to 4 bytes.
Shapes are int16; multiply shape i by scales[i] for metres.
"""

import hashlib
import json
import struct
import sys
from pathlib import Path

import numpy as np

SHA = "92b12b276fa9612c529ff58ff68847691ba31ec3551f498f8f7e32a5dc544229"
OUT = Path(__file__).resolve().parent.parent / "web/models/mask.bin"
# what a vertex is, later ones win
PARTS = ["hockey_mask", "mouth_sock", "gums", "teeth", "tongue", "scleras", "irises", "pupils"]


def main() -> None:
    source = Path(sys.argv[1])
    if hashlib.sha256(source.read_bytes()).hexdigest() != SHA:
        sys.exit(f"{source} is not the pinned GNM file")
    z = np.load(source, allow_pickle=False)
    groups = {str(n): w > 0.5 for n, w in zip(z["vertex_group_names"], z["vertex_groups"], strict=True)}
    n = len(z["template_vertex_positions"])
    part = np.full(n, 255, np.uint8)
    for i, name in enumerate(PARTS):
        part[groups[name]] = i
    keep = part != 255
    new = np.full(n, -1)
    new[keep] = np.arange(keep.sum())

    tri = new[z["triangles"]]
    tri = tri[(tri >= 0).all(1)]
    skin = new.copy()
    skin[~groups["hockey_mask"]] = -1
    quads = skin[z["quads"]]
    quads = quads[(quads >= 0).all(1)]
    edges = np.concatenate([quads[:, [i, (i + 1) % 4]] for i in range(4)])
    edges = np.unique(np.sort(edges, axis=1), axis=0)

    basis = z["expression_basis"][:, keep]
    scales = np.abs(basis).max(axis=(1, 2)) / 32767
    scales[scales == 0] = 1
    side = np.where(groups["left_eye"][keep], 1, np.where(groups["right_eye"][keep], 2, 0))
    arrays = {
        "position": z["template_vertex_positions"][keep].astype("<f4"),
        "shapes": np.round(basis / scales[:, None, None]).astype("<i2"),
        "triangles": tri.astype("<u2"),
        "edges": edges.astype("<u2"),
        "part": part[keep],
        "eye": side.astype(np.uint8),
    }
    header = {
        "source": "google/gnm-v4 v4_0/gnm_openxr_head.npz (Apache-2.0)",
        "parts": PARTS,
        "names": [str(s) for s in z["expression_names"]],
        "scales": [float(s) for s in scales],
        "eyes": z["template_joint_positions"][2:4].astype(float).tolist(),
        "arrays": [{"name": k, "type": a.dtype.name, "shape": a.shape} for k, a in arrays.items()],
    }
    head = json.dumps(header, separators=(",", ":")).encode()
    head += b" " * (-len(head) % 4)
    blob = struct.pack("<I", len(head)) + head
    for a in arrays.values():
        raw = a.tobytes()
        blob += raw + b"\0" * (-len(raw) % 4)
    OUT.write_bytes(blob)
    print(f"{OUT}: {keep.sum()} vertices, {len(tri)} triangles, {len(blob) / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
