import { readFileSync } from "fs";
import { resolve } from "path";
import { parseNenv } from "./parser.js";
import { evaluateNenv } from "./evaluator.js";
import { createImportResolver } from "./imports.js";
import type { ParsedNenv } from "./ast.js";

export type { ParsedNenv } from "./ast.js";
export {
  NenvError,
  SyntaxError,
  CircularImportError,
  CircularReferenceError,
  ReferenceError,
  EvaluationError,
  DirectiveError,
} from "./errors.js";

export interface NenvOptions {
  file?: string;
  cwd?: string;
  override?: boolean;
  strict?: boolean;
}

/**
 * Parse a nenv source string into an AST
 */
export function parse(source: string, filename?: string): ParsedNenv {
  return parseNenv(source, filename);
}

/**
 * Evaluate a parsed nenv AST and return the resolved variables
 */
export function evaluate(
  parsed: ParsedNenv,
  env?: Record<string, string>,
  opts?: NenvOptions
): Record<string, string> {
  const baseEnv = env || {};
  const resolver = createImportResolver();
  const resolved = resolver.resolveAll(parsed, opts?.cwd);
  return evaluateNenv(resolved, baseEnv, { strict: opts?.strict });
}

/**
 * Load a nenv file and evaluate it
 */
export function loadNenv(opts?: NenvOptions): Record<string, string> {
  const filename = opts?.file || ".env";
  const cwd = opts?.cwd || process.cwd();

  let content: string;
  try {
    const fullPath = resolve(cwd, filename);
    content = readFileSync(fullPath, "utf-8");
  } catch (err) {
    throw new Error(`Failed to load ${filename}: ${err instanceof Error ? err.message : String(err)}`);
  }

  const parsed = parseNenv(content, filename);
  const resolver = createImportResolver();
  const resolved = resolver.resolveAll(parsed, cwd);
  const result = evaluateNenv(resolved, {}, { strict: opts?.strict });

  if (opts?.override !== false) {
    // Load into process.env
    Object.assign(process.env, result);
  }

  return result;
}

/**
 * Load a nenv file and apply to process.env
 */
export async function loadNenvAsync(opts?: NenvOptions): Promise<Record<string, string>> {
  return loadNenv(opts);
}

export default {
  parse,
  evaluate,
  loadNenv,
  loadNenvAsync,
};
