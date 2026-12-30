import { type Json, type JsonObject, isObject } from './mcp-protocol.ts';

/**
 * Carries an evaluated Design JSX tree as JSON. Trees hold objects tagged with registered
 * symbols, such as refs and variables, and share those objects between nodes.
 */

const TAG = '$orca';
const SYMBOL_PREFIX = 'open-pencil.';

export const encodeJsxTree = (root: unknown): Json => {
  const ids = new Map<object, number>();
  const nodes: Json[] = [];

  const encode = (value: unknown): Json => {
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
    if (typeof value === 'number') {
      return Number.isFinite(value) ? value : { [TAG]: 'number', value: String(value) };
    }
    if (value === undefined) return { [TAG]: 'undefined' };
    if (typeof value !== 'object') {
      throw new Error(`Design JSX produced a ${typeof value}, which the editor cannot take`);
    }
    const known = ids.get(value);
    if (known !== undefined) return { [TAG]: 'ref', id: known };
    const id = nodes.length;
    ids.set(value, id);
    nodes.push(null);
    if (Array.isArray(value)) {
      nodes[id] = { [TAG]: 'array', items: Array.from(value, encode) };
    } else {
      const proto: unknown = Object.getPrototypeOf(value);
      if (proto !== Object.prototype && proto !== null) {
        throw new Error('Design JSX produced an object the editor cannot take');
      }
      const fields: JsonObject = {};
      for (const [key, field] of Object.entries(value)) {
        if (field !== undefined) fields[key] = encode(field);
      }
      const symbols = Object.getOwnPropertySymbols(value).map((symbol) => {
        const key = Symbol.keyFor(symbol);
        if (!key?.startsWith(SYMBOL_PREFIX)) {
          throw new Error('Design JSX produced a symbol the editor cannot take');
        }
        return key;
      });
      nodes[id] = {
        [TAG]: 'object',
        fields,
        ...(symbols.length > 0 ? { symbols } : {}),
        ...(Object.isFrozen(value) ? { frozen: true } : {}),
      };
    }
    return { [TAG]: 'ref', id };
  };

  const top = encode(root);
  return { root: top, nodes };
};

export const decodeJsxTree = (encoded: unknown): unknown => {
  if (!isObject(encoded) || !Array.isArray(encoded.nodes)) throw new Error('Bad JSX tree');
  const nodes: unknown[] = encoded.nodes;
  const built: unknown[] = nodes.map((node) => {
    if (!isObject(node)) throw new Error('Bad JSX tree');
    return node[TAG] === 'array' ? [] : {};
  });

  const decode = (value: unknown): unknown => {
    if (!isObject(value)) return value;
    switch (value[TAG]) {
      case 'ref': {
        const id = value.id;
        if (typeof id !== 'number' || !(id in built)) throw new Error('Bad JSX tree');
        return built[id];
      }
      case 'number':
        return Number(value.value);
      case 'undefined':
        return undefined;
      default:
        throw new Error('Bad JSX tree');
    }
  };

  nodes.forEach((node, id) => {
    if (!isObject(node)) return;
    const target = built[id];
    if (Array.isArray(target) && Array.isArray(node.items)) {
      for (const item of node.items) target.push(decode(item));
      return;
    }
    if (!isObject(target) || !isObject(node.fields)) throw new Error('Bad JSX tree');
    for (const [key, field] of Object.entries(node.fields)) {
      Object.defineProperty(target, key, {
        value: decode(field),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    if (Array.isArray(node.symbols)) {
      for (const key of node.symbols) {
        if (typeof key !== 'string' || !key.startsWith(SYMBOL_PREFIX)) {
          throw new Error('Bad JSX tree');
        }
        Reflect.set(target, Symbol.for(key), true);
      }
    }
  });
  nodes.forEach((node, id) => {
    if (isObject(node) && node.frozen === true) Object.freeze(built[id]);
  });
  return decode(encoded.root);
};
