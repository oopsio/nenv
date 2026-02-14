export class NenvError extends Error {
  constructor(
    message: string,
    public line: number = 0,
    public column: number = 0,
    public filename: string = "unknown"
  ) {
    super(`[${filename}:${line}:${column}] ${message}`);
    this.name = "NenvError";
  }
}

export class SyntaxError extends NenvError {
  constructor(message: string, line: number, column: number, filename?: string) {
    super(`Syntax Error: ${message}`, line, column, filename);
    this.name = "SyntaxError";
  }
}

export class CircularImportError extends NenvError {
  constructor(chain: string[], filename?: string) {
    super(`Circular import detected: ${chain.join(" → ")}`, 0, 0, filename);
    this.name = "CircularImportError";
  }
}

export class CircularReferenceError extends NenvError {
  constructor(chain: string[], filename?: string) {
    super(`Circular reference detected: ${chain.join(" → ")}`, 0, 0, filename);
    this.name = "CircularReferenceError";
  }
}

export class ReferenceError extends NenvError {
  constructor(message: string, line: number, column: number, filename?: string) {
    super(`Reference Error: ${message}`, line, column, filename);
    this.name = "ReferenceError";
  }
}

export class EvaluationError extends NenvError {
  constructor(message: string, line: number, column: number, filename?: string) {
    super(`Evaluation Error: ${message}`, line, column, filename);
    this.name = "EvaluationError";
  }
}

export class DirectiveError extends NenvError {
  constructor(message: string, line: number, column: number, filename?: string) {
    super(`Directive Error: ${message}`, line, column, filename);
    this.name = "DirectiveError";
  }
}
