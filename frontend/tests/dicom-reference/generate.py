#!/usr/bin/env python3
"""Generates the DICOM reference set of TASK-246 (TS-020 TC-020.11) and the series it needs.

Synthetic phantoms only: no patient data, nothing downloaded. Every object is 128 x 128, one frame, with a
patch of constant stored value at each marked point, an "L" in the top-left corner (a flip or a rotation shows),
and a ramp strip. `cases.json` lists, per case, the expected stored values, the expected modality-LUT values
and the expected grey level under the object's declared window (DICOM PS3.3 C.11.2.1.2), the expected
outcome (`rendered` or `refused`) and whether the grey levels are compared.

Usage (from the repository root, Node 24 and the backend virtual environment):

    backend/.venv/bin/python frontend/tests/dicom-reference/generate.py reference
    backend/.venv/bin/python frontend/tests/dicom-reference/generate.py series <out-dir> <count> <size>

Encoders: `cjpeg -lossless` (libjpeg-turbo 3.2) for JPEG Lossless Process 14 and SV1, `opj_compress` (OpenJPEG)
for JPEG 2000 Lossless, and `charls-encode.cjs` (the viewer's own `@cornerstonejs/codec-charls`) for JPEG-LS
Lossless. The generated `fixtures/` are committed so the run does not need the encoders. The JSON files are written as
`json.dumps` does; run `npx prettier --write tests/dicom-reference` (from `frontend/`) after generating so they stay Prettier-clean.
"""

import json
import random
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
import pydicom
from pydicom.dataset import Dataset, FileMetaDataset
from pydicom.encaps import encapsulate
from pydicom.uid import ExplicitVRLittleEndian, generate_uid

HERE = Path(__file__).resolve().parent
SIZE = 128
EVLE = "1.2.840.10008.1.2.1"
SYNTAX = {
    "evle": EVLE,
    "p14": "1.2.840.10008.1.2.4.57",
    "sv1": "1.2.840.10008.1.2.4.70",
    "jls": "1.2.840.10008.1.2.4.80",
    "j2k": "1.2.840.10008.1.2.4.90",
    "baseline": "1.2.840.10008.1.2.4.50",
}
SOP_CLASS = {"CT": "1.2.840.10008.5.1.4.1.1.2", "MR": "1.2.840.10008.5.1.4.1.1.4", "DX": "1.2.840.10008.5.1.4.1.1.1.1", "CR": "1.2.840.10008.5.1.4.1.1.1"}

# Patch centres: two rows of six 12 x 12 patches.
POINTS = [(14 + 20 * i, 46) for i in range(6)] + [(14 + 20 * i, 70) for i in range(6)]


def windowed(value: float, centre: float, width: float) -> float:
    """Grey level 0..255 of the linear window of PS3.3 C.11.2.1.2 (no rounding)."""
    low, high = centre - 0.5 - (width - 1) / 2, centre - 0.5 + (width - 1) / 2
    if value <= low:
        return 0.0
    if value > high:
        return 255.0
    return ((value - (centre - 0.5)) / (width - 1) + 0.5) * 255


def phantom(stored: list[int], bg: int, hi: int, lo: int) -> np.ndarray:
    """Stored values (int32): background, the corner "L", the ramp strip and the twelve patches."""
    img = np.full((SIZE, SIZE), bg, dtype=np.int32)
    img[2:8, 2:26] = hi
    img[2:26, 2:8] = hi
    img[100:116, 8:120] = np.linspace(lo, hi, 112).astype(np.int32)[None, :]
    for value, (x, y) in zip(stored, POINTS):
        img[y - 6 : y + 6, x - 6 : x + 6] = value
    return img


def pack(img: np.ndarray, signed: bool) -> bytes:
    return img.astype("<i2" if signed else "<u2").tobytes()


def run(*args: str) -> None:
    subprocess.run([str(a) for a in args], check=True, capture_output=True)


