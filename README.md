# nenv - A dotenv-compatible preprocessor with extra features

A powerful `.env` file preprocessor and interpreter that extends the standard dotenv syntax with additional language features like imports, exports, nested variable expansion, operations, functions, and control directives.

## Features

✅ **Fully dotenv-compatible** - works with standard `.env` files
✅ **Imports** - split config across multiple files
✅ **Nested variable expansion** - `${VAR}` syntax with recursive resolution
✅ **Arithmetic operations** - `+`, `-`, `*`, `/`, `%`
✅ **Boolean operations** - `&&`, `||`, `!`
✅ **Comparison operations** - `==`, `!=`, `<`, `>`, `<=`, `>=`
✅ **Built-in functions** - `upper()`, `lower()`, `trim()`, `len()`, `join()`, `env()`, `default()`, `exists()`
✅ **Control flow** - `@if`, `@else`, `@endif`
✅ **Exports** - specify which variables to export
✅ **Directives** - `@unset`, `@error`, `@warn`
✅ **Comments** - `#`, `//`, and `/* */`
✅ **Error detection** - circular imports and references
✅ **Clear error messages** - with file, line, and column numbers

## Installation

```bash
npm install nenv
```

Or with yarn:

```bash
yarn add nenv
```

## Quick Start

### As a Library

```typescript
import { loadNenv, parse, evaluate } from "nenv";

// Simple: load .env and merge into process.env
const env = loadNenv({ file: ".env" });

// Or parse and evaluate manually
const source = `
PORT=3000
HOST=localhost
URL=http://${HOST}:${PORT}
`;

const parsed = parse(source, "example.nenv");
const evaluated = evaluate(parsed, {});

console.log(evaluated);
// {
//   PORT: "3000",
//   HOST: "localhost",
//   URL: "http://localhost:3000"
// }
```

### CLI Usage

```bash
# Load .env and show loaded variables
nenv load

# Load .env.local
nenv load .env.local

# Parse and print resolved environment variables
nenv print .env

# Load .env and run a command
nenv run .env -- node index.js
nenv run .env -- npm start
```

## Language Syntax

### 1. Basic Variables

Standard dotenv syntax:

```env
PORT=3000
HOST=localhost
DEBUG=true
```

### 2. Nested Variable Expansion

Use `${VARNAME}` to reference other variables:

```env
PORT=3000
HOST=localhost
# URL becomes: http://localhost:3000
URL=http://${HOST}:${PORT}

# Nested references work recursively
API_URL=${URL}/api
```

### 3. Comments

Three comment styles are supported:

```env
# This is a hash comment
// This is a double slash comment
/* This is a block comment
   spanning multiple lines */
```

### 4. String Literals

Quote strings for literal values:

```env
APP_NAME="My Application"
DESCRIPTION="A multi word value"
```

### 5. Arithmetic Operations

Perform math operations:

```env
PORT=3000
BACKUP_PORT=PORT + 1           # Result: 3001
HALF_CONNECTIONS=100 / 2       # Result: 50
MODULO=10 % 3                  # Result: 1
MULTIPLICATION=5 * 2           # Result: 10
```

### 6. Comparison Operations

Compare values:

```env
ENV=production
IS_PROD=ENV == "production"    # Result: true
IS_DEV=ENV != "production"     # Result: false
PORT=3000
PORT_HIGH=PORT > 8000          # Result: false
```

### 7. Boolean Operations

Logical operations:

```env
DEBUG=true
VERBOSE=true
QUIET=DEBUG && VERBOSE         # Result: true
LOG=DEBUG || VERBOSE           # Result: true
NOT_QUIET=!QUIET               # Result: false
```

### 8. Nullish Coalescing

Use `??` to provide fallback values:

```env
VALUE=null
FALLBACK=VALUE ?? "default"    # Result: "default"
```

### 9. Built-in Functions

#### String Functions

```env
# upper(str) - convert to uppercase
NAME=upper("hello")            # Result: HELLO

# lower(str) - convert to lowercase
LOWER=lower("HELLO")           # Result: hello

# trim(str) - remove whitespace
TRIMMED=trim("  hello  ")      # Result: hello

# len(str) - get string length
LENGTH=len("hello")            # Result: 5

# join(...args) - concatenate strings
URL=join("http://", HOST, ":", PORT)
```

#### Variable Functions

```env
# env(name) - read from process.env
USER=env("USERNAME")           # Result: Windows username

# exists(name) - check if variable exists
HAS_PORT=exists("PORT")        # Result: true (if PORT is set)

# default(value, fallback) - use fallback if empty
LOG_LEVEL=default("", "info")  # Result: "info"
```

### 10. Imports

Import and merge other .nenv files:

```env
# .env
import ".env.base"
import ".env.local"

PORT=3000
```

Imports are resolved relative to the current file and circular imports are detected:

```env
# .env.base
import ".env.defaults"
DATABASE_URL=postgresql://localhost/mydb

# .env.local
PORT=3001
DEBUG=true
```

### 11. Exports

Control which variables are exported:

```env
PORT=3000
HOST=localhost
SECRET_KEY=abc123

# Only export PORT and HOST
export { PORT, HOST }
```

