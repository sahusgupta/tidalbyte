"""Export a compact, offline replay from the prepared Texas Medical Center simulation.

From the repository root, run with the simulator Python environment:
    python scripts/export_portfolio_demo.py
Prepare medical-center-brays first as described in simulator/README.md.
"""
import argparse
import base64
import hashlib
import json
import math
import sys
from pathlib import Path

import numpy as np
from shapely.geometry import LineString, Polygon, box

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "simulator" / "backend"))

from aquagrid.config import REGIONS
from aquagrid.engine import RegionEngine
from aquagrid.pipeline.network import WIDTH_M

REGION_ID = "medical-center-brays"
CENTER = (-95.39650, 29.71325)
HALF_WIDTH, HALF_HEIGHT = 310, 240
M_PER_DEG_LAT = 111_320
M_PER_DEG_LON = M_PER_DEG_LAT * math.cos(math.radians(CENTER[1]))
CLIP = box(-HALF_WIDTH, -HALF_HEIGHT, HALF_WIDTH, HALF_HEIGHT)
STORM_END = [-95.4017, 29.7084]
STAGES = [(0, "Before arrival"), (0.64, "Rain approaches"), (0.83, "Water rises"), (1, "Peak flooding")]
OUTPUT = ROOT / "apps/web/public/demo/scene.json"


def point(lonlat):
    lon, lat = lonlat
    return [(lon - CENTER[0]) * M_PER_DEG_LON, (lat - CENTER[1]) * M_PER_DEG_LAT]


def rounded(coords):
    return [[round(x, 1), round(y, 1)] for x, y in coords]


def clip_parts(coordinates, kind):
    """Clip in local metres. A bent street can enter the same crop more than once."""
    xy = [point(ll) for ll in coordinates]
    xs, ys = zip(*xy)
    if max(xs) < -HALF_WIDTH or min(xs) > HALF_WIDTH or max(ys) < -HALF_HEIGHT or min(ys) > HALF_HEIGHT:
        return []
    geometry = kind(xy)
    if not geometry.is_valid:
        geometry = geometry.buffer(0)
    clipped = geometry.intersection(CLIP)
    parts = getattr(clipped, "geoms", [clipped])
    paths = []
    for part in parts:
        if not isinstance(part, kind) or part.is_empty:
            continue
        part = part.simplify(0.6, preserve_topology=True)
        if kind is Polygon and part.area > 2:
            paths.append(rounded(part.exterior.coords[:-1]))
        elif kind is LineString and part.length > 1:
            paths.append(rounded(part.coords))
    return paths


