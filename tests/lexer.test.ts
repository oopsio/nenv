import { Lexer } from "../src/lexer.js";

// Simple test runner
function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

function test(description: string, fn: () => void) {
  try {
    fn();
    console.log(`✓ ${description}`);
  } catch (err) {
    console.error(`✗ ${description}`);
    console.error(`  ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  }
}

// Tests
test("tokenizes simple assignment", () => {
  const lexer = new Lexer("PORT=3000");
  const tokens = lexer.tokenize();

  assert(tokens[0].type === "IDENTIFIER", "first token should be IDENTIFIER");
  assert(tokens[0].value === "PORT", "first token should be PORT");
  assert(tokens[1].type === "ASSIGN", "second token should be ASSIGN");
  assert(tokens[2].type === "NUMBER", "third token should be NUMBER");
  assert(tokens[2].value === "3000", "number token should be 3000");
});

test("tokenizes variable references", () => {
  const lexer = new Lexer("URL=${HOST}:${PORT}");
  const tokens = lexer.tokenize();

  assert(tokens[0].value === "URL", "first should be URL");
  assert(tokens[1].type === "ASSIGN", "should have ASSIGN");

  const dollarIndex = tokens.findIndex((t) => t.type === "DOLLAR");
  assert(dollarIndex !== -1, "should have DOLLAR token");
});

test("tokenizes strings", () => {
  const lexer = new Lexer('NAME="John Doe"');
  const tokens = lexer.tokenize();

  assert(tokens[0].value === "NAME", "first token should be NAME");
  assert(tokens[1].type === "ASSIGN", "should have ASSIGN");
  assert(tokens[2].type === "STRING", "should have STRING");
  assert(tokens[2].value === "John Doe", "string value should be unquoted");
});

test("tokenizes comments", () => {
  const lexer = new Lexer(`# This is a comment
PORT=3000`);
  const tokens = lexer.tokenize();

  // Comments should be skipped
  assert(tokens[0].type === "IDENTIFIER", "first token should be IDENTIFIER");
  assert(tokens[0].value === "PORT", "first token should be PORT");
});

test("tokenizes operators", () => {
  const lexer = new Lexer("PORT=3000 + 1");
  const tokens = lexer.tokenize();

  const plusIndex = tokens.findIndex((t) => t.type === "PLUS");
  assert(plusIndex !== -1, "should have PLUS token");

  const oneIndex = tokens.findIndex((t) => t.value === "1");
  assert(oneIndex !== -1, "should have number 1");
});

test("tokenizes boolean values", () => {
  const lexer = new Lexer("DEBUG=true");
  const tokens = lexer.tokenize();

  assert(tokens[2].type === "BOOLEAN", "true should be tokenized as BOOLEAN");
  assert(tokens[2].value === "true", "value should be true");
});

test("handles escape sequences in strings", () => {
  const lexer = new Lexer('TEXT="Hello\\nWorld"');
  const tokens = lexer.tokenize();

  const stringToken = tokens.find((t) => t.type === "STRING");
  assert(stringToken !== undefined, "should have STRING token");
  assert(stringToken!.value === "Hello\nWorld", "should handle escape sequences");
});

console.log("\nLexer tests completed!");
