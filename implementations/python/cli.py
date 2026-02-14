#!/usr/bin/env python3
import argparse
import json
from nenv.loader import load, parse, evaluate


def main():
    p = argparse.ArgumentParser(prog="nenv")
    sp = p.add_subparsers(dest="cmd")

    p_load = sp.add_parser("load")
    p_load.add_argument("file", nargs="?", default=".env")

    p_parse = sp.add_parser("parse")
    p_parse.add_argument("file", nargs="?", default=".env")

    p_eval = sp.add_parser("eval")
    p_eval.add_argument("file", nargs="?", default=".env")

    a = p.parse_args()
    if a.cmd == "load":
        print(json.dumps(load(file=a.file, cwd=".", override=False), indent=2))
    elif a.cmd == "parse":
        with open(a.file, "r", encoding="utf-8") as f:
            print(json.dumps(parse(f.read(), a.file), indent=2))
    elif a.cmd == "eval":
        with open(a.file, "r", encoding="utf-8") as f:
            print(json.dumps(evaluate(parse(f.read(), a.file), {}, {"cwd": "."}), indent=2))
    else:
        p.print_help()


if __name__ == "__main__":
    main()
