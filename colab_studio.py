"""Runs Focus Studio inside a Google Colab notebook; colab.ipynb calls run().

The studio is shown in the notebook itself, through Colab's own way for that. It opens only for the person whose
notebook it is and only while the notebook is open, so it needs no access key of its own: see OPEN_DOOR in server.py.
"""

import http.client
import json
import os
import subprocess
import sys
import time
from pathlib import Path

import github

HERE = Path(__file__).resolve().parent
SECRET = "GITHUB_KEY"  # the name in Colab's list of secrets
PORT = 8765


def lent_key(userdata) -> str:
    """The GitHub key from Colab's secrets, if the person put one there and lets this notebook read it."""
    try:
        return github.clean_key(userdata.get(SECRET))
    except userdata.SecretNotFoundError:
        return ""
    except userdata.NotebookAccessError:
        print(f"{SECRET}: soldaki anahtar simgesinden bu deftere izin ver. / Allow this notebook to read it, under the key icon on the left.")
    except github.Trouble:
        print(f"{SECRET}: bu bir GitHub anahtarı değil. / This is not a GitHub key.")
    return ""


def command(mod: str, branch: str, home: Path, cache: Path) -> list[str]:
    config = home / "config.json"
    try:
        known = bool(json.loads(config.read_text(encoding="utf-8")).get("modRepo"))
    except (OSError, ValueError, AttributeError):
        known = False
    which = ["--mod-repo", mod] if mod else [] if known else ["--no-mod"]
    return [sys.executable, str(HERE / "launch.py"), "--no-key", "--port", str(PORT), "--config", str(config), "--data", str(home / "drafts"),
            "--cache", str(cache), *which, *(["--mod-branch", branch] if mod and branch else [])]


def answers(port: int) -> bool:
    try:
        con = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
        con.request("GET", "/")
        ok = con.getresponse().status == 200
        con.close()
        return ok
    except OSError:
        return False


def run(mod: str = "", branch: str = "", keep_on_drive: bool = True, height: int = 900) -> None:
    """Starts the studio, shows it below the cell and stays until the cell is stopped."""
    from google.colab import drive, output, userdata

    home = Path("/content/focus-studio-data")
    if keep_on_drive:
        drive.mount("/content/drive")
        home = Path("/content/drive/MyDrive/Focus Studio")
    home.mkdir(parents=True, exist_ok=True)
    key = lent_key(userdata)
    env = {**os.environ, **({github.KEY_VARIABLE: key} if key else {})}
    studio = subprocess.Popen(command(mod.strip(), branch.strip(), home, Path("/content/focus-studio-cache")), env=env, stdout=subprocess.DEVNULL)
    try:
        until = time.monotonic() + 120
        while not answers(PORT):
            if studio.poll() is not None or time.monotonic() > until:
                raise RuntimeError("Stüdyo açılmadı, nedeni yukarıda. / The studio did not start, the reason is above.")
            time.sleep(0.5)
        print(f"Taslakların burada / Your drafts are here: {home}")
        print("Bu hücre çalıştığı sürece stüdyo açık kalır. / The studio stays open as long as this cell runs.")
        output.serve_kernel_port_as_iframe(PORT, height=str(height))
        studio.wait()
    except KeyboardInterrupt:
        print("Stüdyo kapandı. / The studio is closed.")
    finally:
        studio.terminate()
        studio.wait(15)
