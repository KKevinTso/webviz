// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

// Local FoxQL subset parser. Syntax follows the public FoxQL document:
// backtick identifiers, $variables, comparisons, brace filters, and function
// calls. Legacy double-quoted identifiers and `.@func` chains stay readable.

export type FoxqlVar = {| variableName: string, startLoc: number |};

export type FoxqlBound = number | FoxqlVar | null;

export type FoxqlFilterValue =
  | {| kind: "number", value: number |}
  | {| kind: "string", value: string |}
  | {| kind: "bool", value: boolean |}
  | {| kind: "null" |}
  | {| kind: "enum", value: string |}
  | {| kind: "variable", value: FoxqlVar |};

export type FoxqlPart =
  | {| type: "name", name: string |}
  | {| type: "slice", start: FoxqlBound, end: FoxqlBound, single: boolean |}
  | {|
      type: "filter",
      path: string[],
      op: string,
      value: ?FoxqlFilterValue,
      nameLoc: number,
      valueLoc: number,
      repr: string,
    |}
  | {| type: "call", name: string, args: FoxqlNode[], legacy: boolean |};

export type FoxqlNode =
  | {| type: "literal", value: mixed |}
  | {| type: "variable", name: string, startLoc: number |}
  | {| type: "array", items: FoxqlNode[] |}
  | {| type: "unary", op: string, expr: FoxqlNode |}
  | {| type: "binary", op: string, left: FoxqlNode, right: FoxqlNode |}
  | {| type: "logical", op: string, left: FoxqlNode, right: FoxqlNode |}
  | {| type: "not", expr: FoxqlNode |}
  | {| type: "call", name: string, args: FoxqlNode[] |}
  | {| type: "selection", topicName: string, parts: FoxqlPart[], incomplete: boolean |};

export type FoxqlParseResult = {|
  ast: FoxqlNode,
  incomplete: boolean,
|};

const TIME_SERIES_FUNCTIONS = new Set(["delta", "derivative", "integral", "timedelta"]);

const PREFIX_FUNCTIONS = new Set([
  "abs",
  "acos",
  "asin",
  "atan",
  "ceil",
  "cos",
  "degrees",
  "log",
  "log1p",
  "log2",
  "log10",
  "negative",
  "radians",
  "round",
  "sign",
  "sin",
  "sqrt",
  "tan",
  "trunc",
  "add",
  "sub",
  "mul",
  "div",
  "int",
  "float",
  "string",
  "bool",
  "lower",
  "upper",
  "length",
  "diff",
  "cumsum",
  "gradient",
  "sum",
  "mean",
  "min",
  "max",
  "argmin",
  "argmax",
  "contains",
  "starts_with",
  "ends_with",
  "norm",
  "rpy",
  "ypr",
  "yrp",
  "quat",
  "quat_xyzw",
  "quat_wxyz",
  "atan2",
  "hypot",
  "array",
  "concat",
  "delta",
  "derivative",
  "integral",
  "timedelta",
]);

type Token = {|
  type: string,
  value: string,
  loc: number,
|};

function isIdentStart(ch: string): boolean {
  return /[A-Za-z_]/.test(ch);
}

