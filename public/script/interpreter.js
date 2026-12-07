import { EVENTS, isFunction, tokenize } from './language.js';
import { createWorldObjects } from './objects.js';

// ---------------------------------------------------------------------------
// The interpreter the scripting system never had.
//
// `check.js` reads a script the way the language service does and says what is
// certainly wrong. This runs one. It is an AST walker — no eval, no new Function,
// nothing that turns a string into code — over the subset of LSL the viewer
// documents, so a script written on the phone does what its author meant instead
// of only passing the checker.
//
// Nothing here knows about rendering, three.js or the DOM. It affects the world
// through the `world` object handed to it and nowhere else, which is what lets a
// Node test run a whole script against a fake world with no picture at all.
//
// Every limit is enforced rather than hoped for: a statement budget per event and
// a budget per tick across every script, because a runaway script on a phone is
// not a slow frame, it is a dead viewer. A function the language lists but this
// file does not implement stops the script and says so, instead of quietly doing
// nothing and leaving the author to guess.
// ---------------------------------------------------------------------------

const TYPES = new Set(['integer', 'float', 'string', 'key', 'vector', 'rotation', 'list']);
const ASSIGN_OPS = new Set(['=', '+=', '-=', '*=', '/=', '%=']);
const MAX_STATEMENTS = 100000;
const MAX_TICK_STEPS = 200000;
const MAX_DEPTH = 64;

const NULL_KEY = '00000000-0000-0000-0000-000000000000';
const OWNER_KEY = '00000000-0000-0000-0000-000000000001';
const ZERO_VECTOR = { x: 0, y: 0, z: 0 };
const ZERO_ROTATION = { x: 0, y: 0, z: 0, s: 1 };

// The numeric constants a script can name. The permission and changed flags
// nothing here raises resolve to 0 rather than failing a script over a word the
// language lists.
const CONSTANTS = {
  TRUE: 1,
  FALSE: 0,
  NULL_KEY,
  ZERO_VECTOR,
  ZERO_ROTATION,
  PI: Math.PI,
  TWO_PI: Math.PI * 2,
  PI_BY_TWO: Math.PI / 2,
  DEG_TO_RAD: Math.PI / 180,
  RAD_TO_DEG: 180 / Math.PI,
  SQRT2: Math.SQRT2,
  EOF: -1,
  PUBLIC_CHANNEL: 0,
  DEBUG_CHANNEL: 2147483647,
  AGENT: 1,
  ACTIVE: 2,
  PASSIVE: 4,
  SCRIPTED: 8,
  CHANGED_OWNER: 128,
  CHANGED_LINK: 32,
  CHANGED_SCALE: 8,
  CHANGED_COLOR: 4,
  CHANGED_INVENTORY: 1,
  CHANGED_POSITION: 2,
  CHANGED_SHAPE: 16,
  STATUS_PHYSICS: 2,
  STATUS_ROTATE_X: 4,
  STATUS_ROTATE_Y: 8,
  STATUS_ROTATE_Z: 16,
  PERMISSION_DEBIT: 2,
  PERMISSION_TAKE_CONTROLS: 4,
  PERMISSION_TRIGGER_ANIMATION: 16,
  PERMISSION_ATTACH: 32,
  PERMISSION_CHANGE_LINKS: 128,
  PERMISSION_TRACK_CAMERA: 1024,
};

class Signal {
  constructor(kind, extra = {}) {
    this.kind = kind;
    Object.assign(this, extra);
  }
}

class ScriptError extends Error {}
class ParseHalt extends Error {}

// --- values ---------------------------------------------------------------

const isVectorValue = (v) => !!v && typeof v === 'object' && !Array.isArray(v) && typeof v.x === 'number' && !('s' in v);
const isRotationValue = (v) => !!v && typeof v === 'object' && !Array.isArray(v) && typeof v.x === 'number' && 's' in v;

const component = (value) => (Number.isFinite(value) ? value.toFixed(6) : '0.000000');

function numberText(value) {
  if (!Number.isFinite(value)) return '0';
  return Number.isInteger(value) ? String(value) : value.toFixed(6);
}

function toStr(value) {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return numberText(value);
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (isRotationValue(value)) {
    return `<${component(value.x)}, ${component(value.y)}, ${component(value.z)}, ${component(value.s)}>`;
  }
  if (isVectorValue(value)) return `<${component(value.x)}, ${component(value.y)}, ${component(value.z)}>`;
  if (Array.isArray(value)) return value.map(toStr).join('');
  if (value == null) return '';
  return String(value);
}

function toInt(value) {
  if (typeof value === 'number') return Math.trunc(value) | 0;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    const n = /^0x[0-9a-f]+$/i.test(trimmed) ? parseInt(trimmed, 16) : parseInt(trimmed, 10);
    return Number.isFinite(n) ? n | 0 : 0;
  }
  return 0;
}

function toFloat(value) {
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'string') {
    const n = parseFloat(value);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

function numbersIn(text) {
  return (text.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) || []).map(Number).filter(Number.isFinite);
}

function toVector(value) {
  if (isVectorValue(value) || isRotationValue(value)) return { x: value.x, y: value.y, z: value.z };
  if (typeof value === 'string') {
    const [x = 0, y = 0, z = 0] = numbersIn(value);
    return { x, y, z };
  }
  if (Array.isArray(value)) {
    const [x = 0, y = 0, z = 0] = value.map(toFloat);
    return { x, y, z };
  }
  return { ...ZERO_VECTOR };
}

function toRotation(value) {
  if (isRotationValue(value)) return { x: value.x, y: value.y, z: value.z, s: value.s };
  if (isVectorValue(value)) return { x: value.x, y: value.y, z: value.z, s: 0 };
  if (typeof value === 'string') {
    const [x = 0, y = 0, z = 0, s = 1] = numbersIn(value);
    return { x, y, z, s };
  }
  return { ...ZERO_ROTATION };
}

function toList(value) {
  return Array.isArray(value) ? [...value] : [value];
}

function convert(type, value) {
  switch (type) {
    case 'integer':
      return toInt(value);
    case 'float':
      return toFloat(value);
    case 'string':
    case 'key':
      return toStr(value);
    case 'vector':
      return toVector(value);
    case 'rotation':
      return toRotation(value);
    case 'list':
      return toList(value);
    default:
      return value;
  }
}

function defaultValue(type) {
  switch (type) {
    case 'integer':
      return 0;
    case 'float':
      return 0;
    case 'string':
      return '';
    case 'key':
      return NULL_KEY;
    case 'vector':
      return { ...ZERO_VECTOR };
    case 'rotation':
      return { ...ZERO_ROTATION };
    case 'list':
      return [];
    default:
      return undefined;
  }
}

const truthy = (value) => (typeof value === 'string' ? value.length > 0 : toInt(value) !== 0);

function equal(a, b) {
  if (typeof a === 'string' || typeof b === 'string') return toStr(a) === toStr(b);
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, i) => equal(item, b[i]));
  }
  if (isRotationValue(a) && isRotationValue(b)) {
    return a.x === b.x && a.y === b.y && a.z === b.z && a.s === b.s;
  }
  if (isVectorValue(a) && isVectorValue(b)) return a.x === b.x && a.y === b.y && a.z === b.z;
  return toFloat(a) === toFloat(b);
}

