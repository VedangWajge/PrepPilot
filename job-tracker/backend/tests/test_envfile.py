import shutil
import subprocess
from pathlib import Path

import pytest

from app.envfile import ENV_FILE, load_env_file, parse


def test_parse_reads_plain_quoted_and_exported_lines_and_skips_the_rest():
    text = '# comment\n\nDATABASE_URL="postgresql://u:p@h/db?sslmode=require"\n' \
           "export PREPPILOT_X='one two'\nnot a setting\nPREPPILOT_Y = plain \n"
    assert parse(text) == {"DATABASE_URL": "postgresql://u:p@h/db?sslmode=require",
                           "PREPPILOT_X": "one two", "PREPPILOT_Y": "plain"}


def test_only_preppilot_settings_load_and_real_variables_win(tmp_path):
    file = tmp_path / ".env"
    file.write_text("DATABASE_URL=from-file\nPREPPILOT_A=a\nPREPPILOT_B=from-file\nPATH=/evil\n"
                    "PREPPILOT_EMPTY=\n", encoding="utf-8")
    env = {"PREPPILOT_B": "real", "PATH": "/usr/bin"}
    assert sorted(load_env_file(file, env)) == ["DATABASE_URL", "PREPPILOT_A"]
    assert env == {"DATABASE_URL": "from-file", "PREPPILOT_A": "a", "PREPPILOT_B": "real",
                   "PATH": "/usr/bin"}


def test_a_missing_file_is_fine(tmp_path):
    assert load_env_file(tmp_path / "nope", {}) == []


@pytest.mark.skipif(shutil.which("git") is None, reason="git is not installed")
def test_git_ignores_the_env_file_but_not_the_example():
    repo = Path(__file__).resolve().parents[3]
    if not (repo / ".git").exists():
        pytest.skip("not a git checkout")

    def ignored(path: Path) -> bool:
        return subprocess.run(["git", "check-ignore", "-q", str(path)], cwd=repo,
                              check=False).returncode == 0

    assert ignored(ENV_FILE)
    assert not ignored(ENV_FILE.with_name(".env.example"))