Without explicit export rules, all variables are exported.

### 12. Control Flow - @if

Conditionally set variables:

```env
ENV=production

@if ENV == "production"
  DEBUG=false
  LOG_LEVEL=error
@else
  DEBUG=true
  LOG_LEVEL=debug
@endif
```

### 13. Directives

#### @unset

Remove variables from the environment:

```env
SECRET_KEY=abc123
@unset SECRET_KEY           # Remove from exports
```

#### @error

Throw an error with a message:

```env
@if !DATABASE_URL
  @error "DATABASE_URL is required"
@endif
```

#### @warn

Print a warning:

```env
@if !OPTIONAL_VAR
  @warn "OPTIONAL_VAR not set, using defaults"
@endif
```

## API Reference

### `loadNenv(options?): Record<string, string>`

Load and evaluate a .nenv file, merging results into `process.env`.

```typescript
const env = loadNenv({
  file: ".env",              // File to load (default: ".env")
  cwd: process.cwd(),        // Working directory
  override: true,            // Merge into process.env (default: true)
  strict: false              // Strict mode (default: false)
});
```

### `parse(source: string, filename?: string): ParsedNenv`

Parse a nenv source string into an AST.

```typescript
const ast = parse("PORT=3000\nHOST=localhost", ".env");
```

### `evaluate(parsed: ParsedNenv, env?: Record<string, string>, options?): Record<string, string>`

Evaluate a parsed AST with optional initial environment.

```typescript
const ast = parse(source);
const result = evaluate(ast, { USER: "admin" });
```

## Examples

### Example 1: Basic Configuration

**.env**
```env
# Server
PORT=3000
HOST=localhost

# Database
DATABASE_URL=postgresql://localhost:5432/mydb

# App
DEBUG=true
```

**Usage:**
```javascript
import { loadNenv } from "nenv";

loadNenv();
console.log(process.env.PORT);        // "3000"
console.log(process.env.DATABASE_URL); // "postgresql://localhost:5432/mydb"
```

### Example 2: Complex Configuration with Imports

**.env**
```env
import ".env.base"
import ".env.local"

# Derived variables
API_URL=http://${HOST}:${PORT}/api
FULL_DATABASE_URL=postgresql://${DB_USER}:${DB_PASS}@${DB_HOST}:${DB_PORT}/${DB_NAME}

# Only export public variables
export { PORT, HOST, API_URL, NODE_ENV }
```

**.env.base**
```env
NODE_ENV=development
PORT=3000
HOST=localhost
DB_HOST=localhost
DB_PORT=5432
DB_NAME=mydb
```

**.env.local**
```env
DEBUG=true
DB_USER=admin
DB_PASS=secret123
```

### Example 3: Conditional Configuration

**.env**
```env
ENV=production

# Conditional settings based on environment
@if ENV == "production"
  DEBUG=false
  LOG_LEVEL=error
  CACHE_DURATION=3600
@else
  DEBUG=true
  LOG_LEVEL=debug
  CACHE_DURATION=60
@endif

# Require critical variables in production
@if ENV == "production"
  @if !DATABASE_URL
    @error "DATABASE_URL must be set in production"
  @endif
@endif
```

### Example 4: Using Functions

**.env**
```env
APP_NAME="My Application"
APP_NAME_UPPER=upper(APP_NAME)
APP_TITLE=join(APP_NAME_UPPER, " - Production")

# Configuration with math
MAX_CONNECTIONS=100
HALF_CONNECTIONS=MAX_CONNECTIONS / 2
QUARTER_CONNECTIONS=MAX_CONNECTIONS / 4

# Using defaults
LOG_LEVEL=default("", "info")
TIMEOUT=default(env("TIMEOUT"), "30000")
```

### Example 5: Running Commands

```bash
# Load .env and run Node.js app
nenv run .env -- node app.js

# Load specific .env file and run npm
nenv run .env.production -- npm start

# With additional arguments
nenv run .env -- node app.js --inspect --watch
```

## Error Handling

The parser and evaluator provide detailed error messages with line and column information:

```typescript
import { parse } from "nenv";

try {
  const ast = parse("PORT=${PORT}");  // Circular reference
  const result = evaluate(ast);
} catch (err) {
  console.error(err.message);
  // [unknown:0:0] Circular reference detected: PORT → PORT
}
```

### Common Errors

- **Circular Reference**: Variable references itself directly or indirectly
- **Circular Import**: Two files import each other
- **Undefined Variable**: Referenced variable doesn't exist (in strict mode)
- **Type Error**: Operation on incompatible types
- **Function Error**: Unknown function or incorrect arguments

## Testing

Run the test suite:

```bash
npm test
```

Tests cover:
- Lexer tokenization
- Parser AST generation
- Evaluator expression evaluation
- Error detection and handling

## Performance

nenv is optimized for startup performance:

- Single-pass tokenization and parsing
- Lazy variable resolution
- Minimal memory footprint
- No external dependencies

## Compatibility

nenv is compatible with:
- Standard dotenv `.env` files
- Node.js 16+
- TypeScript 4.5+
- All modern JavaScript runtimes

## License

MIT
