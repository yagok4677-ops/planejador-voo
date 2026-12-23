/**
 * Leitor de XML mínimo e puro (sem DOM): serve para reler o KMZ gerado em qualquer ambiente
 * (navegador e testes em Node). Suporta elementos, atributos, texto, CDATA, comentários,
 * declaração <?xml?> e as entidades básicas. Não valida DTD. XML malformado → lança Error.
 */

export interface XmlElement {
  /** Nome completo, com prefixo (ex.: "wpml:index"). */
  name: string;
  attrs: Record<string, string>;
  children: XmlElement[];
  /** Texto direto do elemento (concatenado, sem o dos filhos). */
  text: string;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (whole, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    const v = ENTITIES[body];
    if (v === undefined) throw new Error(`entidade XML desconhecida: ${whole}`);
    return v;
  });
}

export function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const NAME = /^[A-Za-z_][\w.\-:]*/;

/** Lê o documento e devolve o elemento raiz. */
export function parseXml(src: string): XmlElement {
  let i = 0;
  const stack: XmlElement[] = [];
  let root: XmlElement | null = null;
  const n = src.length;
  if (src.charCodeAt(0) === 0xfeff) i = 1;

  while (i < n) {
    const lt = src.indexOf('<', i);
    const textEnd = lt === -1 ? n : lt;
    if (textEnd > i) {
      const raw = src.slice(i, textEnd);
      if (stack.length > 0) stack[stack.length - 1].text += decodeEntities(raw);
      else if (raw.trim() !== '') throw new Error('texto fora do elemento raiz');
    }
    if (lt === -1) break;
    i = lt;
    if (src.startsWith('<!--', i)) {
      const end = src.indexOf('-->', i + 4);
      if (end === -1) throw new Error('comentário sem fim');
      i = end + 3;
    } else if (src.startsWith('<![CDATA[', i)) {
      const end = src.indexOf(']]>', i + 9);
      if (end === -1 || stack.length === 0) throw new Error('CDATA inválido');
      stack[stack.length - 1].text += src.slice(i + 9, end);
      i = end + 3;
    } else if (src.startsWith('<?', i)) {
      const end = src.indexOf('?>', i + 2);
      if (end === -1) throw new Error('instrução sem fim');
      i = end + 2;
    } else if (src.startsWith('<!', i)) {
      const end = src.indexOf('>', i + 2);
      if (end === -1) throw new Error('declaração sem fim');
      i = end + 1;
    } else if (src.startsWith('</', i)) {
      const end = src.indexOf('>', i + 2);
      if (end === -1) throw new Error('tag de fechamento sem fim');
      const name = src.slice(i + 2, end).trim();
      const open = stack.pop();
      if (!open || open.name !== name) throw new Error(`tag </${name}> não corresponde`);
      i = end + 1;
    } else {
      i += 1;
      const m = NAME.exec(src.slice(i, i + 200));
      if (!m) throw new Error('nome de tag inválido');
      const el: XmlElement = { name: m[0], attrs: {}, children: [], text: '' };
      i += m[0].length;
      // atributos
      for (;;) {
        while (i < n && /\s/.test(src[i])) i++;
        if (src.startsWith('/>', i)) {
          i += 2;
          attach(el);
          break;
        }
        if (src[i] === '>') {
          i += 1;
          attach(el);
          stack.push(el);
          break;
        }
        const am = NAME.exec(src.slice(i, i + 200));
        if (!am) throw new Error('atributo inválido');
        i += am[0].length;
        while (i < n && /\s/.test(src[i])) i++;
        if (src[i] !== '=') throw new Error('atributo sem valor');
        i++;
        while (i < n && /\s/.test(src[i])) i++;
        const q = src[i];
        if (q !== '"' && q !== "'") throw new Error('valor de atributo sem aspas');
        const close = src.indexOf(q, i + 1);
        if (close === -1) throw new Error('valor de atributo sem fim');
        el.attrs[am[0]] = decodeEntities(src.slice(i + 1, close));
        i = close + 1;
      }
    }
  }
  if (stack.length > 0) throw new Error(`tag <${stack[stack.length - 1].name}> sem fechamento`);
  if (!root) throw new Error('documento vazio');
  return root;

  function attach(el: XmlElement): void {
    if (stack.length > 0) stack[stack.length - 1].children.push(el);
    else if (root) throw new Error('mais de um elemento raiz');
    else root = el;
  }
}

/** Primeiro filho direto com esse nome (ou undefined). */
export function child(el: XmlElement | undefined, name: string): XmlElement | undefined {
  return el?.children.find((c) => c.name === name);
}

/** Todos os filhos diretos com esse nome. */
export function childrenNamed(el: XmlElement | undefined, name: string): XmlElement[] {
  return el ? el.children.filter((c) => c.name === name) : [];
}

/** Texto (aparado) do primeiro filho direto com esse nome, ou null. */
export function childText(el: XmlElement | undefined, name: string): string | null {
  const c = child(el, name);
  return c ? c.text.trim() : null;
}
