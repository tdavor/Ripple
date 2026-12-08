"""Bundle the immutable upstream ONNX model and its license notices."""
import hashlib
import pathlib
import shutil
import subprocess
import sys
import tempfile
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[1]
REV = "2b33625727f94d117e9896bec2521d8fa030caa2"
BASE = "https://huggingface.co/OwenElliott/image-safety-classifier-xs/resolve/" + REV + "/"
DIGEST = "8c28c49d9075f3ad15ebdc2961f02d5b3f99be944815b848b49c9f0e6f3fb689"
assets = ROOT / "android/app/src/main/assets"
target = ROOT / "appwrite-backend/model" if "--backend" in sys.argv else assets / "image_safety"

def download(remote, dest):
    if sys.platform == "win32":
        subprocess.run(["curl.exe", "-q", "--fail", "--silent", "--show-error",
                        "--location", "--proto", "=https", "--proto-redir", "=https",
                        "--retry", "2", "--connect-timeout", "20", "--max-time", "180",
                        "--output", str(dest), BASE + remote], check=True)
    else:
        with urllib.request.urlopen(BASE + remote, timeout=60) as response:
            with dest.open("wb") as stream:
                shutil.copyfileobj(response, stream)

with tempfile.TemporaryDirectory() as d:
    stage = pathlib.Path(d)
    model = stage / "image-safety-classifier-xs.onnx"
    download("onnx/image-safety-classifier-xs.onnx", model)
    if hashlib.sha256(model.read_bytes()).hexdigest() != DIGEST:
        sys.exit("Image Safety Classifier SHA-256 mismatch")
    download("LICENSE", stage / "LICENSE-MIT.txt")
    download("LICENSE-APACHE-SwiftFormer", stage / "LICENSE-APACHE-SwiftFormer.txt")
    mit = (stage / "LICENSE-MIT.txt").read_text(encoding="utf-8")
    apache = (stage / "LICENSE-APACHE-SwiftFormer.txt").read_text(encoding="utf-8")
    if "Owen Elliott" not in mit or "Permission is hereby granted" not in mit:
        sys.exit("Invalid upstream MIT notice")
    if "Apache License" not in apache or "Version 2.0" not in apache:
        sys.exit("Invalid upstream Apache notice")
    (stage / "NOTICE.txt").write_text(
        "Image Safety Classifier XS by Owen Elliott (MIT); fine-tuned SwiftFormer XS "
        "base model (Apache-2.0). Original upstream weights, unmodified by Ripple.\n"
        "https://huggingface.co/OwenElliott/image-safety-classifier-xs\n"
        "Revision: " + REV + "\nSHA256: " + DIGEST + "\n", encoding="utf-8")
    # Remove only obsolete generated model assets; no user photos are touched.
    if "--backend" not in sys.argv:
        shutil.rmtree(assets / "nudenet", ignore_errors=True)
    shutil.rmtree(target, ignore_errors=True)
    shutil.copytree(stage, target)
    print("Bundled verified Image Safety Classifier XS:", model.stat().st_size, "bytes")
