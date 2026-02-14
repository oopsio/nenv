class NenvError(Exception):
    def __init__(self, message: str, line: int = 0, column: int = 0, filename: str = "unknown") -> None:
        super().__init__(f"[{filename}:{line}:{column}] {message}")
        self.line = line
        self.column = column
        self.filename = filename


class SyntaxError(NenvError):
    def __init__(self, message: str, line: int, column: int, filename: str = "unknown") -> None:
        super().__init__(f"Syntax Error: {message}", line, column, filename)


class CircularImportError(NenvError):
    def __init__(self, chain, filename: str = "unknown") -> None:
        super().__init__(f"Circular import detected: {' -> '.join(chain)}", 0, 0, filename)


class CircularReferenceError(NenvError):
    def __init__(self, chain, filename: str = "unknown") -> None:
        super().__init__(f"Circular reference detected: {' -> '.join(chain)}", 0, 0, filename)


class ReferenceError(NenvError):
    def __init__(self, message: str, line: int, column: int, filename: str = "unknown") -> None:
        super().__init__(f"Reference Error: {message}", line, column, filename)


class EvaluationError(NenvError):
    def __init__(self, message: str, line: int, column: int, filename: str = "unknown") -> None:
        super().__init__(f"Evaluation Error: {message}", line, column, filename)


class DirectiveError(NenvError):
    def __init__(self, message: str, line: int, column: int, filename: str = "unknown") -> None:
        super().__init__(f"Directive Error: {message}", line, column, filename)