function isIdentPart(ch: string): boolean {
  return /[A-Za-z0-9_-]/.test(ch);
}

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
      i += 1;
      continue;
    }
    const loc = i;
    if (ch === "`") {
      i += 1;
      let value = "";
      let closed = false;
      while (i < input.length) {
        if (input[i] === "`") {
          if (input[i + 1] === "`") {
            value += "`";
            i += 2;
            continue;
          }
          i += 1;
          closed = true;
          break;
        }
        value += input[i];
        i += 1;
      }
      if (!closed) {
        throw new Error("unterminated backtick identifier");
      }
      tokens.push({ type: "quoted", value, loc });
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      i += 1;
      let value = "";
      let closed = false;
      while (i < input.length) {
        if (input[i] === "\\") {
          const next = input[i + 1];
          if (next == null) {
            break;
          }
          const escapes = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", "\\": "\\", '"': '"', "'": "'", "/": "/" };
          if (next === "u" && /^[0-9a-fA-F]{4}$/.test(input.slice(i + 2, i + 6))) {
            value += String.fromCharCode(parseInt(input.slice(i + 2, i + 6), 16));
            i += 6;
            continue;
          }
          value += escapes[next] != null ? escapes[next] : next;
          i += 2;
          continue;
        }
        if (input[i] === quote) {
          i += 1;
          closed = true;
          break;
        }
        value += input[i];
        i += 1;
      }
      if (!closed) {
        throw new Error("unterminated string");
      }
      tokens.push({ type: quote === '"' ? "dquote" : "string", value, loc });
      continue;
    }
    if (ch === "$") {
      i += 1;
      let name = "";
      while (i < input.length && /[A-Za-z0-9_]/.test(input[i])) {
        name += input[i];
        i += 1;
      }
      tokens.push({ type: "variable", value: name, loc });
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === "." && /[0-9]/.test(input[i + 1] || ""))) {
      const start = i;
      if (ch === "0" && /[xXoObB]/.test(input[i + 1] || "")) {
        i += 2;
        while (i < input.length && /[0-9A-Fa-f_]/.test(input[i])) {
          i += 1;
        }
      } else {
        while (i < input.length && /[0-9_]/.test(input[i])) {
          i += 1;
        }
        if (input[i] === "." && /[0-9]/.test(input[i + 1] || "")) {
          i += 1;
          while (i < input.length && /[0-9_]/.test(input[i])) {
            i += 1;
          }
        }
        if (input[i] === "e" || input[i] === "E") {
          i += 1;
          if (input[i] === "+" || input[i] === "-") {
            i += 1;
          }
          while (i < input.length && /[0-9_]/.test(input[i])) {
            i += 1;
          }
        }
      }
      tokens.push({ type: "number", value: input.slice(start, i), loc });
      continue;
    }
    if (isIdentStart(ch)) {
      i += 1;
      while (i < input.length && isIdentPart(input[i])) {
        i += 1;
      }
      tokens.push({ type: "ident", value: input.slice(loc, i), loc });
      continue;
    }
    const two = input.slice(i, i + 2);
    if (["==", "!=", "<=", ">=", "**"].includes(two)) {
      tokens.push({ type: "symbol", value: two, loc });
      i += 2;
      continue;
    }
    if ("+-*/%<>()[]{}.,:@".includes(ch)) {
      tokens.push({ type: "symbol", value: ch, loc });
      i += 1;
      continue;
    }
    throw new Error(`unexpected character ${ch}`);
  }
  tokens.push({ type: "eof", value: "", loc: input.length });
  return tokens;
}

function parseNumber(text: string): number {
  const cleaned = text.replace(/_/g, "");
  if (/^0[xX]/.test(cleaned)) {
    return parseInt(cleaned, 16);
  }
  if (/^0[oO]/.test(cleaned)) {
    return parseInt(cleaned.slice(2), 8);
  }
  if (/^0[bB]/.test(cleaned)) {
    return parseInt(cleaned.slice(2), 2);
  }
  return Number(cleaned);
}

