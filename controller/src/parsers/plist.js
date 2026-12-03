// Minimal XML property-list parser (no DOM needed, so it runs in Node tests
// and in the browser alike). Handles what `diskutil -plist` and `ioreg -a`
// emit: dict, array, string, integer, real, true, false, data, date.

const ENTITIES = { '&lt;': '<', '&gt;': '>', '&amp;': '&', '&quot;': '"', '&apos;': "'" };
const decode = (s) => s.replace(/&(lt|gt|amp|quot|apos);/g, (m) => ENTITIES[m]);

function tokenize(xml) {
  const body = xml.replace(/<\?xml[^>]*\?>/g, '').replace(/<!DOCTYPE[^>]*>/g, '').replace(/<!--[\s\S]*?-->/g, '');
  const re = /<(\/?)([a-zA-Z]+)(?:\s[^>]*?)?\s*(\/?)>|([^<]+)/g;
  const tokens = [];
  let m;
  while ((m = re.exec(body)) !== null) {
    if (m[2]) tokens.push({ kind: m[1] ? 'close' : m[3] ? 'empty' : 'open', tag: m[2] });
    else if (m[4].trim() !== '' || tokens.length) tokens.push({ kind: 'text', text: m[4] });
  }
  return tokens;
}

export function parsePlist(xml) {
  if (typeof xml !== 'string' || !xml.includes('<plist')) throw new Error('not an XML plist');
  const tokens = tokenize(xml);
  let i = 0;

  const expectClose = (tag) => {
    const t = tokens[i++];
    if (!t || t.kind !== 'close' || t.tag !== tag) throw new Error(`expected </${tag}>`);
  };
  const readText = (tag) => {
    let text = '';
    while (tokens[i] && tokens[i].kind === 'text') text += tokens[i++].text;
    expectClose(tag);
    return decode(text);
  };
  const skipWs = () => { while (tokens[i] && tokens[i].kind === 'text' && tokens[i].text.trim() === '') i++; };

  function value() {
    skipWs();
    const t = tokens[i++];
    if (!t) throw new Error('unexpected end of plist');
    if (t.kind === 'empty') {
      if (t.tag === 'true') return true;
      if (t.tag === 'false') return false;
      if (t.tag === 'dict') return {};
      if (t.tag === 'array') return [];
      if (t.tag === 'string') return '';
      throw new Error(`unexpected <${t.tag}/>`);
    }
    if (t.kind !== 'open') throw new Error('expected a value');
    switch (t.tag) {
      case 'dict': {
        const out = {};
        for (;;) {
          skipWs();
          const k = tokens[i];
          if (k && k.kind === 'close' && k.tag === 'dict') { i++; return out; }
          if (!k || k.kind !== 'open' || k.tag !== 'key') throw new Error('expected <key>');
          i++;
          const key = readText('key');
          out[key] = value();
        }
      }
      case 'array': {
        const out = [];
        for (;;) {
          skipWs();
          const k = tokens[i];
          if (k && k.kind === 'close' && k.tag === 'array') { i++; return out; }
          out.push(value());
        }
      }
      case 'string': return readText('string');
      case 'integer': return Number(readText('integer').trim());
      case 'real': return Number(readText('real').trim());
      case 'date': return readText('date').trim();
      case 'data': return { $data: readText('data').replace(/\s+/g, '') };
      case 'true': expectClose('true'); return true;
      case 'false': expectClose('false'); return false;
      default: throw new Error(`unsupported <${t.tag}>`);
    }
  }

  skipWs();
  const open = tokens[i++];
  if (!open || open.tag !== 'plist') throw new Error('missing <plist>');
  const root = value();
  return root;
}
