"""Prepare the pinned Meilin recording sources for case-insensitive filesystems."""

import argparse
import json
from pathlib import Path, PurePosixPath
import re
from shutil import copyfileobj
import tarfile
from tempfile import TemporaryDirectory
from urllib.request import urlopen


COMMIT = "da9ad536c81c30c77ab037298fe138a0f9e9e8a7"
URL = f"https://codeload.github.com/kilfucjp/meilin-voicebank/tar.gz/{COMMIT}"
ROOT = Path(__file__).resolve().parents[1] / "site"
VAULT = ROOT / "apps/web/assets/meilin/full"
NOTICES = {
    "wav/AUTHORS": "AUTHORS.txt",
    "wav/COPYING": "COPYING.txt",
    "oto_ini/AUTHORS": "OTO-AUTHORS.txt",
    "oto_ini/COPYING": "OTO-COPYING.txt",
    "RecordingDetails.txt": "RecordingDetails.txt",
}


def prepare(archive_path):
    if (VAULT / "files.json").exists():
        print(f"Full Meilin voicebank is already prepared at {VAULT}")
        return

    with TemporaryDirectory(prefix="meilin-bank-", dir=VAULT.parent) as work:
        staging = Path(work) / "full"
        (staging / "wav").mkdir(parents=True)
        if archive_path is None:
            archive_path = Path(work) / "voicebank.tar.gz"
            with urlopen(URL, timeout=120) as response, archive_path.open("wb") as archive:
                copyfileobj(response, archive)

        files = []
        with tarfile.open(archive_path, "r|gz") as archive:
            for member in archive:
                parts = PurePosixPath(member.name).parts
                if not parts or parts[0] != f"meilin-voicebank-{COMMIT}":
                    raise ValueError(f"Unexpected source archive root: {member.name}")
                if not member.isfile():
                    continue
                relative = "/".join(parts[1:])
                if re.fullmatch(r"wav/[a-zA-Z0-9._-]+\.wav", relative):
                    wav = parts[-1]
                    target = staging / "wav" / (wav.encode("ascii").hex() + ".wav")
                    files.append(wav)
                elif relative == "oto_ini/oto.ini":
                    target = staging / "oto.ini"
                elif relative in NOTICES:
                    target = staging / NOTICES[relative]
                else:
                    continue
                with archive.extractfile(member) as source, target.open("xb") as output:
                    if relative.endswith(".wav"):
                        header = source.read(12)
                        if header[:4] != b"RIFF" or header[8:12] != b"WAVE":
                            raise ValueError(f"Invalid WAV container: {relative}")
                        output.write(header)
                    copyfileobj(source, output)

        expected = ["oto.ini", *NOTICES.values()]
        if len(files) != 2839 or not all((staging / name).is_file() for name in expected):
            raise ValueError("Incomplete upstream voicebank. Expected 2,839 WAV files, the index and notices.")
        (staging / "files.json").write_text(json.dumps(sorted(files), indent=2) + "\n", encoding="utf-8")
        staging.rename(VAULT)
        print(f"Prepared {len(files)} Meilin WAV files and the full oto.ini at {VAULT}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path, nargs="?", help="Use an already downloaded pinned source archive.")
    prepare(parser.parse_args().archive)
