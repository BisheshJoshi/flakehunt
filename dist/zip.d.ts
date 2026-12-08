export interface ZipEntry {
    name: string;
    data: Buffer;
}
/** Minimal zip reader (stored + deflate, no zip64). Enough for CI artifacts. */
export declare function unzip(buf: Buffer, filter?: (name: string) => boolean): ZipEntry[];
