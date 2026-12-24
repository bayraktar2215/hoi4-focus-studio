"""Every text of the page and the server must have a translation in each lang/*.json file."""
import json
import re
import sys
import tempfile
import unittest
from html.parser import HTMLParser
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import server  # noqa: E402


def js_string(raw: str) -> str:
    return re.sub(r"\\(.)", lambda m: {"n": "\n", "t": "\t"}.get(m[1], m[1]), raw)


class Markup(HTMLParser):
    def __init__(self):
        super().__init__()
        self.texts = []

    def handle_starttag(self, tag, attrs):
        self.texts += [v for k, v in attrs if k in ("title", "placeholder", "aria-label") and v]

    def handle_data(self, data):
        self.texts.append(data)


SCRIPTS = ("sim.js", "film.js")  # what else has texts of the page


def page_texts() -> set[str]:
    page = (ROOT / "app.html").read_text(encoding="utf-8")
    start = page.index("<script>", page.index("<body"))
    markup = Markup()
    markup.feed(page[page.index("<body"):start])
    texts = {" ".join(t.split()) for t in markup.texts if re.search(r"[^\W\d_]", t)}
    code = page[start:] + "".join((ROOT / name).read_text(encoding="utf-8") for name in SCRIPTS)
    return texts | {js_string(m) for m in re.findall(r"(?<![\w$])T\('((?:[^'\\]|\\.)*)'", code)}


def server_texts() -> set[str]:
    code = "\n".join((ROOT / name).read_text(encoding="utf-8") for name in ("server.py", "github.py"))
    texts = set(re.findall(r"\{\{(.+?)\}\}", server.LOGIN_HTML))
    texts |= {label.split(":")[0] for label in re.findall(r'highlights\.append\(f"([^{"]+): ?\{?', code)}
    for call in re.findall(r'(?:self\.fail\(\d+, |(?<!def )\bsay\(|(?<!class )\bTrouble\()((?:\s*"(?:[^"\\]|\\.)*")+)', code):
        texts.add("".join(js_string(part) for part in re.findall(r'"((?:[^"\\]|\\.)*)"', call)))
    texts.add(re.search(r'save_snapshot\(backup_as, cur_obj, "([^"]+)"', code)[1])
    return texts


def slots(text: str) -> set[str]:
    return set(re.findall(r"\{(\d+)", text))


class LanguageTest(unittest.TestCase):
    def test_every_text_is_translated(self):
        needed = page_texts() | server_texts()
        self.assertGreater(len(needed), 400)
        for path in (ROOT / "lang").glob("*.json"):
            texts = json.loads(path.read_text(encoding="utf-8"))
            self.assertEqual(sorted(needed - texts.keys()), [], f"missing in {path.name}")
            self.assertEqual(sorted(texts.keys() - needed), [], f"no longer used in {path.name}")
            for key, value in texts.items():
                self.assertEqual(slots(key), slots(value), key)

    def test_no_turkish_text_bypasses_the_translation(self):
        page = (ROOT / "app.html").read_text(encoding="utf-8")
        page = page[page.index("<script>", page.index("<body")):] + "".join((ROOT / name).read_text(encoding="utf-8") for name in SCRIPTS)
        code = re.sub(r"(?<![\w$])T\('(?:[^'\\]|\\.)*'", "T(", page)
        code = re.sub(r"(?m)//.*$", "", code).replace("/ı/g", "")
        self.assertEqual([ln.strip() for ln in code.splitlines() if re.search("[çğışöüÇĞİŞÖÜ]", ln)], [])

    def test_language_choice(self):
        self.assertEqual(server.pick_language("", None, "de-DE,tr;q=0.8,en;q=0.5"), "tr")
        self.assertEqual(server.pick_language("en", "tr"), "en")
        self.assertEqual(server.pick_language("auto", "de"), "en")
        self.assertIn('lang="en"', server.login_page("en").decode())
        self.assertIn("Sign In", server.login_page("en").decode())
        self.assertIn("Giriş Yap", server.login_page("tr").decode())
        self.assertEqual(server.tr("en", "Desteklenmeyen biçim: {0}", ".{0}"), "Unsupported format: .{0}")


class FindModsTest(unittest.TestCase):
    def test_mods_are_listed_and_chosen(self):
        with tempfile.TemporaryDirectory() as tmp:
            user, elsewhere = Path(tmp) / "Hearts of Iron IV", Path(tmp) / "elsewhere"
            for folder in (user / "mod" / "mine" / "common", user / "mod" / "loose" / "common", elsewhere):
                folder.mkdir(parents=True)
            (user / "mod" / "mine.mod").write_text('name="My Mod"\npath="mod/mine"\n', encoding="utf-8-sig")
            (user / "mod" / "ugc_1.mod").write_text(f'name="Other"\npath="{elsewhere.as_posix()}"\n', encoding="utf-8")
            (user / "mod" / "gone.mod").write_text('name="Gone"\npath="mod/gone"\n', encoding="utf-8")
            with mock.patch.object(server, "hoi4_user_folders", return_value=[user]):
                self.assertEqual([name for name, _ in server.find_mods()], ["My Mod", "Other", "loose"])
                with mock.patch("builtins.input", side_effect=["9", "2"]), mock.patch("builtins.print"):
                    self.assertEqual(server.ask_for_mod(), elsewhere.resolve())
                with mock.patch("builtins.input", side_effect=EOFError), mock.patch("builtins.print"):
                    self.assertIsNone(server.ask_for_mod())


if __name__ == "__main__":
    unittest.main()