def compress(kind: str, raw: bytes, signed: bool, bits: int) -> bytes:
    """One compressed frame of the 16-bit samples `raw`, in the codestream of `kind`."""
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        (tmp / "in.raw").write_bytes(raw)
        if kind in ("sv1", "p14"):
            # cjpeg reads a 16-bit PGM (big-endian samples); psv 1 is SV1 (.4.70), another predictor is Process 14.
            pgm = b"P5\n%d %d\n65535\n" % (SIZE, SIZE) + np.frombuffer(raw, "<u2").astype(">u2").tobytes()
            (tmp / "in.pgm").write_bytes(pgm)
            run("cjpeg", "-lossless", "1" if kind == "sv1" else "4", "-precision", "16", "-outfile", tmp / "out.jpg", tmp / "in.pgm")
            return (tmp / "out.jpg").read_bytes()
        if kind == "jls":
            run("node", HERE / "charls-encode.cjs", tmp / "in.raw", SIZE, SIZE, 16, tmp / "out.jls")
            return (tmp / "out.jls").read_bytes()
        if kind == "j2k":
            fmt = f"{SIZE},{SIZE},1,16,{'s' if signed else 'u'}"
            # OpenJPEG reads 16-bit `.raw` samples big-endian (`.rawl` is little-endian)
            (tmp / "in.raw").write_bytes(np.frombuffer(raw, "<u2").astype(">u2").tobytes())
            run("opj_compress", "-i", tmp / "in.raw", "-F", fmt, "-o", tmp / "out.j2k")
            return (tmp / "out.j2k").read_bytes()
        if kind == "baseline":
            pgm = b"P5\n%d %d\n255\n" % (SIZE, SIZE) + (np.frombuffer(raw, "<u2") >> 4).astype("u1").tobytes()
            (tmp / "in.pgm").write_bytes(pgm)
            run("cjpeg", "-baseline", "-outfile", tmp / "out.jpg", tmp / "in.pgm")
            return (tmp / "out.jpg").read_bytes()
    raise ValueError(kind)


def damage(stream: bytes) -> bytes:
    """Alters the middle of a codestream and leaves its start and its end-of-image marker as they were.

    No 0xFF is written or overwritten, so the alteration cannot form a marker and the stream stays complete."""
    data = bytearray(stream)
    middle = len(data) // 2
    n = 0
    for index in range(middle, len(data) - 8):
        if data[index] not in (0xFF, 0x00) and data[index - 1] != 0xFF and data[index + 1] != 0xFF:
            data[index] = (data[index] ^ 0x5A) or 0x01
            if data[index] == 0xFF:
                data[index] = 0x7F
            n += 1
        if n == 24:
            break
    return bytes(data)


def dataset(case: dict, frames: bytes | list[bytes], syntax: str, uids: tuple[str, str, str]) -> Dataset:
    meta = FileMetaDataset()
    meta.MediaStorageSOPClassUID = SOP_CLASS[case["modality"]]
    meta.MediaStorageSOPInstanceUID = uids[2]
    meta.TransferSyntaxUID = syntax
    meta.ImplementationClassUID = "1.2.826.0.1.3680043.8.498.246"  # fixed: the files are the same on every run
    ds = Dataset()
    ds.file_meta = meta
    ds.SOPClassUID = meta.MediaStorageSOPClassUID
    ds.SOPInstanceUID = uids[2]
    ds.StudyInstanceUID, ds.SeriesInstanceUID = uids[0], uids[1]
    ds.PatientName = f"Reference^{case['id']}"
    ds.PatientID = f"REF-{case['id']}"
    ds.PatientBirthDate = "19700101"
    ds.StudyDate = "20260101"
    ds.StudyDescription = "TASK-246 reference image"
    ds.SeriesDescription = case["id"]
    ds.SeriesNumber = 1
    ds.InstanceNumber = 1
    ds.Modality = case["modality"]
    ds.SamplesPerPixel = 1
    ds.PhotometricInterpretation = case["photometric"]
    ds.Rows, ds.Columns = SIZE, SIZE
    ds.BitsAllocated, ds.BitsStored, ds.HighBit = 16, case["bitsStored"], case["bitsStored"] - 1
    ds.PixelRepresentation = 1 if case["signed"] else 0
    if case.get("rescale"):
        ds.RescaleIntercept, ds.RescaleSlope = str(case["rescale"][1]), str(case["rescale"][0])
    if case.get("window"):
        ds.WindowCenter, ds.WindowWidth = str(case["window"][0]), str(case["window"][1])
    if syntax == EVLE:
        ds.PixelData = frames
    else:
        ds.PixelData = encapsulate([frames])
        ds["PixelData"].VR = "OB"
        ds["PixelData"].is_undefined_length = True
    return ds