def export():
    region = REGIONS[REGION_ID]
    if not (region.out_dir / "model/flood_xgb.ubj").exists():
        raise SystemExit("Prepare medical-center-brays with the simulator data pipeline first (see simulator/README.md).")
    engine = RegionEngine(region)
    reviewed = json.loads((ROOT / "simulator/qa/verified-pins.json").read_text())[REGION_ID]
    origin = next(p for p in engine.meta["neighborhoods"] if p["id"] == "greenway")
    track = [[origin["lon"], origin["lat"]], STORM_END]
    request = dict(rain=125, duration=6, surge=0, clog=0.45, vehicle=reviewed["vehicle"],
                   hospital=reviewed["hospitalId"], dest_lonlat=reviewed["lonlat"], overlay=False)
    results = [
        engine.simulate(**request, event=dict(kind="flood", track=track, radius_km=1.2, progress=progress))
        for progress, _ in STAGES
    ]
    closures = [
        np.unpackbits(np.frombuffer(base64.b64decode(result["closed_edges_b64"]), dtype=np.uint8), bitorder="little")
        for result in results
    ]
    static = region.out_dir / "static"
    network = json.loads((static / "roads.json").read_bytes())
    roads, visible_edges = [], []
    for index, line in enumerate(network["paths"]):
        paths = clip_parts(line, LineString)
        if paths:
            visible_edges.append(index)
        for path in paths:
            roads.append(dict(edgeId=index, path=path, width=WIDTH_M[network["cls"][index]],
                              depthCm=[r["edges"][index] for r in results],
                              closed=[bool(c[index]) for c in closures]))

    footprints = json.loads((static / "buildings.json").read_bytes())
    buildings = [dict(ring=ring, height=height)
                 for footprint, height in zip(footprints["polys"], footprints["h"], strict=True)
                 for ring in clip_parts(footprint, Polygon)]
    frames = []
    for (progress, label), result, closed in zip(STAGES, results, closures, strict=True):
        route = result["route"]["current"]
        frames.append(dict(
            progress=progress, label=label, routeStatus=result["route"]["status"],
            route=clip_parts(route["coords"], LineString) if route else [],
            routeDistanceM=route["length_m"] if route else None, routeTimeS=route["time_s"] if route else None,
            closedRoads=int(closed[visible_edges].sum()), maxRoadDepthCm=max(result["edges"][i] for i in visible_edges),
        ))
    first = results[0]["route"]
    hospital = first["hospital"]
    source_record = region.raw_dir / "segment.parquet.state"
    release = json.loads(source_record.read_text())["last_release"] if source_record.is_file() else None
    return dict(
        version=1, regionId=REGION_ID, place="Texas Medical Center", city="Houston, Texas",
        centerLonLat=CENTER, bounds=CLIP.bounds, buildings=buildings, roads=roads,
        hospital=rounded([point([hospital["lon"], hospital["lat"]])])[0], hospitalName=hospital["name"],
        dryRoute=clip_parts(first["dry"]["coords"], LineString), frames=frames,
        scenario=dict(kind="flood", trackLonLat=track, radiusKm=1.2, rainMmHr=request["rain"],
                      durationHours=request["duration"], drainClog=request["clog"], surgeM=request["surge"],
                      vehicle=request["vehicle"], clearanceCm=round(first["clearance_m"] * 100),
                      destinationLonLat=reviewed["lonlat"]),
        provenance=dict(
            mapRelease=release,
            geometry="Overture Maps Foundation. Roads: © OpenStreetMap contributors and TomTom. Buildings: OpenStreetMap, Microsoft ML Buildings and USGS Lidar.",
            geometryLicense="ODbL 1.0 for the adapted geometry database. USGS data are public domain.",
            geometryLicenseUrl="https://opendatacommons.org/licenses/odbl/1-0/",
            osmCreditUrl="https://www.openstreetmap.org/copyright",
            mapCreditUrl="https://docs.overturemaps.org/attribution/",
            facility="Overture Places, Meta and Overture (CDLA-Permissive-2.0).",
            facilityLicenseUrl="https://cdla.dev/permissive-2-0/",
            terrain="Prepared regional elevation grid from the USGS 3DEP elevation service.",
            model=f"AquaGrid {REGION_ID}, {engine.n_trees} trees trained on a process-based ponding model.",
            modelSha256=hashlib.sha256((region.out_dir / "model/flood_xgb.ubj").read_bytes()).hexdigest(),
            validation=f"Mean absolute depth error against the process-model teacher was {engine.metrics['mae_cm']} cm across {engine.metrics['n_val_storms']} held-out simulated storms. Observed-event flood accuracy is unvalidated.",
            scope="Precomputed stages of a hypothetical storm. Track progress is spatial, not elapsed time. Depth is modeled at the lowest point of each road edge. Closures count road edges in view; travel distance and time include the full route.",
            style="Road widths follow the simulator's road classes. Building heights use mapped values, floor counts or the simulator's typical height. All geometry is clipped and simplified."
        )
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=OUTPUT)
    args = parser.parse_args()
    data = export()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_bytes((json.dumps(data, separators=(",", ":"), ensure_ascii=False, allow_nan=False) + "\n").encode("utf-8"))
    print(f"Wrote {args.output}: {len(data['buildings'])} buildings, {len(data['roads'])} road segments, {len(data['frames'])} stages.")
