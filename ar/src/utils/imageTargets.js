// Read image-targets.json
export async function loadImageTargets(url) {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error(`Image targets not found at ${url} (${res.status})`);

    // parse error also means "missing"
    let data;
    try {
        data = await res.json();
    } catch {
        throw new Error(`Image targets not found at ${url}`);
    }

    const list = Array.isArray(data) ? data : [data];
    if (!list.length) throw new Error(`${url} has no targets`);

    return list.map(t => {
        const geometry = t.properties ?? t.xrMetadata;
        return {
            ...t,
            type: t.type ?? "PLANAR",
            metadata: t.metadata ?? {},
            properties: geometry,
            xrMetadata: geometry
        };
    });
}