class Parser {
  tokens: Token[];
  index: number;
  incomplete: boolean;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
    this.index = 0;
    this.incomplete = false;
  }

  peek(): Token {
    return this.tokens[this.index];
  }

  peekAhead(offset: number): Token {
    return this.tokens[Math.min(this.index + offset, this.tokens.length - 1)];
  }

  eat(type: ?string, value: ?string): Token {
    const token = this.peek();
    if (type && token.type !== type) {
      throw new Error(`expected ${type}`);
    }
    if (value && token.value !== value) {
      throw new Error(`expected ${value}`);
    }
    this.index += 1;
    return token;
  }

  match(type: string, value: ?string): boolean {
    const token = this.peek();
    if (token.type !== type) {
      return false;
    }
    if (value != null && token.value !== value) {
      return false;
    }
    return true;
  }

  parse(): FoxqlParseResult {
    const ast = this.parseOr();
    if (this.peek().type !== "eof") {
      throw new Error("unexpected trailing input");
    }
    return { ast, incomplete: this.incomplete };
  }

  parseOr(): FoxqlNode {
    let left = this.parseAnd();
    while (this.match("ident", "or")) {
      this.eat("ident", "or");
      left = { type: "logical", op: "or", left, right: this.parseAnd() };
    }
    return left;
  }

  parseAnd(): FoxqlNode {
    let left = this.parseNot();
    while (this.match("ident", "and")) {
      this.eat("ident", "and");
      left = { type: "logical", op: "and", left, right: this.parseNot() };
    }
    return left;
  }

  parseNot(): FoxqlNode {
    if (this.match("ident", "not")) {
      this.eat("ident", "not");
      return { type: "not", expr: this.parseNot() };
    }
    return this.parseComparison();
  }

  parseComparison(): FoxqlNode {
    const left = this.parseAdd();
    const token = this.peek();
    if (token.type === "symbol" && ["==", "!=", "<", "<=", ">", ">="].includes(token.value)) {
      this.eat("symbol");
      return { type: "binary", op: token.value, left, right: this.parseAdd() };
    }
    return left;
  }

  parseAdd(): FoxqlNode {
    let left = this.parseMul();
    while (this.match("symbol", "+") || this.match("symbol", "-")) {
      const op = this.eat("symbol").value;
      left = { type: "binary", op, left, right: this.parseMul() };
    }
    return left;
  }

  parseMul(): FoxqlNode {
    let left = this.parsePow();
    while (this.match("symbol", "*") || this.match("symbol", "/") || this.match("symbol", "%")) {
      const op = this.eat("symbol").value;
      left = { type: "binary", op, left, right: this.parsePow() };
    }
    return left;
  }

  parsePow(): FoxqlNode {
    const left = this.parseUnary();
    if (this.match("symbol", "**")) {
      this.eat("symbol", "**");
      return { type: "binary", op: "**", left, right: this.parsePow() };
    }
    return left;
  }

  parseUnary(): FoxqlNode {
    if (this.match("symbol", "+") || this.match("symbol", "-")) {
      const op = this.eat("symbol").value;
      return { type: "unary", op, expr: this.parseUnary() };
    }
    return this.parsePostfix();
  }

  parsePostfix(): FoxqlNode {
    let expr = this.parsePrimary();
    // Topic selections already consume their own postfix chain. Other
    // primaries can still take method calls such as `[1, 2, 3].length()`.
    while (this.match("symbol", ".")) {
      this.eat("symbol", ".");
      if (this.match("symbol", "@")) {
        this.eat("symbol", "@");
        const name = this.match("ident") ? this.eat("ident").value : "";
        if (name === "") {
          this.incomplete = true;
        }
        const args = this.match("symbol", "(") ? this.parseArgList() : [];
        expr = this.appendCall(expr, name, args, true);
        continue;
      }
      const name = this.parseIdentifierName();
      if (this.match("symbol", "(")) {
        expr = this.appendCall(expr, name, this.parseArgList(), false);
      } else if (expr.type === "call" || expr.type === "unary" || expr.type === "binary") {
        expr = this.appendName(expr, name);
      } else {
        throw new Error("unexpected field access");
      }
    }
    return expr;
  }

  appendCall(expr: FoxqlNode, name: string, args: FoxqlNode[], legacy: boolean): FoxqlNode {
    if (expr.type === "selection") {
      return { ...expr, parts: expr.parts.concat([{ type: "call", name, args, legacy }]) };
    }
    if (args.length === 0) {
      return { type: "call", name, args: [expr] };
    }
    return { type: "call", name, args: [expr].concat(args) };
  }

  appendName(expr: FoxqlNode, name: string): FoxqlNode {
    return { type: "selection", topicName: "", parts: [{ type: "call", name: "", args: [expr], legacy: false }, { type: "name", name }], incomplete: false };
  }

  parsePrimary(): FoxqlNode {
    const token = this.peek();
    if (token.type === "number") {
      this.eat("number");
      return { type: "literal", value: parseNumber(token.value) };
    }
    if (token.type === "dquote") {
      const next = this.peekAhead(1);
      const quotedIdentifier =
        token.value.includes("/") ||
        (next.type === "symbol" && [".", "[", "{", "/"].includes(next.value));
      if (!quotedIdentifier) {
        this.eat("dquote");
        return { type: "literal", value: token.value };
      }
    }
    if (token.type === "string") {
      this.eat("string");
      return { type: "literal", value: token.value };
    }
    if (token.type === "variable") {
      this.eat("variable");
      return { type: "variable", name: token.value, startLoc: token.loc };
    }
    if (token.type === "ident" && token.value.toLowerCase() === "true") {
      this.eat("ident");
      return { type: "literal", value: true };
    }
    if (token.type === "ident" && token.value.toLowerCase() === "false") {
      this.eat("ident");
      return { type: "literal", value: false };
    }
    if (token.type === "ident" && token.value.toLowerCase() === "null") {
      this.eat("ident");
      return { type: "literal", value: null };
    }
    if (token.type === "symbol" && token.value === "(") {
      this.eat("symbol", "(");
      const expr = this.parseOr();
      this.eat("symbol", ")");
      return expr;
    }
    if (token.type === "symbol" && token.value === "[") {
      return this.parseArrayLiteral();
    }
    if (token.type === "ident" && PREFIX_FUNCTIONS.has(token.value) && this.peekAhead(1).value === "(") {
      const name = this.eat("ident").value;
      return { type: "call", name, args: this.parseArgList() };
    }
    if (this.canStartSelection()) {
      return this.parseSelection();
    }
    throw new Error("unexpected token");
  }

  canStartSelection(): boolean {
    const token = this.peek();
    return (
      (token.type === "symbol" && token.value === "/") ||
      token.type === "quoted" ||
      token.type === "dquote" ||
      (token.type === "ident" && token.value.toLowerCase() !== "true" && token.value.toLowerCase() !== "false" && token.value.toLowerCase() !== "null")
    );
  }

  parseSelection(): FoxqlNode {
    const topicName = this.parseTopicName();
    const parts: FoxqlPart[] = [];
    let incomplete = false;
    while (true) {
      if (this.match("symbol", ".")) {
        this.eat("symbol", ".");
        if (this.match("eof") || this.match("symbol", ")") || this.match("symbol", ",") || this.match("symbol", "]")) {
          parts.push({ type: "name", name: "" });
          incomplete = true;
          this.incomplete = true;
          break;
        }
        if (this.match("symbol", "@")) {
          this.eat("symbol", "@");
          const name = this.match("ident") ? this.eat("ident").value : "";
          if (name === "") {
            incomplete = true;
            this.incomplete = true;
          }
          const args = this.match("symbol", "(") ? this.parseArgList() : [];
          parts.push({ type: "call", name, args, legacy: true });
          continue;
        }
        const name = this.parseIdentifierName();
        if (this.match("symbol", "(")) {
          parts.push({ type: "call", name, args: this.parseArgList(), legacy: false });
        } else {
          parts.push({ type: "name", name });
        }
        continue;
      }
      if (this.match("symbol", "[")) {
        parts.push(this.parseSlice());
        continue;
      }
      if (this.match("symbol", "{")) {
        const filter = this.parseFilter();
        parts.push(filter.part);
        if (filter.incomplete) {
          incomplete = true;
          this.incomplete = true;
        }
        continue;
      }
      break;
    }
    return { type: "selection", topicName, parts, incomplete };
  }

  parseTopicName(): string {
    const first = this.peek();
    if (first.type === "quoted" || first.type === "dquote") {
      this.eat(first.type);
      let topic = first.value;
      while (this.match("symbol", "/")) {
        this.eat("symbol", "/");
        topic += `/${this.parseTopicSegment()}`;
      }
      return topic;
    }
    if (first.type === "symbol" && first.value === "/") {
      let topic = "";
      while (this.match("symbol", "/")) {
        this.eat("symbol", "/");
        topic += "/";
        if (this.match("eof") || this.startsPathContinuation()) {
          break;
        }
        topic += this.parseTopicSegment();
      }
      return topic;
    }
    if (first.type === "ident") {
      let topic = this.eat("ident").value;
      while (this.match("symbol", "/")) {
        this.eat("symbol", "/");
        topic += "/";
        if (!this.match("eof") && !this.startsPathContinuation()) {
          topic += this.parseTopicSegment();
        }
      }
      return topic;
    }
    throw new Error("expected topic");
  }

  parseTopicSegment(): string {
    const token = this.peek();
    if (token.type === "ident" || token.type === "number" || token.type === "quoted" || token.type === "dquote") {
      this.eat(token.type);
      return token.value;
    }
    if (token.type === "symbol" && token.value === "-") {
      this.eat("symbol", "-");
      return `-${this.parseTopicSegment()}`;
    }
    throw new Error("expected topic segment");
  }

  startsPathContinuation(): boolean {
    const token = this.peek();
    return (
      token.type === "eof" ||
      (token.type === "symbol" && [".", "[", "{", ")", ",", "]", "+", "*", "%", "==", "!=", "<", "<=", ">", ">=", "**"].includes(token.value)) ||
      (token.type === "ident" && (token.value === "and" || token.value === "or"))
    );
  }

  parseIdentifierName(): string {
    const token = this.peek();
    if (token.type === "ident" || token.type === "quoted" || token.type === "dquote") {
      this.eat(token.type);
      return token.value;
    }
    throw new Error("expected identifier");
  }

  parseSlice(): FoxqlPart {
    this.eat("symbol", "[");
    if (this.match("symbol", "]")) {
      throw new Error("empty index");
    }
    let start: FoxqlBound = null;
    let end: FoxqlBound = null;
    let single = true;
    if (!this.match("symbol", ":")) {
      start = this.parseSliceBound();
    }
    if (this.match("symbol", ":")) {
      this.eat("symbol", ":");
      single = false;
      if (!this.match("symbol", "]")) {
        end = this.parseSliceBound();
      }
    } else {
      end = start;
    }
    this.eat("symbol", "]");
    return { type: "slice", start, end, single };
  }

  parseSliceBound(): FoxqlBound {
    let sign = 1;
    if (this.match("symbol", "-")) {
      this.eat("symbol", "-");
      sign = -1;
    } else if (this.match("symbol", "+")) {
      this.eat("symbol", "+");
    }
    if (this.match("number")) {
      return sign * parseNumber(this.eat("number").value);
    }
    if (this.match("variable")) {
      const token = this.eat("variable");
      if (sign < 0) {
        throw new Error("negative variable index");
      }
      return { variableName: token.value, startLoc: token.loc };
    }
    throw new Error("expected slice bound");
  }

  parseFilter(): {| part: FoxqlPart, incomplete: boolean |} {
    const open = this.eat("symbol", "{");
    const path: string[] = [];
    let repr = "";
    if (!this.match("symbol", "}") && !this.isFilterOp()) {
      path.push(this.parseIdentifierName());
      while (this.match("symbol", ".")) {
        this.eat("symbol", ".");
        path.push(this.parseIdentifierName());
      }
      repr = path.join(".");
    }
    let op = "==";
    let value: ?FoxqlFilterValue;
    let valueLoc = open.loc + 1;
    let incomplete = false;
    if (this.isFilterOp()) {
      const opToken = this.eat("symbol");
      op = opToken.value;
      valueLoc = this.peek().loc;
      repr += op;
      if (this.match("symbol", "}")) {
        incomplete = true;
      } else {
        const parsed = this.parseFilterValue();
        value = parsed.value;
        repr += parsed.repr;
      }
    } else if (path.length > 0 && this.match("symbol", "}")) {
      incomplete = true;
    } else if (path.length === 0 && this.match("symbol", "}")) {
      incomplete = true;
    }
    if (this.match("eof")) {
      incomplete = true;
    } else {
      this.eat("symbol", "}");
    }
    return {
      incomplete,
      part: {
        type: "filter",
        path,
        op,
        value,
        nameLoc: open.loc + 1,
        valueLoc,
        repr,
      },
    };
  }

  isFilterOp(): boolean {
    const token = this.peek();
    return token.type === "symbol" && ["==", "!=", "<", "<=", ">", ">="].includes(token.value);
  }

  parseFilterValue(): {| value: FoxqlFilterValue, repr: string |} {
    if (this.match("symbol", "-") || this.match("number")) {
      let sign = 1;
      let repr = "";
      if (this.match("symbol", "-")) {
        this.eat("symbol", "-");
        sign = -1;
        repr = "-";
      }
      const token = this.eat("number");
      return { value: { kind: "number", value: sign * parseNumber(token.value) }, repr: `${repr}${token.value}` };
    }
    if (this.match("string") || this.match("dquote")) {
      const token = this.eat(this.peek().type);
      const quote = token.type === "dquote" ? '"' : "'";
      return { value: { kind: "string", value: token.value }, repr: `${quote}${token.value}${quote}` };
    }
    if (this.match("variable")) {
      const token = this.eat("variable");
      return {
        value: { kind: "variable", value: { variableName: token.value, startLoc: token.loc } },
        repr: `$${token.value}`,
      };
    }
    if (this.match("ident")) {
      const token = this.eat("ident");
      if (token.value === "true" || token.value === "false") {
        return { value: { kind: "bool", value: token.value === "true" }, repr: token.value };
      }
      if (token.value.toLowerCase() === "null") {
        return { value: { kind: "null" }, repr: token.value };
      }
      return { value: { kind: "enum", value: token.value }, repr: token.value };
    }
    throw new Error("expected filter value");
  }

  parseArgList(): FoxqlNode[] {
    this.eat("symbol", "(");
    const args: FoxqlNode[] = [];
    if (!this.match("symbol", ")")) {
      args.push(this.parseOr());
      while (this.match("symbol", ",")) {
        this.eat("symbol", ",");
        if (this.match("symbol", ")")) {
          break;
        }
        args.push(this.parseOr());
      }
    }
    this.eat("symbol", ")");
    return args;
  }

  parseArrayLiteral(): FoxqlNode {
    this.eat("symbol", "[");
    const items: FoxqlNode[] = [];
    if (!this.match("symbol", "]")) {
      items.push(this.parseOr());
      while (this.match("symbol", ",")) {
        this.eat("symbol", ",");
        if (this.match("symbol", "]")) {
          break;
        }
        items.push(this.parseOr());
      }
    }
    this.eat("symbol", "]");
    return { type: "array", items };
  }
}

