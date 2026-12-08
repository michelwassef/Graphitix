#!/usr/bin/env python3
"""Compare every Prism graph in a folder with its Graphitix import."""

import argparse
from datetime import datetime
import os
from pathlib import Path
import shutil
import subprocess


ENGINE = Path("scripts/audit-prism-import-corpus.cjs")


def find_graphitix(explicit):
    if explicit:
        candidates = [Path(explicit)]
    else:
        candidates = [
            *Path(__file__).resolve().parents,
            *Path.cwd().parents,
            Path.cwd(),
            Path.home() / "Graphitix",
        ]
    for root in candidates:
        if (root / ENGINE).is_file():
            return root.resolve()
    raise SystemExit("Graphitix checkout not found. Set GRAPHITIX_ROOT or pass --graphitix.")


def find_prism(explicit):
    if explicit:
        candidate = Path(explicit)
        if candidate.is_file():
            return candidate.resolve()
        raise SystemExit("The configured Prism executable was not found.")
    candidates = set()
    for variable in ("ProgramFiles", "ProgramFiles(x86)"):
        directory = os.environ.get(variable)
        if directory:
            candidates.update((Path(directory) / "GraphPad").glob("*/prism.exe"))
    if len(candidates) != 1:
        raise SystemExit("Set PRISM_EXE or pass --prism to select your local Prism executable.")
    return candidates.pop().resolve()


def main():
    parser = argparse.ArgumentParser(
        description=__doc__,
        epilog="Requires Windows, GraphPad Prism, and a Graphitix checkout with Node dependencies "
               "and Playwright Chromium installed. Close Prism before running.",
    )
    parser.add_argument("folder", nargs="?", type=Path, default=Path.cwd(),
                        help="Folder to scan recursively (default: current folder)")
    parser.add_argument("--graphitix", default=os.environ.get("GRAPHITIX_ROOT"),
                        help="Path to the Graphitix checkout")
    parser.add_argument("--prism", default=os.environ.get("PRISM_EXE"),
                        help="Path to the Prism executable")
    parser.add_argument("--output", type=Path,
                        help="New report directory (default: a dated subfolder of the input folder)")
    args = parser.parse_args()
    folder = args.folder.resolve()
    if not folder.is_dir():
        parser.error("The input folder does not exist.")
    if not any(p.is_file() and p.suffix.lower() in {".prism", ".pzfx"} for p in folder.rglob("*")):
        parser.error("No .prism or .pzfx files found.")
    root = find_graphitix(args.graphitix)
    node = shutil.which("node")
    if not node or not (root / "node_modules" / "@playwright" / "test").is_dir():
        raise SystemExit("Install Node.js and run npm install in the Graphitix checkout.")
    prism = find_prism(args.prism)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    output = (args.output or folder / f"prism-previews-{stamp}").resolve()
    output.mkdir(parents=True, exist_ok=False)
    print(f"Reports and previews: {output}", flush=True)
    env = {**os.environ, "PRISM_EXE": str(prism)}
    completed = subprocess.run(
        [node, str(root / ENGINE), "--input", str(folder), "--output", str(output)],
        cwd=root, env=env, check=False,
    )
    if completed.returncode:
        print(f"Audit stopped. Any partial results are in {output}", flush=True)
        return completed.returncode
    print(f"Open {output / 'review.html'}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
