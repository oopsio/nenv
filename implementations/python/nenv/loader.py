import json
import os
from .parser import parse_nenv
from .evaluator import evaluate_nenv
from .imports import resolve_imports


def parse(text: str, filename: str = "unknown"):
    return parse_nenv(text, filename)


def evaluate(program, initialVars=None, options=None):
    options = options or {}
    cwd = options.get("cwd", ".")
    resolved = resolve_imports(program, cwd)
    return evaluate_nenv(resolved, initialVars or {}, options)


def load(file: str = ".env", cwd: str = ".", override: bool = True, strict: bool = False):
    full = os.path.abspath(os.path.join(cwd, file))
    with open(full, "r", encoding="utf-8") as f:
        parsed = parse_nenv(f.read(), file)
    resolved = resolve_imports(parsed, cwd)
    out = evaluate_nenv(resolved, {}, {"strict": strict})
    if override:
        for k, v in out.items():
            os.environ[k] = v
    return out


def to_json(program):
    return json.dumps(program, indent=2)