export function parseFoxql(input: string): ?FoxqlParseResult {
  if (typeof input !== "string" || input.length === 0) {
    return undefined;
  }
  try {
    return new Parser(tokenize(input)).parse();
  } catch (_) {
    return undefined;
  }
}

export function isTimeSeriesFunction(name: string): boolean {
  return TIME_SERIES_FUNCTIONS.has(name);
}

export function collectFoxqlTopics(node: ?FoxqlNode): string[] {
  const topics = [];
  const visit = (current: ?FoxqlNode) => {
    if (!current) {
      return;
    }
    if (current.type === "selection" && current.topicName) {
      topics.push(current.topicName);
      current.parts.forEach((part) => {
        if (part.type === "call") {
          part.args.forEach(visit);
        }
      });
      return;
    }
    if (current.type === "unary" || current.type === "not") {
      visit(current.expr);
      return;
    }
    if (current.type === "binary" || current.type === "logical") {
      visit(current.left);
      visit(current.right);
      return;
    }
    if (current.type === "call") {
      current.args.forEach(visit);
      return;
    }
    if (current.type === "array") {
      current.items.forEach(visit);
    }
  };
  visit(node);
  return topics;
}

export function firstFoxqlSelection(node: ?FoxqlNode): ?{| topicName: string, parts: FoxqlPart[], incomplete: boolean |} {
  if (!node) {
    return undefined;
  }
  if (node.type === "selection") {
    return node;
  }
  if (node.type === "unary" || node.type === "not") {
    return firstFoxqlSelection(node.expr);
  }
  if (node.type === "binary" || node.type === "logical") {
    return firstFoxqlSelection(node.left) || firstFoxqlSelection(node.right);
  }
  if (node.type === "call") {
    for (const arg of node.args) {
      const found = firstFoxqlSelection(arg);
      if (found) {
        return found;
      }
    }
  }
  if (node.type === "array") {
    for (const item of node.items) {
      const found = firstFoxqlSelection(item);
      if (found) {
        return found;
      }
    }
  }
  return undefined;
}

