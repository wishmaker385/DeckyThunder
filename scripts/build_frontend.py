#!/usr/bin/env python3
"""Concatenate modular src/*.js files into dist/index.js with syntax/balance validation."""

import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC_DIR = os.path.join(ROOT, "src")
OUT_FILE = os.path.join(ROOT, "dist", "index.js")


def validate_js_balance(source: str) -> list[str]:
    """Scan JS source checking balanced brackets/braces/parens, strings, comments, and template literals."""
    errors: list[str] = []
    stack: list[tuple[str, int]] = []
    matching = {"(": ")", "{": "}", "[": "]"}
    closing = {")": "(", "}": "{", "]": "["}

    i = 0
    n = len(source)
    line = 1
    in_template_expr_depth: list[int] = []

    def _skip_regex(idx: int) -> int:
        idx += 1
        in_class = False
        while idx < n:
            ch = source[idx]
            if ch == "\\":
                idx += 2
                continue
            if ch == "\n":
                return -1
            if ch == "[":
                in_class = True
            elif ch == "]":
                in_class = False
            elif ch == "/" and not in_class:
                idx += 1
                while idx < n and source[idx].isalpha():
                    idx += 1
                return idx
            idx += 1
        return -1

    prev_sig = ""
    while i < n:
        ch = source[i]
        nxt = source[i + 1] if i + 1 < n else ""

        if ch == "\n":
            line += 1
            i += 1
            continue

        # Line comment
        if ch == "/" and nxt == "/":
            nl = source.find("\n", i + 2)
            i = n if nl == -1 else nl
            continue

        # Block comment
        if ch == "/" and nxt == "*":
            end = source.find("*/", i + 2)
            if end == -1:
                errors.append(f"Unclosed block comment starting at line {line}")
                break
            line += source.count("\n", i, end + 2)
            i = end + 2
            continue

        # Single / double quoted string
        if ch in ("'", '"'):
            quote = ch
            start_line = line
            i += 1
            closed = False
            while i < n:
                c = source[i]
                if c == "\\":
                    if i + 1 < n and source[i + 1] == "\n":
                        line += 1
                    i += 2
                    continue
                if c == "\n":
                    errors.append(f"Unclosed string literal starting at line {start_line}")
                    break
                if c == quote:
                    closed = True
                    i += 1
                    break
                i += 1
            if not closed:
                errors.append(f"EOF inside string literal starting at line {start_line}")
            prev_sig = "s"
            continue

        # Template literal
        if ch == "`":
            start_line = line
            i += 1
            closed = False
            while i < n:
                c = source[i]
                if c == "\\":
                    if i + 1 < n and source[i + 1] == "\n":
                        line += 1
                    i += 2
                    continue
                if c == "\n":
                    line += 1
                    i += 1
                    continue
                if c == "$" and i + 1 < n and source[i + 1] == "{":
                    stack.append(("{", line))
                    in_template_expr_depth.append(len(stack))
                    i += 2
                    prev_sig = "{"
                    closed = True
                    break
                if c == "`":
                    closed = True
                    i += 1
                    prev_sig = "`"
                    break
                i += 1
            if not closed:
                errors.append(f"Unclosed template literal starting at line {start_line}")
            continue

        # Resume template literal when closing `${...}`
        if ch == "}" and in_template_expr_depth and len(stack) == in_template_expr_depth[-1]:
            stack.pop()
            in_template_expr_depth.pop()
            start_line = line
            i += 1
            closed = False
            while i < n:
                c = source[i]
                if c == "\\":
                    if i + 1 < n and source[i + 1] == "\n":
                        line += 1
                    i += 2
                    continue
                if c == "\n":
                    line += 1
                    i += 1
                    continue
                if c == "$" and i + 1 < n and source[i + 1] == "{":
                    stack.append(("{", line))
                    in_template_expr_depth.append(len(stack))
                    i += 2
                    prev_sig = "{"
                    closed = True
                    break
                if c == "`":
                    closed = True
                    i += 1
                    prev_sig = "`"
                    break
                i += 1
            if not closed:
                errors.append(f"Unclosed template literal resuming at line {start_line}")
            continue

        # Potential regex literal (only after operators/openers, not identifiers/numbers/closers)
        if ch == "/" and prev_sig in ("", "(", "{", "[", ",", ";", ":", "=", "!", "&", "|", "?", "+", "-", "*", "%", "^", "~"):
            end_rx = _skip_regex(i)
            if end_rx != -1:
                i = end_rx
                prev_sig = "r"
                continue

        if ch in matching:
            stack.append((ch, line))
            prev_sig = ch
        elif ch in closing:
            if not stack:
                errors.append(f"Unexpected '{ch}' at line {line}")
            elif stack[-1][0] != closing[ch]:
                errors.append(
                    f"Mismatched '{ch}' at line {line} (expected '{matching[stack[-1][0]]}' for opener at line {stack[-1][1]})"
                )
            else:
                stack.pop()
            prev_sig = ch
        elif not ch.isspace():
            prev_sig = ch

        i += 1

    for opener, oline in stack:
        errors.append(f"Unclosed '{opener}' from line {oline}")

    # Catch common missing comma between adjacent h(...) / JSX-style calls (e.g. "})\n  h(")
    for m in re.finditer(r"(\}|\)|\])\s*\r?\n\s*(h\s*\(|[A-Za-z_$][A-Za-z0-9_$]*\s*&&\s*h\s*\()", source):
        ln_no = source.count("\n", 0, m.start()) + 1
        snippet = source[m.start() : m.end()].replace("\n", "\\n").strip()
        # Allow legitimate "return\nh(" or ") ?\n h(" or ":\n h(" - only flag closing token directly followed by h(
        errors.append(f"Possible missing comma before '{snippet}' at line {ln_no}")

    # Check duplicate top-level function / const declarations
    seen_funcs: dict[str, int] = {}
    for ln_no, ln in enumerate(source.splitlines(), start=1):
        m = re.match(r"^(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(", ln)
        if m:
            name = m.group(1)
            if name in seen_funcs:
                errors.append(f"Duplicate top-level function '{name}' at line {ln_no} (first at line {seen_funcs[name]})")
            seen_funcs[name] = ln_no
        m2 = re.match(r"^const\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=", ln)
        if m2:
            name = m2.group(1)
            if name in seen_funcs:
                errors.append(f"Duplicate top-level const '{name}' at line {ln_no} (first at line {seen_funcs[name]})")
            seen_funcs[name] = ln_no

    return errors