// --- the arithmetic the language expects -----------------------------------

function rotMultiply(a, b) {
  return {
    x: a.s * b.x + a.x * b.s + a.y * b.z - a.z * b.y,
    y: a.s * b.y - a.x * b.z + a.y * b.s + a.z * b.x,
    z: a.s * b.z + a.x * b.y - a.y * b.x + a.z * b.s,
    s: a.s * b.s - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

function rotRotate(rot, v) {
  const tx = 2 * (rot.y * v.z - rot.z * v.y);
  const ty = 2 * (rot.z * v.x - rot.x * v.z);
  const tz = 2 * (rot.x * v.y - rot.y * v.x);
  return {
    x: v.x + rot.s * tx + (rot.y * tz - rot.z * ty),
    y: v.y + rot.s * ty + (rot.z * tx - rot.x * tz),
    z: v.z + rot.s * tz + (rot.x * ty - rot.y * tx),
  };
}

function eulerToRot(euler) {
  const qx = { x: Math.sin(euler.x / 2), y: 0, z: 0, s: Math.cos(euler.x / 2) };
  const qy = { x: 0, y: Math.sin(euler.y / 2), z: 0, s: Math.cos(euler.y / 2) };
  const qz = { x: 0, y: 0, z: Math.sin(euler.z / 2), s: Math.cos(euler.z / 2) };
  // LSL turns x, then y, then z, so z is the last multiplication on the left.
  return rotMultiply(rotMultiply(qz, qy), qx);
}

function rotToEuler(rot) {
  const sinX = 2 * (rot.s * rot.x + rot.y * rot.z);
  const cosX = 1 - 2 * (rot.x * rot.x + rot.y * rot.y);
  const sinY = 2 * (rot.s * rot.y - rot.z * rot.x);
  const sinZ = 2 * (rot.s * rot.z + rot.x * rot.y);
  const cosZ = 1 - 2 * (rot.y * rot.y + rot.z * rot.z);
  return {
    x: Math.atan2(sinX, cosX),
    y: Math.asin(Math.max(-1, Math.min(1, sinY))),
    z: Math.atan2(sinZ, cosZ),
  };
}

function add(a, b) {
  if (Array.isArray(a)) return [...a, ...(Array.isArray(b) ? b : [b])];
  if (Array.isArray(b)) return [a, ...b];
  if (isRotationValue(a) && isRotationValue(b)) return rotMultiply(a, b);
  if (isVectorValue(a) && isVectorValue(b)) return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
  if (typeof a === 'string' || typeof b === 'string') return toStr(a) + toStr(b);
  if (typeof a === 'object' || typeof b === 'object') throw new ScriptError('cannot add a vector and a number');
  return toFloat(a) + toFloat(b);
}

function subtract(a, b) {
  if (isVectorValue(a) && isVectorValue(b)) return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
  if (typeof a === 'object' || typeof b === 'object') throw new ScriptError('cannot subtract that');
  return toFloat(a) - toFloat(b);
}

function multiply(a, b) {
  if (isRotationValue(a) && isRotationValue(b)) return rotMultiply(a, b);
  if (isRotationValue(a) && isVectorValue(b)) return rotRotate(a, b);
  if (isVectorValue(a) && typeof b !== 'object') {
    const scale = toFloat(b);
    return { x: a.x * scale, y: a.y * scale, z: a.z * scale };
  }
  if (typeof a !== 'object' && isVectorValue(b)) {
    const scale = toFloat(a);
    return { x: b.x * scale, y: b.y * scale, z: b.z * scale };
  }
  if (Array.isArray(a) || Array.isArray(b)) throw new ScriptError('a list cannot be multiplied');
  return toFloat(a) * toFloat(b);
}

function applyBinary(op, a, b) {
  switch (op) {
      case '+':
        return add(a, b);
      case '-':
        return subtract(a, b);
      case '*':
        return multiply(a, b);
      case '/': {
        const divisor = toFloat(b);
        if (divisor === 0) throw new ScriptError('division by zero');
        return toFloat(a) / divisor;
      }
      case '%': {
        const divisor = toInt(b);
        if (divisor === 0) throw new ScriptError('division by zero');
        return toInt(a) % divisor;
      }
      case '==':
        return equal(a, b) ? 1 : 0;
      case '!=':
        return equal(a, b) ? 0 : 1;
      case '<':
      case '<=':
      case '>':
      case '>=': {
        if (typeof a === 'string' || typeof b === 'string') {
          const left = toStr(a);
          const right = toStr(b);
          if (op === '<') return left < right ? 1 : 0;
          if (op === '<=') return left <= right ? 1 : 0;
          if (op === '>') return left > right ? 1 : 0;
          return left >= right ? 1 : 0;
        }
        const left = toFloat(a);
        const right = toFloat(b);
        if (op === '<') return left < right ? 1 : 0;
        if (op === '<=') return left <= right ? 1 : 0;
        if (op === '>') return left > right ? 1 : 0;
        return left >= right ? 1 : 0;
      }
      case '&&':
        return truthy(a) && truthy(b) ? 1 : 0;
      case '||':
        return truthy(a) || truthy(b) ? 1 : 0;
      case '&':
        return toInt(a) & toInt(b);
      case '|':
        return toInt(a) | toInt(b);
      case '^':
        return toInt(a) ^ toInt(b);
      case '<<':
        return toInt(a) << toInt(b);
      case '>>':
        return toInt(a) >> toInt(b);
      default:
        throw new ScriptError(`unknown operator ${op}`);
  }
}

// A key has to look like a key even when it was made from a prim id, so one is
// derived from the id rather than invented per session: a script that stores its
// own key in a list reads the same value after a reload.
function pseudoKey(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  const block = (seed) => {
    let value = seed;
    let out = '';
    for (let i = 0; i < 8; i++) {
      value = Math.imul(value ^ (value >>> 13), 1274126177);
      out += ((value >>> 28) & 0xf).toString(16);
    }
    return out;
  };
  const a = block(h);
  const b = block(h ^ 0x9e3779b9);
  const c = block(h ^ 0x85ebca6b);
  const d = block(h ^ 0xc2b2ae35);
  return `${a}-${b.slice(0, 4)}-${b.slice(4)}-${c.slice(0, 4)}-${c.slice(4)}${d.slice(0, 4)}`;
}

// --- reading the source ----------------------------------------------------

const BINARY_LEVELS = [
  ['||'],
  ['&&'],
  ['|'],
  ['^'],
  ['&'],
  ['==', '!='],
  ['<', '<=', '>', '>='],
  ['<<', '>>'],
  ['+', '-'],
  ['*', '/', '%'],
];

function parseNumberText(text) {
  return /^0x[0-9a-f]+$/i.test(text) ? parseInt(text, 16) | 0 : Number(text);
}

function unescapeString(text) {
  return text.slice(1, -1).replace(/\\(.)/g, (match, ch) => {
    if (ch === 'n') return '\n';
    if (ch === 't') return '\t';
    if (ch === 'r') return '\r';
    return ch;
  });
}

// `tokenize` is the highlighter's, so the interpreter and the editor read the
// same words. Its whitespace and comments are dropped here and its categories
// are narrowed to the four the grammar needs.
function lex(source) {
  const out = [];
  for (const token of tokenize(source || '')) {
    if (token.type === 'space' || token.type === 'comment') continue;
    const at = { line: token.line, column: token.column };
    if (token.type === 'string') out.push({ t: 'str', v: unescapeString(token.text), ...at });
    else if (token.type === 'number') out.push({ t: 'num', v: parseNumberText(token.text), ...at });
    else if (token.type === 'keyword') out.push({ t: 'kw', v: token.text, ...at });
    else if (token.type === 'const') out.push({ t: 'const', v: token.text, ...at });
    else if (token.type === 'ident' || token.type === 'event') out.push({ t: 'id', v: token.text, ...at });
    else if (token.type === 'fn') out.push({ t: 'id', v: token.text, builtin: true, ...at });
    else if (token.type === 'op') out.push({ t: 'op', v: token.text, ...at });
    else out.push({ t: 'punct', v: token.text, ...at });
  }
  const last = out[out.length - 1];
  out.push({ t: 'eof', v: '', line: last ? last.line : 1, column: last ? last.column : 1 });
  return out;
}

function createParser(tokens, errors) {
  let index = 0;

  const peek = (offset = 0) => tokens[Math.min(tokens.length - 1, index + offset)];
  const done = () => peek().t === 'eof';
  const advance = () => tokens[Math.min(tokens.length - 1, index++)];
  const is = (type, value) => {
    const token = peek();
    return token.t === type && (value === undefined || token.v === value);
  };
  const isPunct = (value) => is('punct', value);
  const isKw = (value) => is('kw', value);
  const isOp = (value) => is('op', value);
  const isType = (token) => token.t === 'kw' && TYPES.has(token.v);

  function error(message, token = peek()) {
    errors.push({ severity: 'error', line: token.line, column: token.column, message });
    throw new ParseHalt();
  }

  function expect(type, value) {
    if (!is(type, value)) {
      const token = peek();
      error(`Expected "${value ?? type}" but found "${token.v || 'end of script'}".`, token);
    }
    return advance();
  }

  function parseParams() {
    expect('punct', '(');
    const params = [];
    if (!isPunct(')')) {
      for (;;) {
        if (!isType(peek())) error('Expected a parameter type.', peek());
        const type = advance().v;
        const name = expect('id').v;
        params.push({ type, name });
        if (isPunct(',')) {
          advance();
          continue;
        }
        break;
      }
    }
    expect('punct', ')');
    return params;
  }

  function parseBlock() {
    expect('punct', '{');
    const body = [];
    while (!isPunct('}') && !done()) body.push(parseStatement());
    expect('punct', '}');
    return body;
  }

  function parseDeclRest(type, firstName) {
    const items = [];
    let nameToken = firstName;
    for (;;) {
      let init = null;
      if (isOp('=')) {
        advance();
        init = parseExpression();
      }
      items.push({ name: nameToken.v, init });
      if (isPunct(',')) {
        advance();
        nameToken = expect('id');
        continue;
      }
      break;
    }
    expect('punct', ';');
    return { k: 'decl', type, items };
  }

  function parseDecl() {
    const typeToken = advance();
    return parseDeclRest(typeToken.v, expect('id'));
  }

  function parseParenExpression() {
    expect('punct', '(');
    const expr = parseExpression();
    expect('punct', ')');
    return expr;
  }

  function parseExprStatement() {
    const expr = parseExpression();
    expect('punct', ';');
    return { k: 'expr', expr };
  }

  function parseStatement() {
    if (isPunct('{')) return { k: 'block', body: parseBlock() };
    if (isPunct('@')) {
      advance();
      const name = expect('id').v;
      expect('punct', ';');
      return { k: 'label', name };
    }
    if (isKw('if')) {
      advance();
      const cond = parseParenExpression();
      const then = parseStatement();
      let otherwise = null;
      if (isKw('else')) {
        advance();
        otherwise = parseStatement();
      }
      return { k: 'if', cond, then, otherwise };
    }
    if (isKw('while')) {
      advance();
      const cond = parseParenExpression();
      return { k: 'while', cond, body: parseStatement() };
    }
    if (isKw('do')) {
      advance();
      const body = parseStatement();
      expect('kw', 'while');
      const cond = parseParenExpression();
      expect('punct', ';');
      return { k: 'do', body, cond };
    }
    if (isKw('for')) {
      advance();
      expect('punct', '(');
      let init = null;
      if (isPunct(';')) advance();
      else init = isType(peek()) ? parseDecl() : parseExprStatement();
      let cond = null;
      if (!isPunct(';')) cond = parseExpression();
      expect('punct', ';');
      let step = null;
      if (!isPunct(')')) step = parseExpression();
      expect('punct', ')');
      return { k: 'for', init, cond, step, body: parseStatement() };
    }
    if (isKw('return')) {
      advance();
      if (isPunct(';')) {
        advance();
        return { k: 'return', value: null };
      }
      const value = parseExpression();
      expect('punct', ';');
      return { k: 'return', value };
    }
    if (isKw('jump')) {
      advance();
      const name = expect('id').v;
      expect('punct', ';');
      return { k: 'jump', name };
    }
    if (isKw('state')) {
      advance();
      const name = expect('id').v;
      expect('punct', ';');
      return { k: 'state', name };
    }
    if (isType(peek())) return parseDecl();
    return parseExprStatement();
  }

  function parseArguments() {
    expect('punct', '(');
    const args = [];
    if (!isPunct(')')) {
      for (;;) {
        args.push(parseExpression());
        if (isPunct(',')) {
          advance();
          continue;
        }
        break;
      }
    }
    expect('punct', ')');
    return args;
  }

  function parsePrimary() {
    const token = peek();
    if (token.t === 'num') {
      advance();
      return { k: 'num', value: token.v };
    }
    if (token.t === 'str') {
      advance();
      return { k: 'str', value: token.v };
    }
    if (token.t === 'const') {
      advance();
      return { k: 'const', name: token.v };
    }
    if (token.t === 'id') {
      advance();
      return { k: 'var', name: token.v, at: token };
    }
    // `(integer)x` is a cast, not a bracketed expression: inside the brackets is
    // a type word, which can never be a value.
    if (isPunct('(') && isType(peek(1))) {
      advance();
      const type = advance().v;
      expect('punct', ')');
      return { k: 'cast', type, value: parseUnary() };
    }
    if (isPunct('(')) {
      advance();
      const expr = parseExpression();
      expect('punct', ')');
      return expr;
    }
    if (isPunct('[')) {
      advance();
      const items = [];
      if (!isPunct(']')) {
        for (;;) {
          items.push(parseExpression());
          if (isPunct(',')) {
            advance();
            continue;
          }
          break;
        }
      }
      expect('punct', ']');
      return { k: 'list', items };
    }
    // A literal starts with `<` in a value position; anywhere else that
    // character is the comparison, which the binary parser has already taken.
    if (isOp('<')) {
      advance();
      // Components are arithmetic only: a comparison here would eat the `>` that
      // closes the literal, which is exactly what `<10, 20, 30>` is made of.
      const parts = [parseBinary(7)];
      while (isPunct(',')) {
        advance();
        parts.push(parseBinary(7));
      }
      expect('op', '>');
      if (parts.length === 4) return { k: 'rot', parts };
      if (parts.length === 3) return { k: 'vec', parts };
      error('A vector has 3 parts and a rotation 4.', token);
    }
    error(`Expected a value but found "${token.v || 'end of script'}".`, token);
  }

  function parsePostfix() {
    let node = parsePrimary();
    for (;;) {
      if (isPunct('(')) {
        if (node.k !== 'var') error('Only a named function can be called.', peek());
        if (node.name.startsWith('ll') && !isFunction(node.name)) {
          error(`Function "${node.name}" is not defined.`, node.at);
        }
        node = { k: 'call', name: node.name, args: parseArguments(), at: node.at };
        continue;
      }
      if (isPunct('[')) {
        advance();
        const indexExpr = parseExpression();
        expect('punct', ']');
        node = { k: 'index', target: node, index: indexExpr };
        continue;
      }
      if (isPunct('.')) {
        advance();
        node = { k: 'member', target: node, name: expect('id').v };
        continue;
      }
      if (isOp('++') || isOp('--')) {
        node = { k: 'post', op: advance().v, target: node };
        continue;
      }
      break;
    }
    return node;
  }

  function parseUnary() {
    if (isOp('!') || isOp('-') || isOp('+') || isOp('~')) {
      return { k: 'unary', op: advance().v, value: parseUnary() };
    }
    if (isOp('++') || isOp('--')) {
      return { k: 'pre', op: advance().v, target: parseUnary() };
    }
    return parsePostfix();
  }

  function parseBinary(level) {
    if (level >= BINARY_LEVELS.length) return parseUnary();
    let left = parseBinary(level + 1);
    while (is('op') && BINARY_LEVELS[level].includes(peek().v)) {
      const op = advance().v;
      left = { k: 'binary', op, left, right: parseBinary(level + 1) };
    }
    return left;
  }

  function parseAssignment() {
    const left = parseBinary(0);
    if (is('op') && ASSIGN_OPS.has(peek().v)) {
      return { k: 'assign', op: advance().v, target: left, value: parseAssignment() };
    }
    return left;
  }

  function parseExpression() {
    return parseAssignment();
  }

  // --- the program ---------------------------------------------------------

  function parseProgram() {
    const program = { states: new Map(), functions: new Map(), globals: [] };
    while (!done()) {
      if (isKw('default')) {
        advance();
        const state = parseState();
        program.states.set('default', state);
        program.globals.push(...state.globals);
        continue;
      }
      if (isKw('state')) {
        advance();
        const name = expect('id').v;
        const state = parseState();
        program.states.set(name, state);
        program.globals.push(...state.globals);
        continue;
      }
      parseTopItem(program.functions, program.globals, null);
    }
    if (!program.states.size) error('No "default" state: an LSL script needs one to compile.', tokens[0]);
    return program;
  }

  function parseState() {
    const state = { events: new Map(), functions: new Map(), globals: [] };
    expect('punct', '{');
    while (!isPunct('}') && !done()) parseTopItem(state.functions, state.globals, state);
    expect('punct', '}');
    return state;
  }

  function parseTopItem(functions, globals, state) {
    // Inside a state an event handler is a bare name and a parameter list —
    // `touch_start(integer n)` — with no return type in front of it. Everything
    // else at that level is a declaration or a function.
    const head = peek();
    const after = peek(1);
    if (state && head.t === 'id' && EVENTS.includes(head.v) && after.t === 'punct' && after.v === '(') {
      advance();
      const params = parseParams();
      const body = parseBlock();
      if (state.events.has(head.v)) error(`"${head.v}" is already handled in this state.`, head);
      state.events.set(head.v, { name: head.v, params, body });
      return;
    }

    const token = peek();
    if (token.t === 'id' && !isType(token) && peek(1).t === 'punct' && peek(1).v === '(') {
      // A function written without a return type is a function that returns
      // nothing; LSL spells that `void`, and this accepts both rather than
      // failing a script over a word that was never in the language.
      advance();
      const params = parseParams();
      const body = parseBlock();
      functions.set(token.v, { name: token.v, params, body, returns: 'void' });
      return;
    }
    const isVoid = token.t === 'id' && token.v === 'void';
    if (!isType(token) && !isVoid) {
      error(`Expected a declaration, a function or an event but found "${token.v}".`, token);
    }
    advance();
    const nameToken = expect('id');
    if (isPunct('(')) {
      const params = parseParams();
      const body = parseBlock();
      if (state && EVENTS.includes(nameToken.v)) {
        if (state.events.has(nameToken.v)) error(`"${nameToken.v}" is already handled in this state.`, nameToken);
        state.events.set(nameToken.v, { name: nameToken.v, params, body });
      } else {
        functions.set(nameToken.v, { name: nameToken.v, params, body, returns: token.v });
      }
      return;
    }
    globals.push(parseDeclRest(token.v, nameToken));
  }

  return { parseProgram };
}

function compile(source, errors) {
  const tokens = lex(source);
  const parser = createParser(tokens, errors);
  try {
    return parser.parseProgram();
  } catch (err) {
    if (err instanceof ParseHalt) return null;
    throw err;
  }
}

// --- scopes ---------------------------------------------------------------

function createScope(parent = null) {
  return { vars: new Map(), types: new Map(), parent };
}

function findScope(scope, name) {
  for (let s = scope; s; s = s.parent) if (s.vars.has(name)) return s;
  return null;
}

function labelsOf(statements) {
  if (!statements.__labels) {
    const map = new Map();
    statements.forEach((node, i) => {
      if (node.k === 'label') map.set(node.name, i);
    });
    statements.__labels = map;
  }
  return statements.__labels;
}

function normalIndex(list, index) {
  const at = toInt(index);
  const resolved = at < 0 ? list.length + at : at;
  return Math.max(0, Math.min(list.length - 1, resolved));
}

function compareValues(a, b) {
  if (typeof a === 'string' || typeof b === 'string') return toStr(a).localeCompare(toStr(b));
  return toFloat(a) - toFloat(b);
}

// --- the interpreter ------------------------------------------------------

export function createInterpreter({ objects = createWorldObjects(), world = null, onSay = null, now = () => Date.now() } = {}) {
  const scripts = new Map();

  function call(method, ...args) {
    const fn = world && world[method];
    if (typeof fn !== 'function') return undefined;
    try {
      return fn(...args);
    } catch (err) {
      console.warn(`[script] world.${method} failed`, err);
      return undefined;
    }
  }

  const recordOf = (script) => objects.get(script.id);

  function emit(script, channel, text) {
    if (world && typeof world.emit === 'function') {
      call('emit', script.id, channel, text);
      return;
    }
    onSay?.({ id: script.id, channel, text });
  }

  // One table for the interpreter's life: a native rebuilt per call would also
  // rebuild the closure over the world on every statement.
  const natives = createNatives({ emit, call, record: recordOf, now });

  function charge(ctx) {
    ctx.budget.steps++;
    if (ctx.budget.steps > ctx.budget.limit) {
      throw new ScriptError('script ran too long and was stopped');
    }
  }

  // --- expressions --------------------------------------------------------

  function evaluate(node, ctx) {
    switch (node.k) {
      case 'num':
      case 'str':
        return node.value;
      case 'const':
        return CONSTANTS[node.name] ?? 0;
      case 'var': {
        const scope = findScope(ctx.scope, node.name);
        if (!scope) throw new ScriptError(`"${node.name}" is not declared`);
        return scope.vars.get(node.name);
      }
      case 'list':
        return node.items.map((item) => evaluate(item, ctx));
      case 'vec': {
        const [x, y, z] = node.parts.map((part) => toFloat(evaluate(part, ctx)));
        return { x, y, z };
      }
      case 'rot': {
        const [x, y, z, s] = node.parts.map((part) => toFloat(evaluate(part, ctx)));
        return { x, y, z, s };
      }
      case 'unary': {
        const value = evaluate(node.value, ctx);
        if (node.op === '!') return truthy(value) ? 0 : 1;
        if (node.op === '-') return typeof value === 'string' ? -toFloat(value) : -value;
        if (node.op === '+') return typeof value === 'string' ? toFloat(value) : value;
        return ~toInt(value);
      }
      case 'binary':
        return applyBinary(node.op, evaluate(node.left, ctx), evaluate(node.right, ctx));
      case 'assign': {
        const value = node.op === '=' ? evaluate(node.value, ctx) : applyBinary(node.op.slice(0, -1), evaluate(node.target, ctx), evaluate(node.value, ctx));
        return assignTo(node.target, value, ctx);
      }
      case 'pre': {
        const next = toFloat(evaluate(node.target, ctx)) + (node.op === '++' ? 1 : -1);
        assignTo(node.target, next, ctx);
        return next;
      }
      case 'post': {
        const current = toFloat(evaluate(node.target, ctx));
        assignTo(node.target, current + (node.op === '++' ? 1 : -1), ctx);
        return current;
      }
      case 'index': {
        const target = evaluate(node.target, ctx);
        const at = toInt(evaluate(node.index, ctx));
        if (Array.isArray(target)) {
          const index = at < 0 ? target.length + at : at;
          return index >= 0 && index < target.length ? target[index] : undefined;
        }
        if (typeof target === 'string') {
          const index = at < 0 ? target.length + at : at;
          return index >= 0 && index < target.length ? target[index] : '';
        }
        throw new ScriptError('only a list or a string can be indexed');
      }
      case 'member': {
        const target = evaluate(node.target, ctx);
        if (!target || typeof target !== 'object' || !(node.name in target)) {
          throw new ScriptError(`"${node.name}" is not a component of that value`);
        }
        return target[node.name];
      }
      case 'cast':
        return convert(node.type, evaluate(node.value, ctx));
      case 'call':
        return callFunction(node, ctx);
      default:
        throw new ScriptError(`cannot evaluate ${node.k}`);
    }
  }

  function assignTo(target, value, ctx) {
    if (target.k === 'var') {
      const scope = findScope(ctx.scope, target.name);
      if (!scope) throw new ScriptError(`"${target.name}" is not declared`);
      const converted = convert(scope.types.get(target.name) ?? 'float', value);
      scope.vars.set(target.name, converted);
      return converted;
    }
    if (target.k === 'index') {
      const list = evaluate(target.target, ctx);
      const at = toInt(evaluate(target.index, ctx));
      if (!Array.isArray(list)) throw new ScriptError('only a list can be indexed for writing');
      const index = at < 0 ? list.length + at : at;
      if (index < 0) throw new ScriptError('list index out of range');
      list[index] = value;
      return value;
    }
    if (target.k === 'member') {
      const holder = evaluate(target.target, ctx);
      if (!holder || typeof holder !== 'object') throw new ScriptError('that value has no components');
      holder[target.name] = toFloat(value);
      return holder[target.name];
    }
    throw new ScriptError('that is not something a value can be assigned to');
  }

  // --- statements ---------------------------------------------------------

  function execBlock(statements, ctx) {
    const labels = labelsOf(statements);
    let pc = 0;
    while (pc < statements.length) {
      const node = statements[pc];
      if (node.k === 'label') {
        pc++;
        continue;
      }
      try {
        execStatement(node, ctx);
        pc++;
      } catch (err) {
        if (err instanceof Signal && err.kind === 'jump' && labels.has(err.name)) {
          pc = labels.get(err.name) + 1;
          continue;
        }
        throw err;
      }
    }
  }

  function execStatement(node, ctx) {
    charge(ctx);
    switch (node.k) {
      case 'block':
        execBlock(node.body, { ...ctx, scope: createScope(ctx.scope) });
        return;
      case 'decl':
        for (const item of node.items) {
          ctx.scope.vars.set(item.name, item.init ? convert(node.type, evaluate(item.init, ctx)) : defaultValue(node.type));
          ctx.scope.types.set(item.name, node.type);
        }
        return;
      case 'expr':
        evaluate(node.expr, ctx);
        return;
      case 'if':
        if (truthy(evaluate(node.cond, ctx))) execStatement(node.then, { ...ctx, scope: createScope(ctx.scope) });
        else if (node.otherwise) execStatement(node.otherwise, { ...ctx, scope: createScope(ctx.scope) });
        return;
      case 'while':
        while (truthy(evaluate(node.cond, ctx))) {
          execStatement(node.body, { ...ctx, scope: createScope(ctx.scope) });
          charge(ctx);
        }
        return;
      case 'do':
        do {
          execStatement(node.body, { ...ctx, scope: createScope(ctx.scope) });
          charge(ctx);
        } while (truthy(evaluate(node.cond, ctx)));
        return;
      case 'for': {
        const inner = { ...ctx, scope: createScope(ctx.scope) };
        if (node.init) {
          if (node.init.k === 'decl') execStatement(node.init, inner);
          else evaluate(node.init.expr, inner);
        }
        for (;;) {
          if (node.cond && !truthy(evaluate(node.cond, inner))) break;
          execStatement(node.body, inner);
          if (node.step) evaluate(node.step, inner);
          charge(ctx);
        }
        return;
      }
      case 'return':
        throw new Signal('return', { value: node.value ? evaluate(node.value, ctx) : undefined });
      case 'jump':
        throw new Signal('jump', { name: node.name });
      case 'state':
        throw new Signal('state', { name: node.name });
      case 'label':
        return;
      default:
        throw new ScriptError(`cannot run ${node.k}`);
    }
  }

  // --- calls --------------------------------------------------------------

  function callFunction(node, ctx) {
    const args = node.args.map((arg) => evaluate(arg, ctx));
    if (node.name.startsWith('ll')) {
      const native = natives[node.name];
      if (!native) throw new ScriptError(`${node.name} is not available in this viewer`);
      return native(ctx.script, args);
    }
    const fn = ctx.state?.functions.get(node.name) || ctx.script.program.functions.get(node.name);
    if (!fn) throw new ScriptError(`function "${node.name}" is not defined`);
    if (ctx.depth >= MAX_DEPTH) throw new ScriptError('too many nested calls');
    const scope = createScope(ctx.script.globalScope);
    fn.params.forEach((param, i) => {
      scope.vars.set(param.name, convert(param.type, args[i]));
      scope.types.set(param.name, param.type);
    });
    try {
      execBlock(fn.body, { ...ctx, scope, depth: ctx.depth + 1 });
    } catch (err) {
      if (err instanceof Signal && err.kind === 'return') return convert(fn.returns, err.value);
      throw err;
    }
    return defaultValue(fn.returns);
  }

  // --- events -------------------------------------------------------------

  function runEvent(script, eventName, args, budget, depth = 0) {
    if (!script.running || !script.program) return;
    const state = script.program.states.get(script.state);
    const handler = state?.events.get(eventName);
    if (!handler) return;
    const scope = createScope(script.globalScope);
    handler.params.forEach((param, i) => {
      scope.vars.set(param.name, convert(param.type, args[i]));
      scope.types.set(param.name, param.type);
    });
    const ctx = { script, state, scope, detected: script.detected, budget, depth };
    try {
      execBlock(handler.body, ctx);
    } catch (err) {
      if (err instanceof Signal) handleSignal(script, err, budget, depth);
      else if (err instanceof ScriptError) stopWithError(script, err.message);
      else stopWithError(script, `runtime error: ${err?.message ?? err}`);
    }
  }

  function handleSignal(script, signal, budget, depth) {
    if (signal.kind === 'state') return changeState(script, signal.name, budget, depth + 1);
    if (signal.kind === 'reset') return resetScript(script, budget);
    if (signal.kind === 'die') {
      script.running = false;
      script.dead = true;
      script.timer = 0;
      script.listeners.length = 0;
      call('die', script.id);
      return;
    }
    if (signal.kind === 'jump') stopWithError(script, `jump to unknown label "${signal.name}"`);
  }

  function changeState(script, name, budget, depth = 0) {
    if (!script.program.states.has(name)) {
      stopWithError(script, `state "${name}" does not exist`);
      return;
    }
    if (depth > 8) {
      stopWithError(script, 'too many state changes in one event');
      return;
    }
    runEvent(script, 'state_exit', [], budget, depth);
    script.state = name;
    runEvent(script, 'state_entry', [], budget, depth + 1);
  }

  function stopWithError(script, message) {
    script.error = message;
    script.running = false;
    script.timer = 0;
    script.listeners.length = 0;
    console.warn(`[script] ${script.id}: ${message}`);
  }

  function resetScript(script, budget = { steps: 0, limit: MAX_STATEMENTS }, rezzed = false) {
    script.globals.clear();
    script.state = 'default';
    script.timer = 0;
    script.clock = 0;
    script.listeners.length = 0;
    script.startedAt = now();
    script.lastReset = now();
    script.error = null;
    script.dead = false;
    script.running = true;
    script.globalScope.types.clear();
    const ctx = { script, state: null, scope: script.globalScope, detected: [], budget, depth: 0 };
    try {
      for (const decl of script.program.globals) execStatement(decl, ctx);
    } catch (err) {
      stopWithError(script, err instanceof ScriptError ? err.message : `runtime error: ${err?.message ?? err}`);
      return;
    }
    // A rezzed object runs on_rez before its first state_entry; a reset does not.
    if (rezzed) runEvent(script, 'on_rez', [0], budget);
    runEvent(script, 'state_entry', [], budget);
  }

  function ensure(id) {
    let script = scripts.get(id);
    if (!script) {
      script = {
        id,
        key: pseudoKey(id),
        source: '',
        // The globals map is the root of every scope chain; keeping the scope
        // object beside it means no chain ever holds a bare Map.
        globalScope: null,
        program: null,
        errors: [],
        state: 'default',
        globals: new Map(),
        running: false,
        error: null,
        timer: 0,
        clock: 0,
        startedAt: now(),
        lastReset: now(),
        listeners: [],
        nextHandle: 1,
        detected: [],
        dead: false,
      };
      script.globalScope = { vars: script.globals, types: new Map(), parent: null };
      scripts.set(id, script);
    }
    return script;
  }

  function start(id, source) {
    const script = ensure(id);
    script.source = source ?? '';
    script.errors = [];
    script.program = compile(script.source, script.errors);
    script.running = false;
    script.error = null;
    script.dead = false;
    script.timer = 0;
    script.clock = 0;
    script.listeners.length = 0;
    script.nextHandle = 1;
    if (script.errors.length) {
      script.program = null;
      return { ok: false, errors: script.errors };
    }
    resetScript(script, { steps: 0, limit: MAX_STATEMENTS }, true);
    if (!script.running) return { ok: false, errors: script.errors };
    return { ok: true, errors: [] };
  }

  function stop(id) {
    const script = scripts.get(id);
    if (!script) return false;
    script.running = false;
    script.timer = 0;
    script.listeners.length = 0;
    return true;
  }

  function restart(id) {
    const script = scripts.get(id);
    if (!script) return { ok: false, errors: [] };
    return start(id, script.source);
  }

  function touch(id, event = {}) {
    const script = scripts.get(id);
    if (!script || !script.running || script.dead) return;
    const kind = event.kind === 'touch_end' ? 'touch_end' : event.kind === 'touch' ? 'touch' : 'touch_start';
    script.detected = [
      {
        key: event.avatar?.key || OWNER_KEY,
        name: event.avatar?.name || 'You',
        position: event.position || recordOf(script)?.position || { ...ZERO_VECTOR },
        type: 1,
      },
    ];
    runEvent(script, kind, [1], { steps: 0, limit: MAX_STATEMENTS });
  }

  function listen(id, message = {}) {
    const script = scripts.get(id);
    if (!script || !script.running) return;
    const channel = toInt(message.channel ?? 0);
    const name = toStr(message.name ?? '');
    const from = toStr(message.id ?? NULL_KEY);
    const text = toStr(message.text ?? '');
    for (const listener of [...script.listeners]) {
      if (!listener.active || listener.channel !== channel) continue;
      if (listener.name && listener.name.toLowerCase() !== name.toLowerCase()) continue;
      if (listener.id && listener.id !== NULL_KEY && listener.id !== from) continue;
      if (listener.filter && !text.includes(listener.filter)) continue;
      runEvent(script, 'listen', [channel, name, from, text], { steps: 0, limit: MAX_STATEMENTS });
      if (!script.running) return;
    }
  }

  function tick(ms) {
    if (!Number.isFinite(ms) || ms <= 0) return;
    const budget = { steps: 0, limit: MAX_TICK_STEPS };
    for (const script of scripts.values()) {
      if (!script.running || script.timer <= 0) continue;
      script.clock += ms / 1000;
      if (script.clock < script.timer) continue;
      const fires = Math.min(50, Math.floor(script.clock / script.timer));
      script.clock -= fires * script.timer;
      for (let i = 0; i < fires && script.running; i++) {
        runEvent(script, 'timer', [], budget);
        if (budget.steps > budget.limit) break;
      }
    }
  }

  function status(id) {
    const script = scripts.get(id);
    if (!script) return null;
    return { running: script.running, state: script.state, error: script.error, timer: script.timer };
  }

  function errors(id) {
    return scripts.get(id)?.errors ?? [];
  }

  return { start, stop, restart, touch, listen, tick, status, errors };
}

// --- the natives ----------------------------------------------------------
//
// Built per interpreter so each one closes over the world it may affect. Nothing
// here reaches outside through anything but `call`, `emit`, `record` and `now`,
// which is what a test replaces.
function createNatives({ emit, call, record, now }) {
  const emitOn = (script, channel, text) => emit(script, toInt(channel), toStr(text));

  return {
    llSay: (script, [channel, text]) => emitOn(script, channel, text),
    llWhisper: (script, [channel, text]) => emitOn(script, channel, text),
    llShout: (script, [channel, text]) => emitOn(script, channel, text),
    llOwnerSay: (script, [text]) => emitOn(script, 0, text),
    llRegionSayTo: (script, [, channel, text]) => emitOn(script, channel, text),
    llInstantMessage: (script, [target, text]) => emitOn(script, 0, text),

    llSetText: (script, [text, color, alpha]) => call('setText', script.id, toStr(text), toVector(color), toFloat(alpha)),
    llGetPos: (script) => call('getPosition', script.id) || record(script)?.position || { ...ZERO_VECTOR },
    llSetPos: (script, [pos]) => {
      const place = toVector(pos);
      call('setPosition', script.id, place);
      const entry = record(script);
      if (entry) entry.position = { ...place };
    },
    llGetRot: (script) => call('getRotation', script.id) || record(script)?.rotation || { ...ZERO_ROTATION },
    llSetRot: (script, [rot]) => {
      const value = toRotation(rot);
      call('setRotation', script.id, value);
      const entry = record(script);
      if (entry) entry.rotation = { ...value };
    },
    llGetScale: (script) => call('getScale', script.id) || record(script)?.scale || { x: 1, y: 1, z: 1 },
    llSetScale: (script, [scale]) => {
      const value = toVector(scale);
      call('setScale', script.id, value);
      const entry = record(script);
      if (entry) entry.scale = { ...value };
    },
    llSetAlpha: (script, [alpha]) => call('setAlpha', script.id, toFloat(alpha)),
    llSetColor: (script, [color]) => call('setColor', script.id, toVector(color)),
    llGetAlpha: () => 1,
    llGetColor: () => ({ x: 1, y: 1, z: 1 }),
    llGetObjectName: (script) => call('getObjectName', script.id) ?? record(script)?.name ?? script.id,
    llSetObjectName: (script, [name]) => {
      const entry = record(script);
      if (entry) entry.name = toStr(name);
      call('setObjectName', script.id, toStr(name));
    },
    llGetKey: (script) => script.key,
    llGetOwner: () => OWNER_KEY,
    llGetNumberOfPrims: () => 1,
    llGetLinkNumber: () => 0,
    llGetLinkKey: (script) => script.key,
    llGetRegionName: () => call('getRegionName') ?? 'region',
    llGetRegionCorner: () => ({ ...ZERO_VECTOR }),
    llDie: (script) => {
      script.running = false;
      script.dead = true;
      script.timer = 0;
      script.listeners.length = 0;
      call('die', script.id);
    },
    llGetTime: (script) => (now() - script.startedAt) / 1000,
    llResetTime: (script) => {
      script.startedAt = now();
    },
    llGetUnixTime: () => Math.floor(now() / 1000),
    llGetTimestamp: () => new Date(now()).toISOString(),
    llGetDate: () => new Date(now()).toISOString().slice(0, 10),

    llSetTimerEvent: (script, [sec]) => {
      script.timer = Math.max(0, toFloat(sec));
      script.clock = 0;
    },
    llMinEventDelay: () => {},
    llResetScript: () => {
      throw new Signal('reset');
    },
    llResetOtherScript: () => {},
    llGetScriptState: (script) => (script.running ? 1 : 0),
    llSetScriptState: () => {},
    llGetFreeMemory: () => 65536,
    llGetUsedMemory: () => 1024,
    llSetMemoryLimit: (script, [limit]) => toInt(limit),
    // Blocking the viewer for a script's sleep is not a trade this can make; it
    // returns at once and the docs say so.
    llSleep: () => {},

    llListen: (script, [channel, name, id, filter]) => {
      const handle = script.nextHandle++;
      script.listeners.push({
        handle,
        channel: toInt(channel),
        name: toStr(name),
        id: toStr(id),
        filter: toStr(filter),
        active: true,
      });
      return handle;
    },
    llListenRemove: (script, [handle]) => {
      const at = script.listeners.findIndex((listener) => listener.handle === toInt(handle));
      if (at >= 0) script.listeners.splice(at, 1);
    },
    llListenControl: (script, [handle, active]) => {
      const listener = script.listeners.find((entry) => entry.handle === toInt(handle));
      if (listener) listener.active = truthy(active);
    },

    llFrand: (script, [magnitude]) => Math.random() * toFloat(magnitude),
    llFloor: (script, [value]) => Math.floor(toFloat(value)),
    llCeil: (script, [value]) => Math.ceil(toFloat(value)),
    llRound: (script, [value]) => Math.round(toFloat(value)),
    llFabs: (script, [value]) => Math.abs(toFloat(value)),
    llAbs: (script, [value]) => Math.abs(toInt(value)),
    llSqrt: (script, [value]) => Math.sqrt(toFloat(value)),
    llPow: (script, [base, exponent]) => Math.pow(toFloat(base), toFloat(exponent)),
    llSin: (script, [value]) => Math.sin(toFloat(value)),
    llCos: (script, [value]) => Math.cos(toFloat(value)),
    llTan: (script, [value]) => Math.tan(toFloat(value)),
    llAsin: (script, [value]) => Math.asin(toFloat(value)),
    llAcos: (script, [value]) => Math.acos(toFloat(value)),
    llAtan2: (script, [y, x]) => Math.atan2(toFloat(y), toFloat(x)),
    llLog: (script, [value]) => Math.log(toFloat(value)),
    llLog10: (script, [value]) => Math.log10(toFloat(value)),
    llVecMag: (script, [vector]) => {
      const v = toVector(vector);
      return Math.hypot(v.x, v.y, v.z);
    },
    llVecNorm: (script, [vector]) => {
      const v = toVector(vector);
      const length = Math.hypot(v.x, v.y, v.z);
      return length ? { x: v.x / length, y: v.y / length, z: v.z / length } : { ...ZERO_VECTOR };
    },
    llVecDist: (script, [a, b]) => {
      const left = toVector(a);
      const right = toVector(b);
      return Math.hypot(left.x - right.x, left.y - right.y, left.z - right.z);
    },
    llEuler2Rot: (script, [euler]) => eulerToRot(toVector(euler)),
    llRot2Euler: (script, [rot]) => rotToEuler(toRotation(rot)),
    llRot2Fwd: (script, [rot]) => rotRotate(toRotation(rot), { x: 1, y: 0, z: 0 }),
    llRot2Up: (script, [rot]) => rotRotate(toRotation(rot), { x: 0, y: 0, z: 1 }),
    llRot2Left: (script, [rot]) => rotRotate(toRotation(rot), { x: 0, y: 1, z: 0 }),
    llAngleBetween: (script, [a, b]) => {
      const left = toRotation(a);
      const right = toRotation(b);
      const dot = Math.abs(left.x * right.x + left.y * right.y + left.z * right.z + left.s * right.s);
      return 2 * Math.acos(Math.min(1, dot));
    },
    llRotBetween: (script, [a, b]) => {
      const from = toVector(a);
      const to = toVector(b);
      const dot = from.x * to.x + from.y * to.y + from.z * to.z;
      const cross = {
        x: from.y * to.z - from.z * to.y,
        y: from.z * to.x - from.x * to.z,
        z: from.x * to.y - from.y * to.x,
      };
      const w = 1 + dot;
      return w < 1e-8 ? { ...ZERO_ROTATION } : { x: cross.x, y: cross.y, z: cross.z, s: w };
    },

    llStringLength: (script, [text]) => toStr(text).length,
    llSubStringIndex: (script, [text, pattern]) => toStr(text).indexOf(toStr(pattern)),
    llGetSubString: (script, [text, start, end]) => {
      const source = toStr(text);
      const from = toInt(start) < 0 ? source.length + toInt(start) : toInt(start);
      const to = toInt(end) < 0 ? source.length + toInt(end) : toInt(end);
      return source.slice(Math.max(0, from), Math.max(0, to) + 1);
    },
    llToUpper: (script, [text]) => toStr(text).toUpperCase(),
    llToLower: (script, [text]) => toStr(text).toLowerCase(),
    llStringTrim: (script, [text]) => toStr(text).trim(),
    llInsertString: (script, [text, position, insert]) => {
      const source = toStr(text);
      const at = Math.max(0, Math.min(source.length, toInt(position)));
      return source.slice(0, at) + toStr(insert) + source.slice(at);
    },
    llDeleteSubString: (script, [text, start, end]) => {
      const source = toStr(text);
      const from = toInt(start) < 0 ? source.length + toInt(start) : toInt(start);
      const to = toInt(end) < 0 ? source.length + toInt(end) : toInt(end);
      return source.slice(0, Math.max(0, from)) + source.slice(Math.max(0, to) + 1);
    },
    llParseString2List: (script, [text, separators, spacers]) => {
      const source = toStr(text);
      const seps = toList(separators).map(toStr).filter(Boolean);
      const keeps = toList(spacers).map(toStr).filter(Boolean);
      const pieces = keeps.length ? keeps : seps;
      if (!pieces.length) return [source];
      const pattern = pieces.map((piece) => piece.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
      return source.split(new RegExp(pattern)).filter((piece) => piece !== '');
    },
    llDumpList2String: (script, [list, separator]) => toList(list).map(toStr).join(toStr(separator)),
    llList2String: (script, [list, index]) => toStr(toList(list)[normalIndex(toList(list), index)]),
    llList2Integer: (script, [list, index]) => toInt(toList(list)[normalIndex(toList(list), index)]),
    llList2Float: (script, [list, index]) => toFloat(toList(list)[normalIndex(toList(list), index)]),
    llList2Vector: (script, [list, index]) => toVector(toList(list)[normalIndex(toList(list), index)]),
    llList2Key: (script, [list, index]) => toStr(toList(list)[normalIndex(toList(list), index)]),
    llGetListLength: (script, [list]) => toList(list).length,
    llGetListEntryType: (script, [list, index]) => {
      const value = toList(list)[normalIndex(toList(list), index)];
      if (typeof value === 'number') return Number.isInteger(value) ? 1 : 2;
      if (isRotationValue(value)) return 6;
      if (isVectorValue(value)) return 5;
      return 3;
    },
    llListFindList: (script, [list, test]) => {
      const source = toList(list);
      const needle = toList(test);
      if (!needle.length) return -1;
      for (let i = 0; i + needle.length <= source.length; i++) {
        if (needle.every((item, k) => equal(item, source[i + k]))) return i;
      }
      return -1;
    },
    llListSort: (script, [list, stride, ascending]) => {
      const source = toList(list);
      const step = Math.max(1, toInt(stride));
      const rows = [];
      for (let i = 0; i < source.length; i += step) rows.push(source.slice(i, i + step));
      rows.sort((a, b) => (truthy(ascending) ? 1 : -1) * compareValues(a[0], b[0]));
      return rows.flat();
    },
    llCSV2List: (script, [text]) => toStr(text).split(',').map((piece) => piece.trim()),
    llJson2List: (script, [text]) => {
      try {
        return toList(JSON.parse(toStr(text)));
      } catch {
        return [];
      }
    },

    llDetectedKey: (script, [number]) => script.detected[toInt(number)]?.key ?? NULL_KEY,
    llDetectedName: (script, [number]) => script.detected[toInt(number)]?.name ?? '',
    llDetectedPos: (script, [number]) => script.detected[toInt(number)]?.position ?? { ...ZERO_VECTOR },
    llDetectedOwner: (script, [number]) => script.detected[toInt(number)]?.key ?? NULL_KEY,
    llDetectedType: (script, [number]) => script.detected[toInt(number)]?.type ?? 0,
    llKey2Name: (script, [key]) => (toStr(key) === OWNER_KEY ? 'You' : ''),
    llGetDisplayName: (script, [key]) => (toStr(key) === OWNER_KEY ? 'You' : ''),
    llGetUsername: (script, [key]) => (toStr(key) === OWNER_KEY ? 'you' : ''),
    llGetAgentSize: () => ({ x: 0.45, y: 0.6, z: 1.8 }),
    llGetAgentInfo: () => 0,
    llGetVel: () => ({ ...ZERO_VECTOR }),
    llGetOmega: () => ({ ...ZERO_VECTOR }),
    llGetMass: () => 1,
    llGetObjectMass: () => 1,
    llGetEnergy: () => 1,
    llGround: (script, [offset]) => 20 + toVector(offset).z,
    llGroundNormal: () => ({ x: 0, y: 0, z: 1 }),
    llGroundSlope: () => 0,
    llGetBoundingBox: () => [],
    llGetObjectDetails: () => [],
    llGetStartParameter: () => 0,
    llGetAttached: () => 0,
    llOverMyLand: () => 0,
    llSameGroup: () => 0,
    llGetParcelFlags: () => 0,
    llChar: (script, [code]) => String.fromCharCode(toInt(code)),
    llOrd: (script, [text]) => toStr(text).charCodeAt(0) || 0,
    llEscapeURL: (script, [text]) => encodeURIComponent(toStr(text)),
    llUnescapeURL: (script, [text]) => {
      try {
        return decodeURIComponent(toStr(text));
      } catch {
        return '';
      }
    },
    llGetEnv: () => '',
    llGetSimulatorHostname: () => 'local',
    llSetStatus: () => {},
    llApplyImpulse: () => {},
    llSetVelocity: () => {},
    llSetAngularVelocity: () => {},
    llMoveToTarget: () => {},
    llStopMoveToTarget: () => {},
    llTargetOmega: () => {},
    llSetPrimitiveParams: () => {},
    llSetLinkPrimitiveParamsFast: () => {},
    llMessageLinked: () => {},
    llParticleSystem: () => {},
    llPlaySound: () => {},
    llLoopSound: () => {},
    llStopSound: () => {},
    llTriggerSound: () => {},
  };
}
