"""Ensure the replacement model and both notices are packaged in every APK."""
import hashlib
import sys
import zipfile

with zipfile.ZipFile(sys.argv[1]) as apk:
    prefix = "assets/image_safety/"
    expected = ["image-safety-classifier-xs.onnx", "LICENSE-MIT.txt",
                "LICENSE-APACHE-SwiftFormer.txt", "NOTICE.txt"]
    for name in expected:
        assert prefix + name in apk.namelist(), "Missing safety asset: " + name
    assert not any(n.startswith("assets/nudenet/") for n in apk.namelist()), "Obsolete NudeNet asset"
    assert hashlib.sha256(apk.read(prefix + expected[0])).hexdigest() == "8c28c49d9075f3ad15ebdc2961f02d5b3f99be944815b848b49c9f0e6f3fb689"
    print("Verified replacement model and notices:", sys.argv[1])
