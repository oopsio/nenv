import { readFileSync } from "fs";
import { resolve } from "path";

export function readEnvFile(filename: string, cwd?: string): string {
  try {
    const fullPath = resolve(cwd || process.cwd(), filename);
    return readFileSync(fullPath, "utf-8");
  } catch (err) {
    throw new Error(`Failed to read ${filename}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export function stringToBoolean(value: string): boolean {
  return value === "true" || value === "1" || value === "yes" || value === "on";
}

export function formatEnvOutput(env: Record<string, string>): string {
  return Object.entries(env)
    .map(([key, value]) => {
      // Quote value if it contains spaces or special characters
      const needsQuotes = /[\s#="]/.test(value) || value === "";
      const quotedValue = needsQuotes ? `"${value.replace(/"/g, '\\"')}"` : value;
      return `${key}=${quotedValue}`;
    })
    .join("\n");
}

export function parseKeyValuePair(line: string): [string, string] | null {
  const trimmed = line.trim();

  if (!trimmed || trimmed.startsWith("#")) {
    return null;
  }

  const eqIndex = trimmed.indexOf("=");
  if (eqIndex === -1) {
    return null;
  }

  const key = trimmed.substring(0, eqIndex).trim();
  const value = trimmed.substring(eqIndex + 1).trim();

  if (!key) {
    return null;
  }

  return [key, value];
}

export function escape(str: string): string {
  return str
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t")
    .replace(/"/g, '\\"');
}

export function unescape(str: string): string {
  return str
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, "\r")
    .replace(/\\t/g, "\t")
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, "\\");
}

export function expandEnv(value: string, env: Record<string, string>): string {
  let result = value;
  const varRegex = /\$\{?(\w+)\}?/g;

  result = result.replace(varRegex, (match, varName) => {
    return env[varName] ?? process.env[varName] ?? "";
  });

  return result;
}