export function foxqlVariables(node: ?FoxqlNode): Array<{| variableName: string, loc: number |}> {
  const vars = [];
  const visitNode = (current: ?FoxqlNode) => {
    if (!current) {
      return;
    }
    if (current.type === "variable") {
      vars.push({ variableName: current.name, loc: current.startLoc });
      return;
    }
    if (current.type === "selection") {
      current.parts.forEach((part) => {
        if (part.type === "slice") {
          if (part.start && typeof part.start === "object") {
            vars.push({ variableName: part.start.variableName, loc: part.start.startLoc });
          }
          if (part.end && typeof part.end === "object") {
            vars.push({ variableName: part.end.variableName, loc: part.end.startLoc });
          }
        } else if (part.type === "filter" && part.value && part.value.kind === "variable") {
          vars.push({ variableName: part.value.value.variableName, loc: part.value.value.startLoc });
        } else if (part.type === "call") {
          part.args.forEach(visitNode);
        }
      });
      return;
    }
    if (current.type === "unary" || current.type === "not") {
      visitNode(current.expr);
      return;
    }
    if (current.type === "binary" || current.type === "logical") {
      visitNode(current.left);
      visitNode(current.right);
      return;
    }
    if (current.type === "call") {
      current.args.forEach(visitNode);
      return;
    }
    if (current.type === "array") {
      current.items.forEach(visitNode);
    }
  };
  visitNode(node);
  return vars;
}

export function remapFoxqlTopics(node: FoxqlNode, remap: (string) => string): FoxqlNode {
  if (node.type === "selection") {
    return {
      ...node,
      topicName: node.topicName ? remap(node.topicName) : node.topicName,
      parts: node.parts.map((part) =>
        part.type === "call" ? { ...part, args: part.args.map((arg) => remapFoxqlTopics(arg, remap)) } : part
      ),
    };
  }
  if (node.type === "unary" || node.type === "not") {
    return { ...node, expr: remapFoxqlTopics(node.expr, remap) };
  }
  if (node.type === "binary" || node.type === "logical") {
    return { ...node, left: remapFoxqlTopics(node.left, remap), right: remapFoxqlTopics(node.right, remap) };
  }
  if (node.type === "call") {
    return { ...node, args: node.args.map((arg) => remapFoxqlTopics(arg, remap)) };
  }
  if (node.type === "array") {
    return { ...node, items: node.items.map((item) => remapFoxqlTopics(item, remap)) };
  }
  return node;
}
