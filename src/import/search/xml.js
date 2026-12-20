const ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

function decodeEntities(text) {
  return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, body) => {
    if (body[0] === "#") {
      const code =
        body[1] === "x" || body[1] === "X"
          ? Number.parseInt(body.slice(2), 16)
          : Number.parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return ENTITIES[body] ?? match;
  });
}

function skipMisc(xml, index) {
  let i = index;
  while (i < xml.length) {
    if (xml.startsWith("<?", i)) {
      const end = xml.indexOf("?>", i + 2);
      if (end === -1) throw new Error("Unclosed XML declaration.");
      i = end + 2;
      continue;
    }
    if (xml.startsWith("<!--", i)) {
      const end = xml.indexOf("-->", i + 4);
      if (end === -1) throw new Error("Unclosed XML comment.");
      i = end + 3;
      continue;
    }
    if (xml.startsWith("<!DOCTYPE", i) || xml.startsWith("<!doctype", i)) {
      const end = xml.indexOf(">", i + 9);
      if (end === -1) throw new Error("Unclosed XML doctype.");
      i = end + 1;
      continue;
    }
    if (/\s/.test(xml[i])) {
      i += 1;
      continue;
    }
    break;
  }
  return i;
}

function parseAttributes(source) {
  const attrs = {};
  const re = /([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
  let match;
  while ((match = re.exec(source))) {
    attrs[match[1]] = decodeEntities(match[3] ?? match[4] ?? "");
  }
  return attrs;
}

function parseElement(xml, index) {
  if (xml[index] !== "<") {
    throw new Error("Expected XML element.");
  }
  const tagEnd = xml.indexOf(">", index + 1);
  if (tagEnd === -1) throw new Error("Unclosed XML tag.");
  const raw = xml.slice(index + 1, tagEnd).trim();
  if (raw.startsWith("/")) {
    throw new Error("Unexpected closing XML tag.");
  }
  const selfClosing = raw.endsWith("/");
  const body = selfClosing ? raw.slice(0, -1).trim() : raw;
  const space = body.search(/\s/);
  const name = space === -1 ? body : body.slice(0, space);
  const attrs = space === -1 ? {} : parseAttributes(body.slice(space + 1));
  const node = { name, attrs, children: [], text: "" };
  let i = tagEnd + 1;
  if (selfClosing) return { node, index: i };

  while (i < xml.length) {
    if (xml.startsWith("</", i)) {
      const closeEnd = xml.indexOf(">", i + 2);
      if (closeEnd === -1) throw new Error("Unclosed XML closing tag.");
      const closeName = xml.slice(i + 2, closeEnd).trim();
      if (closeName !== name) {
        throw new Error(`Mismatched XML tag: expected </${name}>.`);
      }
      return { node, index: closeEnd + 1 };
    }
    if (xml.startsWith("<!--", i) || xml.startsWith("<?", i)) {
      i = skipMisc(xml, i);
      continue;
    }
    if (xml[i] === "<") {
      const child = parseElement(xml, i);
      node.children.push(child.node);
      i = child.index;
      continue;
    }
    const next = xml.indexOf("<", i);
    const textEnd = next === -1 ? xml.length : next;
    node.text += decodeEntities(xml.slice(i, textEnd));
    i = textEnd;
  }
  throw new Error(`Unclosed XML element <${name}>.`);
}

export function parseXml(source) {
  const xml = String(source).replace(/^\uFEFF/, "");
  const start = skipMisc(xml, 0);
  const { node } = parseElement(xml, start);
  return node;
}

export function child(node, name) {
  return node?.children.find((entry) => entry.name === name) ?? null;
}

export function children(node, name) {
  return node?.children.filter((entry) => entry.name === name) ?? [];
}

export function textOf(node) {
  if (!node) return "";
  const nested = node.children.map((entry) => textOf(entry)).join("");
  return `${node.text}${nested}`.trim();
}
