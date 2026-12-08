export interface XmlNode {
    name: string;
    attrs: Record<string, string>;
    children: XmlNode[];
    text: string;
}
export declare function decodeEntities(s: string): string;
export declare function parseXml(src: string): XmlNode;
export declare function walk(node: XmlNode): Generator<XmlNode>;
