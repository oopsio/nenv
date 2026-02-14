# Python nenv

CLI:
- `python cli.py load [file]`
- `python cli.py parse [file]`
- `python cli.py eval [file]`

API:
- `parse(text, filename="unknown")`
- `evaluate(program, initialVars={}, options={})`
- `load(file=".env", cwd=".", override=True, strict=False)`