def build() -> int:
    if not os.path.isdir(SRC_DIR):
        print(f"Source directory missing: {SRC_DIR}", file=sys.stderr)
        return 1

    parts = sorted(f for f in os.listdir(SRC_DIR) if f.endswith(".js"))
    if not parts:
        print(f"No .js files found in {SRC_DIR}", file=sys.stderr)
        return 1

    chunks = [
        "// Built from src/*.js by scripts/build_frontend.py — edit src/ instead of dist/index.js.\n"
    ]
    for fname in parts:
        path = os.path.join(SRC_DIR, fname)
        with open(path, "r", encoding="utf-8") as f:
            body = f.read().rstrip()
        chunks.append(f"// --- {fname} ---\n{body}\n")

    bundle = "\n".join(chunks)
    errs = validate_js_balance(bundle)
    if errs:
        print("JS validation FAILED:", file=sys.stderr)
        for e in errs:
            print(f"  - {e}", file=sys.stderr)
        return 1

    os.makedirs(os.path.dirname(OUT_FILE), exist_ok=True)
    with open(OUT_FILE, "w", encoding="utf-8", newline="\n") as f:
        f.write(bundle)

    lines = bundle.count("\n") + 1
    print(f"Built {OUT_FILE} from {len(parts)} modules ({lines} lines, {len(bundle)} bytes) — validation OK")
    return 0


if __name__ == "__main__":
    raise SystemExit(build())
