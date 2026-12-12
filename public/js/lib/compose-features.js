// Merges feature option fragments ({ data, computed, watch, methods, mounted,
// beforeUnmount }) into one root component options object.
// A name may exist only once across data, computed and methods of all features:
// duplicates are wiring mistakes. Lifecycle hooks run in feature order.
const HOOKS = ['mounted', 'beforeUnmount'];

const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

function assignUnique(target, source, section, others = []) {
    for (const [key, value] of Object.entries(source || {})) {
        if (has(target, key)) throw new Error(`Duplicate ${section} key: ${key}`);
        const clash = others.find((other) => has(other.values, key));
        if (clash) throw new Error(`${section} key ${key} clashes with ${clash.section}`);
        target[key] = value;
    }
}

export function composeFeatures(features) {
    const merged = { computed: {}, watch: {}, methods: {} };
    const dataFactories = [];
    const hooks = Object.fromEntries(HOOKS.map((hook) => [hook, []]));

    for (const feature of features) {
        if (typeof feature.data === 'function') dataFactories.push(feature.data);
        assignUnique(merged.computed, feature.computed, 'computed', [{ section: 'methods', values: merged.methods }]);
        assignUnique(merged.watch, feature.watch, 'watch');
        assignUnique(merged.methods, feature.methods, 'methods', [{ section: 'computed', values: merged.computed }]);
        for (const hook of HOOKS) if (typeof feature[hook] === 'function') hooks[hook].push(feature[hook]);
    }

    const instanceMembers = [
        { section: 'computed', values: merged.computed },
        { section: 'methods', values: merged.methods },
    ];
    merged.data = function data() {
        const state = {};
        for (const factory of dataFactories) assignUnique(state, factory.call(this), 'data', instanceMembers);
        return state;
    };

    for (const hook of HOOKS) {
        if (hooks[hook].length === 0) continue;
        merged[hook] = function runHooks() {
            for (const fn of hooks[hook]) fn.call(this);
        };
    }

    return merged;
}