# stored values of the twelve patches, per kind of object
CT_MODALITY = [-1124, -500, -150, -60, 0, 40, 100, 200, 235, 300, 800, 1000]  # signed 16 bit, intercept -1024
CT_STORED = [m + 1024 for m in CT_MODALITY]
SPREAD = lambda top: [round(top * f) for f in (0, .02, .08, .15, .25, .35, .45, .55, .7, .85, .95, 1)]  # noqa: E731

BASES = {
    "ct": dict(modality="CT", photometric="MONOCHROME2", signed=True, bitsStored=16, rescale=(1, -1024), window=(40, 400), stored=CT_STORED, bg=1064, hi=1264, lo=864),
    "mr": dict(modality="MR", photometric="MONOCHROME2", signed=False, bitsStored=12, window=(600, 1200), stored=[0, 100, 300, 600, 1000, 1200, 2000, 2500, 3000, 3500, 4000, 4095], bg=1500, hi=3000, lo=0),
    "dx": dict(modality="DX", photometric="MONOCHROME1", signed=False, bitsStored=12, window=(2048, 3000), stored=SPREAD(4095), bg=2000, hi=3500, lo=0),
    "cr": dict(modality="CR", photometric="MONOCHROME2", signed=False, bitsStored=10, window=(512, 800), stored=SPREAD(1023), bg=500, hi=900, lo=0),
}


def expected(case: dict, image: np.ndarray) -> list[dict]:
    """The expected stored, modality-LUT and grey values at each patch. With no declared window the expectation is
    the whole range of the image (its minimum to black, its maximum to white, the ramp included), as Cornerstone does."""
    slope, intercept = case.get("rescale", (1, 0))
    out = []
    for stored, (x, y) in zip(case["stored"], POINTS):
        modality = stored * slope + intercept
        if case.get("window"):
            grey = windowed(modality, *case["window"])
        else:
            lo, hi = int(image.min()) * slope + intercept, int(image.max()) * slope + intercept
            grey = 255 * min(max((modality - lo) / (hi - lo), 0), 1)  # the whole range, minimum to maximum, black to white
        if case["photometric"] == "MONOCHROME1":
            grey = 255 - grey
        out.append({"x": x, "y": y, "stored": stored, "modality": modality, "grey": round(grey, 2)})
    return out


