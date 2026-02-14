#!/usr/bin/env node

import { spawn } from "child_process";
import { loadNenv, evaluate, parse } from "./index.js";
import { formatEnvOutput } from "./utils.js";
import { resolve } from "path";
import { readFileSync } from "fs";

const args = process.argv.slice(2);

async function main() {
  if (args.length === 0) {
    printHelp();
    process.exit(0);
  }

  const command = args[0];

  switch (command) {
    case "load": {
      const file = args[1] || ".env";
      const cwd = process.cwd();

      try {
        const env = loadNenv({ file, cwd, override: false });
        const keys = Object.keys(env);

        console.log(`Loaded ${keys.length} variables from ${file}:`);
        keys.forEach((key) => {
          console.log(`  ${key}=${env[key]}`);
        });
      } catch (err) {
        console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
        process.exit(1);
      }
      break;
    }

    case "print": {
      const file = args[1] || ".env";
      const cwd = process.cwd();

      try {
        let content: string;
        try {
          content = readFileSync(resolve(cwd, file), "utf-8");
        } catch (err) {
          throw new Error(`Failed to read ${file}: ${err instanceof Error ? err.message : String(err)}`);
        }

        const parsed = parse(content, file);
        const env = evaluate(parsed, {}, { cwd });

        console.log(formatEnvOutput(env));
      } catch (err) {
        console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
        process.exit(1);
      }
      break;
    }

    case "run": {
      const file = args[1] || ".env";
      const separatorIndex = args.indexOf("--");

      if (separatorIndex === -1) {
        console.error("Error: Expected -- before command");
        process.exit(1);
      }

      const cmdArgs = args.slice(separatorIndex + 1);
      if (cmdArgs.length === 0) {
        console.error("Error: Expected command after --");
        process.exit(1);
      }

      const cwd = process.cwd();

      try {
        const env = loadNenv({ file, cwd, override: false });

        // Merge with current process.env
        const childEnv = {
          ...process.env,
          ...env,
        };

        const cmd = cmdArgs[0];
        const cmdOpts = cmdArgs.slice(1);

        const child = spawn(cmd, cmdOpts, {
          env: childEnv,
          stdio: "inherit",
          shell: true,
        });

        child.on("exit", (code) => {
          process.exit(code ?? 0);
        });

        child.on("error", (err) => {
          console.error(`Error running command: ${err.message}`);
          process.exit(1);
        });
      } catch (err) {
        console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
        process.exit(1);
      }
      break;
    }

    case "--help":
    case "-h":
    case "help": {
      printHelp();
      break;
    }

    case "--version":
    case "-v": {
      console.log("nenv v1.0.0");
      break;
    }

    default: {
      console.error(`Unknown command: ${command}`);
      printHelp();
      process.exit(1);
    }
  }
}

function printHelp() {
  console.log(`
nenv - A dotenv-compatible preprocessor with extra features

Usage:
  nenv load [file]        Load .env file and print loaded variables
  nenv print [file]       Parse and print resolved environment variables
  nenv run [file] -- CMD  Load .env and run a command with those variables

Options:
  -h, --help              Show this help message
  -v, --version           Show version

Examples:
  nenv load                    # Load .env
  nenv load .env.local         # Load .env.local
  nenv print .env              # Print resolved env vars
  nenv run .env -- node app.js # Load .env and run node app.js

Language Features:
  Variables:         PORT=3000
  Nested expand:     URL=http://\${HOST}:\${PORT}
  Imports:           import ".env.local"
  Exports:           export { PORT, HOST }
  Comments:          # comment or // comment or /* block */
  Operations:        PORT2=PORT + 1
  Functions:         NAME=upper("hello")
  Directives:        @if \${ENV} == "prod" ... @endif
`);
}

main().catch((err) => {
  console.error(`Fatal error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
