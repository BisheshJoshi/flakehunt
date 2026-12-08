// A tiny, forgiving XML reader. Just enough for JUnit reports:
// elements, attributes, text, CDATA, comments, entities. No dependencies.
const ENTITIES = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
export function decodeEntities(s) {
    if (!s.includes("&"))
        return s;
    return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, e) => {
        if (e[0] === "#") {
            const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
            return Number.isFinite(code) ? String.fromCodePoint(code) : m;
        }
        return ENTITIES[e] ?? m;
    });
}
const ATTR_RE = /([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
function parseAttrs(src) {
    const attrs = {};
    ATTR_RE.lastIndex = 0;
    let m;
    while ((m = ATTR_RE.exec(src)))
        attrs[m[1]] = decodeEntities(m[3] ?? m[4] ?? "");
    return attrs;
}
export function parseXml(src) {
    const root = { name: "#root", attrs: {}, children: [], text: "" };
    const stack = [root];
    let i = 0;
    const n = src.length;
    while (i < n) {
        const lt = src.indexOf("<", i);
        const top = stack[stack.length - 1];
        if (lt === -1) {
            top.text += decodeEntities(src.slice(i));
            break;
        }
        if (lt > i)
            top.text += decodeEntities(src.slice(i, lt));
        if (src.startsWith("<!--", lt)) {
            const end = src.indexOf("-->", lt + 4);
            i = end === -1 ? n : end + 3;
        }
        else if (src.startsWith("<![CDATA[", lt)) {
            const end = src.indexOf("]]>", lt + 9);
            top.text += src.slice(lt + 9, end === -1 ? n : end);
            i = end === -1 ? n : end + 3;
        }
        else if (src[lt + 1] === "?" || src[lt + 1] === "!") {
            const end = src.indexOf(">", lt + 1);
            i = end === -1 ? n : end + 1;
        }
        else if (src[lt + 1] === "/") {
            const end = src.indexOf(">", lt + 2);
            const name = src.slice(lt + 2, end === -1 ? n : end).trim();
            // Pop to the matching element; tolerate sloppy nesting.
            for (let k = stack.length - 1; k > 0; k--) {
                if (stack[k].name === name) {
                    stack.length = k;
                    break;
                }
            }
            i = end === -1 ? n : end + 1;
        }
        else {
            // Find the end of the tag, skipping '>' inside quoted attribute values.
            let j = lt + 1;
            let quote = "";
            for (; j < n; j++) {
                const c = src[j];
                if (quote) {
                    if (c === quote)
                        quote = "";
                }
                else if (c === '"' || c === "'")
                    quote = c;
                else if (c === ">")
                    break;
            }
            const body = src.slice(lt + 1, j);
            const selfClosing = body.endsWith("/");
            const inner = selfClosing ? body.slice(0, -1) : body;
            const sp = inner.search(/\s/);
            const name = sp === -1 ? inner : inner.slice(0, sp);
            const node = { name, attrs: sp === -1 ? {} : parseAttrs(inner.slice(sp)), children: [], text: "" };
            top.children.push(node);
            if (!selfClosing)
                stack.push(node);
            i = j + 1;
        }
    }
    return root;
}
export function* walk(node) {
    yield node;
    for (const c of node.children)
        yield* walk(c);
}