def cases() -> list[dict]:
    items = []
    for base, kinds in (("ct", ("evle", "sv1", "jls", "j2k", "p14")), ("mr", ("evle", "sv1", "jls", "j2k")), ("dx", ("evle", "sv1", "jls", "j2k")), ("cr", ("evle", "sv1", "jls", "j2k"))):
        for kind in kinds:
            items.append({**BASES[base], "id": f"{base}-{kind}", "kind": kind, "outcome": "rendered", "compare": True})
    items.append({**BASES["mr"], "id": "baseline-refusal", "kind": "baseline", "outcome": "refused", "compare": False,
                  "note": "JPEG Baseline: lossy, not on the allow-list; refused before decode"})
    # cornerstone3D #757: JPEG Lossless SV1 whose values span the full stored range, and a narrow range, with and without a declared window.
    full = [0, 1000, 5000, 10000, 15000, 20000, 25000, 30000, 40000, 50000, 60000, 65535]
    narrow = [2000 + 9 * i for i in range(12)]
    s757 = dict(modality="MR", photometric="MONOCHROME2", signed=False, bitsStored=16, bg=30000, hi=65000, lo=0)
    items += [
        {**s757, "id": "s757-full-declared-sv1", "kind": "sv1", "stored": full, "window": (32768, 65535), "outcome": "rendered", "compare": True, "issue": "757"},
        {**s757, "id": "s757-full-nowindow-sv1", "kind": "sv1", "stored": full, "outcome": "rendered", "compare": True, "issue": "757"},
        {**s757, "id": "s757-full-nowindow-evle", "kind": "evle", "stored": full, "outcome": "rendered", "compare": True, "issue": "757", "note": "control: same image, uncompressed"},
        {**s757, "id": "s757-narrow-declared-sv1", "kind": "sv1", "stored": narrow, "window": (2050, 120), "bg": 2050, "hi": 2100, "lo": 2000, "outcome": "rendered", "compare": True, "issue": "757"},
        {**s757, "id": "s757-narrow-nowindow-sv1", "kind": "sv1", "stored": narrow, "bg": 2050, "hi": 2100, "lo": 2000, "outcome": "rendered", "compare": True, "issue": "757"},
    ]
    # cornerstone3D #1925: a fractional Rescale Slope with a non-zero intercept.
    for slope, intercept, window in ((0.5, -100, (900, 1800)), (0.25, 50, (500, 1000))):
        for kind in ("evle", "sv1"):
            items.append({
                "id": f"s1925-slope{str(slope).replace('.', 'p')}-{kind}", "kind": kind, "modality": "CT", "photometric": "MONOCHROME2", "signed": False,
                "bitsStored": 12, "rescale": (slope, intercept), "window": window, "stored": SPREAD(4095), "bg": 2000, "hi": 3500, "lo": 0,
                "outcome": "rendered", "compare": True, "issue": "1925"})
    # Damaged but complete: the middle of the codestream altered, the end-of-image marker intact.
    for kind in ("sv1", "jls", "j2k"):
        # SV1 and JPEG 2000 carry no integrity check: displayed with local errors, no message (RISK-003 stated residual).
        # The JPEG-LS decoder detects this alteration and the viewer refuses the object (observed in three engines, TASK-246).
        refused = kind == "jls"
        items.append({**BASES["mr"], "id": f"damaged-{kind}", "kind": kind, "damaged": True, "outcome": "refused" if refused else "rendered", "compare": False,
                      "note": "the decoder reports a structural error: refused, the safe outcome" if refused else "RISK-003 stated residual: displayed with local errors, no message"})
    return items


def reference() -> None:
    out = HERE / "fixtures"
    out.mkdir(exist_ok=True)
    listing = []
    for number, case in enumerate(cases()):
        img = phantom(case["stored"], case["bg"], case["hi"], case["lo"])
        raw = pack(img, case["signed"])
        syntax = SYNTAX[case["kind"]]
        frames = raw if case["kind"] == "evle" else compress(case["kind"], raw, case["signed"], case["bitsStored"])
        if case.get("damaged"):
            frames = damage(frames)
        random.seed(number)  # fixed UIDs per case, so the committed files do not change between runs
        uids = tuple(f"1.2.826.0.1.3680043.8.498.246.{number}.{n}" for n in (1, 2, 3))
        ds = dataset(case, frames, syntax, uids)
        file = f"{case['id']}.dcm"
        ds.save_as(out / file, enforce_file_format=True)
        listing.append({
            "id": case["id"], "file": file, "modality": case["modality"], "transferSyntax": syntax, "photometric": case["photometric"],
            "signed": case["signed"], "bitsStored": case["bitsStored"], "rescale": case.get("rescale"), "window": case.get("window"),
            "expectedOutcome": case["outcome"], "compare": case["compare"], "issue": case.get("issue"), "note": case.get("note"),
            "points": expected(case, img) if case["compare"] else [],
        })
    (HERE / "cases.json").write_text(json.dumps({"size": SIZE, "tolerance": 1, "cases": listing}, indent=1) + "\n")
    print(f"{len(listing)} cases")


