"""Fetch only the pinned NudeNet wheel; never install/execute its code."""
import hashlib, pathlib, subprocess, sys, tempfile, zipfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
DIGEST = "5937dbd84e5d8e5de038f08ffea5a1bb50a08475776bf2b4795914ce0eaf0331"
target = ROOT / "android/app/src/main/assets/nudenet"
target.mkdir(parents=True, exist_ok=True)
with tempfile.TemporaryDirectory() as d:
    subprocess.run([sys.executable, "-m", "pip", "--isolated", "download",
                    "--index-url", "https://pypi.org/simple", "--no-deps",
                    "--only-binary=:all:", "--dest", d, "nudenet==3.4.2"], check=True)
    wheels = list(pathlib.Path(d).glob("*.whl"))
    if len(wheels) != 1:
        sys.exit("Unexpected NudeNet wheel count")
    if hashlib.sha256(wheels[0].read_bytes()).hexdigest() != DIGEST:
        sys.exit("NudeNet wheel checksum mismatch")
    with zipfile.ZipFile(wheels[0]) as z:
        model = z.read("nudenet/320n.onnx")
        if not 8_000_000 < len(model) < 20_000_000:
            sys.exit("Unexpected model size")
        (target / "320n.onnx").write_bytes(model)
        for i, name in enumerate(n for n in z.namelist()
                                  if "license" in n.lower() and not n.endswith("/")):
            (target / ("LICENSE-wheel-" + str(i) + ".txt")).write_bytes(z.read(name))
    print("Bundled verified NudeNet 320n:", len(model), "bytes")

(target / 'LICENSE-upstream.txt').write_bytes((ROOT / 'android_native/NUDENET-UPSTREAM-LICENSE.txt').read_bytes())
