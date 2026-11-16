// Restricted XML reader for bounded GROBID TEI, not a general XML interpreter.
// DTDs/entities/processing instructions are never evaluated or fetched.
export interface Node {
  name: string;
  ns: string;
  attributes: Record<string, string>;
  children: Node[];
  content: (Node | string)[];
}
const bad = (): never => {
  throw new Error('INVALID_TEI');
};
function decode(text: string) {
  return text.replace(
    /&([^;\s<&]*);|&/g,
    (_whole: string, entity: string | undefined) => {
      const common: Record<string, string> = {
        amp: '&',
        lt: '<',
        gt: '>',
        quot: '"',
        apos: "'",
      };
      if (entity && Object.hasOwn(common, entity)) return common[entity]!;
      if (!entity || !/^#(?:[0-9]+|x[0-9a-f]+)$/i.test(entity)) return bad();
      const value =
        entity[1]!.toLowerCase() === 'x'
          ? parseInt(entity.slice(2), 16)
          : Number(entity.slice(1));
      if (
        !Number.isInteger(value) ||
        !(
          value === 9 ||
          value === 10 ||
          value === 13 ||
          (value >= 32 && value <= 0xd7ff) ||
          (value >= 0xe000 && value <= 0xfffd) ||
          (value >= 0x10000 && value <= 0x10ffff)
        )
      )
        return bad();
      return String.fromCodePoint(value);
    },
  );
}
export function xml(source: string): Node {
  if (
    Buffer.byteLength(source) > 4_194_304 ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(source) ||
    /[\uD800-\uDFFF\uFFFE\uFFFF]/u.test(source)
  )
    return bad();
  const stack: {
    node: Node;
    qname: string;
    namespaces: Record<string, string>;
  }[] = [];
  let root: Node | undefined,
    count = 0,
    i = source.charCodeAt(0) === 0xfeff ? 1 : 0;
  const append = (text: string) => {
    if (stack.length) stack.at(-1)!.node.content.push(text);
    else if (text.trim()) bad();
  };
  while (i < source.length) {
    if (source.startsWith('<!--', i)) {
      const end = source.indexOf('-->', i + 4);
      if (end < 0 || source.slice(i + 4, end).includes('--')) return bad();
      i = end + 3;
      continue;
    }
    if (source.startsWith('<![CDATA[', i)) {
      const end = source.indexOf(']]>', i + 9);
      if (end < 0 || !stack.length) return bad();
      append(source.slice(i + 9, end));
      i = end + 3;
      continue;
    }
    if (source.startsWith('<?xml ', i)) {
      const end = source.indexOf('?>', i + 6);
      if (
        root ||
        stack.length ||
        source
          .slice(0, i)
          .replace(/^\uFEFF/, '')
          .trim() ||
        end < 0
      )
        return bad();
      const declaration = source.slice(i, end + 2);
      if (
        !/^<\?xml\s+version\s*=\s*(['"])1\.0\1(?:\s+encoding\s*=\s*(['"])utf-8\2)?(?:\s+standalone\s*=\s*(['"])(?:yes|no)\3)?\s*\?>$/i.test(
          declaration,
        )
      )
        return bad();
      i = end + 2;
      continue;
    }
    if (source[i] !== '<') {
      let end = source.indexOf('<', i);
      if (end < 0) end = source.length;
      const text = source.slice(i, end);
      if (text.includes(']]>')) return bad();
      append(decode(text));
      i = end;
      continue;
    }
    if (source.startsWith('<!', i) || source.startsWith('<?', i)) return bad();
    let end = i + 1,
      quote = '';
    for (; end < source.length; end++) {
      const c = source[end]!;
      if (quote) {
        if (c === quote) quote = '';
      } else if (c === '"' || c === "'") quote = c;
      else if (c === '>') break;
      if (end - i > 16384) return bad();
    }
    if (end === source.length) return bad();
    const tag = source.slice(i, end + 1);
    i = end + 1;
    const closing = /^<\/([A-Za-z_][\w.:-]*)\s*>$/.exec(tag);
    if (closing) {
      const frame = stack.pop();
      if (!frame || frame.qname !== closing[1]) return bad();
      continue;
    }
    const start = /^<([A-Za-z_][\w.:-]*)/.exec(tag);
    if (!start) return bad();
    const qname = start[1]!;
    if (qname.split(':').length > 2) return bad();
    const self = /\/\s*>$/.test(tag),
      tail = tag.slice(start[0].length, self ? tag.lastIndexOf('/') : -1);
    const attrs: Record<string, string> = Object.create(null) as Record<
      string,
      string
    >;
    const attr = /\s+([A-Za-z_][\w.:-]*)\s*=\s*(["'])([\s\S]*?)\2/gy;
    let at = 0,
      attrCount = 0;
    while (at < tail.length) {
      if (!tail.slice(at).trim()) break;
      attr.lastIndex = at;
      const match = attr.exec(tail);
      if (
        !match ||
        ++attrCount > 32 ||
        Object.hasOwn(attrs, match[1]!) ||
        match[3]!.includes('<')
      )
        return bad();
      attrs[match[1]!] = decode(match[3]!);
      at = attr.lastIndex;
    }
    const namespaces = { ...(stack.at(-1)?.namespaces ?? {}) };
    for (const [name, value] of Object.entries(attrs)) {
      if (name === 'xmlns') namespaces[''] = value;
      else if (name.startsWith('xmlns:')) namespaces[name.slice(6)] = value;
    }
    const parts = qname.split(':'),
      prefix = parts.length === 2 ? parts[0]! : '';
    if (prefix && !Object.hasOwn(namespaces, prefix)) return bad();
    const node: Node = {
      name: parts.at(-1)!,
      ns: namespaces[prefix] ?? '',
      attributes: attrs,
      children: [],
      content: [],
    };
    if (++count > 20000 || stack.length >= 32) return bad();
    if (stack.length) {
      stack.at(-1)!.node.children.push(node);
      stack.at(-1)!.node.content.push(node);
    } else {
      if (root) return bad();
      root = node;
    }
    if (!self) stack.push({ node, qname, namespaces });
  }
  if (!root || stack.length) return bad();
  return root;
}
