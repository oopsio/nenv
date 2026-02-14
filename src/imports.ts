import { readFileSync } from "fs";
import { resolve, dirname } from "path";
import { ParsedNenv, ImportStatement } from "./ast.js";
import { parseNenv } from "./parser.js";
import { CircularImportError } from "./errors.js";

export interface ImportResolver {
  resolve(filename: string, cwd?: string): ParsedNenv;
  resolveAll(ast: ParsedNenv, cwd?: string): ParsedNenv;
}

export function createImportResolver(): ImportResolver {
  const importedFiles = new Set<string>();
  const importStack: string[] = [];

  return {
    resolve(filename: string, cwd?: string) {
      const resolved = resolve(cwd || process.cwd(), filename);

      if (importStack.includes(resolved)) {
        throw new CircularImportError([...importStack, resolved], filename);
      }

      if (importedFiles.has(resolved)) {
        return { type: "Program", statements: [], pos: { line: 0, column: 0 }, filename: resolved };
      }

      importStack.push(resolved);
      importedFiles.add(resolved);

      let content: string;
      try {
        content = readFileSync(resolved, "utf-8");
      } catch (err) {
        importStack.pop();
        throw new Error(`Failed to import ${filename}: ${err instanceof Error ? err.message : String(err)}`);
      }

      const ast = parseNenv(content, resolved);

      // Recursively resolve imports
      const resolved_ast = resolveImportsInAst(ast, dirname(resolved), importStack, importedFiles);

      importStack.pop();

      return resolved_ast;
    },

    resolveAll(ast: ParsedNenv, cwd?: string) {
      return resolveImportsInAst(ast, cwd || process.cwd(), importStack, importedFiles);
    },
  };
}

function resolveImportsInAst(
  ast: ParsedNenv,
  cwd: string,
  importStack: string[],
  importedFiles: Set<string>
): ParsedNenv {
  const resolved_statements: typeof ast.statements = [];

  for (const stmt of ast.statements) {
    if (stmt.type === "ImportStatement") {
      const importStmt = stmt as ImportStatement;
      const fullPath = resolve(cwd, importStmt.path);

      if (importStack.includes(fullPath)) {
        throw new CircularImportError([...importStack, fullPath], ast.filename);
      }

      if (importedFiles.has(fullPath)) {
        continue; // Skip already imported
      }

      importStack.push(fullPath);
      importedFiles.add(fullPath);

      let content: string;
      try {
        content = readFileSync(fullPath, "utf-8");
      } catch (err) {
        importStack.pop();
        throw new Error(`Failed to import ${importStmt.path}: ${err instanceof Error ? err.message : String(err)}`);
      }

      const imported = parseNenv(content, fullPath);
      const resolvedImported = resolveImportsInAst(imported, dirname(fullPath), importStack, importedFiles);

      resolved_statements.push(...resolvedImported.statements);

      importStack.pop();
    } else {
      resolved_statements.push(stmt);
    }
  }

  return {
    type: "Program",
    statements: resolved_statements,
    pos: ast.pos,
    filename: ast.filename,
  };
}
