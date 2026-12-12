// Builds the sidebar project tree from [{ name: 'Home.Garden', count }].
// Each node: { name (last segment), path, count (own tasks), total (incl. subprojects), children }.
export function buildProjectTree(projects) {
    const root = { children: new Map() };
    for (const entry of Array.isArray(projects) ? projects : []) {
        const path = String(entry?.name || '').trim();
        if (!path) continue;
        let node = root;
        const segments = path.split('.').filter(Boolean);
        segments.forEach((segment, index) => {
            const nodePath = segments.slice(0, index + 1).join('.');
            if (!node.children.has(segment)) {
                node.children.set(segment, { name: segment, path: nodePath, count: 0, total: 0, children: new Map() });
            }
            node = node.children.get(segment);
        });
        node.count += Number(entry?.count) || 0;
    }

    const finish = (map) => Array.from(map.values())
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((node) => {
            const children = finish(node.children);
            const total = node.count + children.reduce((sum, child) => sum + child.total, 0);
            return { name: node.name, path: node.path, count: node.count, total, children };
        });
    return finish(root.children);
}
