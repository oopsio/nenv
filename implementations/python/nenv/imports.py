import os
from .errors import CircularImportError
from .parser import parse_nenv


def resolve_imports(ast, cwd=".", import_stack=None, imported=None):
    import_stack = import_stack or []
    imported = imported or set()
    out = []
    for s in ast["statements"]:
        if s["type"] == "ImportStatement":
            full = os.path.abspath(os.path.join(cwd, s["path"]))
            if full in import_stack:
                raise CircularImportError(import_stack + [full], ast.get("filename", "unknown"))
            if full in imported:
                continue
            import_stack.append(full)
            imported.add(full)
            with open(full, "r", encoding="utf-8") as f:
                imported_ast = parse_nenv(f.read(), full)
            nested = resolve_imports(imported_ast, os.path.dirname(full), import_stack, imported)
            out.extend(nested["statements"])
            import_stack.pop()
        else:
            out.append(s)
    return {"type":"Program","statements":out,"pos":ast["pos"],"filename":ast["filename"]}
