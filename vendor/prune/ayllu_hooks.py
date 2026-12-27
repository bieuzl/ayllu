"""Use PRUNE's own installer and hook with Ayllu's execution opt-in."""

import json
import os
from pathlib import Path
import shlex
import sys

ROOT = Path(__file__).resolve().parent


def windows_command(argv):
    if any(any(char in arg for char in '%!\"\r\n') for arg in argv):
        raise ValueError("Unsupported character in Windows hook command")
    executable, *arguments = argv
    args = " ".join(f'"{arg}"' if any(char in arg for char in " &|<>^()") else arg for arg in arguments)
    return f'"{executable}" {args}'


def main():
    if sys.argv[1:] == ["hook"]:
        marker = os.environ.get("AYLLU_PRUNE_ACTIVE_FILE")
        if os.environ.get("AYLLU_PRUNE_HOOKS") != "1" or not marker or not Path(marker).is_file():
            return 0
        sys.path.insert(0, str(ROOT / "plugins" / "prune-engine"))
        from hooks import auto_test
        auto_test.ENGINE = ROOT / "ayllu_prune.py"

        if os.name == "nt":
            def wrap(argv):
                return windows_command([sys.executable, "-B", str(auto_test.ENGINE),
                                        "--format", "auto", "--keep-failure-log", "--", *argv])
            def rewrite(command):
                argv = auto_test.test_arguments(command)
                return wrap(argv) if argv else None

            auto_test.rewrite_command = rewrite
        try:
            response = auto_test.replacement(json.load(sys.stdin))
        except (ValueError, OSError):
            return 0
        if response:
            print(json.dumps(response))
        return 0

    sys.path.insert(0, str(ROOT / "scripts"))
    import configure_auto
    import install

    def invocation():
        argv = [sys.executable, "-I", "-B", str(Path(__file__).resolve()), "hook"]
        return windows_command(argv) if os.name == "nt" else shlex.join(argv)

    original_plugin = configure_auto.opencode_plugin
    configure_auto.HOOK = Path(__file__).resolve()
    configure_auto.hook_command = invocation
    configure_auto.opencode_plugin = lambda: original_plugin().replace('["-B", HOOK]', '["-I", "-B", HOOK, "hook"]')
    return install.main(sys.argv[1:])


if __name__ == "__main__":
    raise SystemExit(main())
