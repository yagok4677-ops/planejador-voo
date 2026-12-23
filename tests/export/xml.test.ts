import { describe, expect, it } from 'vitest';
import { child, childText, childrenNamed, decodeEntities, escapeXml, parseXml } from '../../src/export/xml';

describe('parseXml', () => {
  it('lê elementos com prefixo, atributos, texto, comentários e declaração', () => {
    const root = parseXml(`<?xml version="1.0" encoding="UTF-8"?>
<!-- c --><kml xmlns="a" xmlns:wpml='b'><Document><wpml:index> 3 </wpml:index><e/><t>a &amp; b &lt;c&gt; &#65;&#x42;</t></Document></kml>`);
    expect(root.name).toBe('kml');
    expect(root.attrs).toEqual({ xmlns: 'a', 'xmlns:wpml': 'b' });
    const doc = child(root, 'Document');
    expect(childText(doc, 'wpml:index')).toBe('3');
    expect(childrenNamed(doc, 'e')).toHaveLength(1);
    expect(childText(doc, 't')).toBe('a & b <c> AB');
    expect(childText(doc, 'nada')).toBeNull();
  });
  it('CDATA vira texto', () => {
    expect(parseXml('<a><![CDATA[<x>]]></a>').text).toBe('<x>');
  });
  it.each([
    ['<a><b></a>', 'não corresponde'],
    ['<a>', 'sem fechamento'],
    ['', 'vazio'],
    ['<a/><b/>', 'mais de um'],
    ['<a x=1/>', 'aspas'],
    ['<a>&foo;</a>', 'entidade'],
    ['oi<a/>', 'fora'],
  ])('malformado %s → erro', (src, msg) => {
    expect(() => parseXml(src)).toThrow(msg);
  });
  it('escapeXml/decodeEntities ida e volta', () => {
    const s = `a&b<c>"d"`;
    expect(decodeEntities(escapeXml(s))).toBe(s);
  });
});