def series(out: Path, count: int, size: int) -> None:
    """`count` CT slices of `size` x `size`, one object each, bits of the slice number in a row of cells, shuffled
    Instance Numbers; also the one-object, `count`-frame version. Writes `series.json` beside them."""
    out.mkdir(parents=True, exist_ok=True)
    rng = random.Random(246)
    study, series_uid = "1.2.826.0.1.3680043.8.498.246.7.1", "1.2.826.0.1.3680043.8.498.246.7.2"
    numbers = list(range(1, count + 1))
    rng.shuffle(numbers)  # Instance Numbers not in position order
    order = list(range(count))
    rng.shuffle(order)  # the upload order
    cell = size // 16
    bits = 8

    def slice_image(i: int) -> np.ndarray:
        img = np.full((size, size), 1064, dtype=np.int32)
        for b in range(bits):
            on = (i >> (bits - 1 - b)) & 1
            x0 = size // 8 + b * (size - 2 * (size // 8)) // bits
            img[cell // 2 : cell // 2 + cell, x0 : x0 + cell] = 1264 if on else 864
        img[size - size // 4 :, 2 : 2 + cell] = 1264  # an "L" at the bottom left
        img[size - cell - 2 : size - 2, 2 : size // 4] = 1264
        return img

    def points() -> list[tuple[int, int]]:
        return [(size // 8 + b * (size - 2 * (size // 8)) // bits + cell // 2, cell // 2 + cell // 2) for b in range(bits)]

    case = {"id": "series", "modality": "CT", "photometric": "MONOCHROME2", "signed": True, "bitsStored": 16, "rescale": (1, -1024), "window": (40, 400)}
    global SIZE
    SIZE = size
    files = []
    for index in range(count):
        i = index + 1
        ds = dataset({**case, "id": f"series-{i}"}, pack(slice_image(i), True), EVLE, (study, series_uid, f"1.2.826.0.1.3680043.8.498.246.9.{i}"))
        ds.InstanceNumber = numbers[index]
        ds.ImagePositionPatient = [0, 0, 5 * (i - 1)]
        ds.ImageOrientationPatient = [1, 0, 0, 0, 1, 0]
        ds.SliceThickness, ds.PixelSpacing = "5", ["0.5", "0.5"]
        ds.Laterality = "L" if i % 2 else "R"  # the identity panel shows it, so it must follow the slice drawn
        ds.PatientName, ds.PatientID = "Reference^series", "REF-series"
        file = f"slice-{i:03d}.dcm"
        ds.save_as(out / file, enforce_file_format=True)
        files.append(file)
    pts = points()
    marker = [{"x": x, "y": y} for x, y in pts]
    json_out = {"count": count, "size": size, "bits": bits, "points": marker, "uploadOrder": [files[k] for k in order],
                "instanceNumbers": {files[k]: numbers[k] for k in range(count)}}
    if "--multiframe" in sys.argv:
        frames = b"".join(pack(slice_image(i), True) for i in range(1, count + 1))
        ds = dataset({**case, "id": "multiframe"}, frames, EVLE, (study, "1.2.826.0.1.3680043.8.498.246.7.3", "1.2.826.0.1.3680043.8.498.246.8.1"))
        ds.NumberOfFrames = count
        ds.PatientName, ds.PatientID = "Reference^multiframe", "REF-multiframe"
        ds.save_as(out / "multiframe.dcm", enforce_file_format=True)
        json_out["multiframe"] = "multiframe.dcm"
    (out / "series.json").write_text(json.dumps(json_out, indent=1) + "\n")
    print(f"{count} slices of {size}, upload order shuffled")


if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else "reference"
    if mode == "reference":
        reference()
    else:
        series(Path(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4]))
