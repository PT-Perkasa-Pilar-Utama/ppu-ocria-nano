# Compares an unpatched run (verify-unpatched.rs) with the parse goldens: the markdown, each
# page's text and every field of the serialized pages that the unpatched build writes. The
# patched build also writes the internal fields that are `#[serde(skip)]` upstream; those have
# no counterpart here, so the comparison is "everything the plain run has is in the golden".
# Usage: python -I verify-unpatched.py <plain_dir> <golden_parse_dir>   (golden *.parse.json.gz or *.parse.json)
import gzip
import json
import pathlib
import sys


def read_golden(directory: pathlib.Path, name: str) -> dict:
    gz = directory / f"{name}.parse.json.gz"
    if gz.exists():
        return json.loads(gzip.open(gz).read())
    return json.loads((directory / f"{name}.parse.json").read_text())


def contains(plain, golden) -> bool:
    if isinstance(plain, dict):
        return isinstance(golden, dict) and all(k in golden and contains(v, golden[k]) for k, v in plain.items())
    if isinstance(plain, list):
        return isinstance(golden, list) and len(plain) == len(golden) and all(map(contains, plain, golden))
    return plain == golden


plain_dir, golden_dir = map(pathlib.Path, sys.argv[1:3])
bad = 0
for plain in sorted(plain_dir.glob("*.plain.json")):
    name = plain.name.removesuffix(".plain.json")
    want = read_golden(golden_dir, name)
    got = json.loads(plain.read_text())
    same_text = got["text"] == want["text"]
    same_pages = contains(got["pages"], want["pages"])
    print(f"{name:14} markdown {'same' if same_text else 'DIFFERENT'}, pages {'same' if same_pages else 'DIFFERENT'}")
    bad += not (same_text and same_pages)
sys.exit(1 if bad else 0)
