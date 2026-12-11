// Merges feature option fragments ({ data, computed, watch, methods }) into
// one root component options object. Duplicate keys are wiring mistakes.
const SECTIONS = ['computed', 'watch', 'methods'];

function assignUnique(target, source, section) {
    for (const [key, value] of Object.entries(source || {})) {
        if (Object.prototype.hasOwnProperty.call(target, key)) {
            throw new Error(`Duplicate ${section} key: ${key}`);
        }
        target[key] = value;
    }
}

export function composeFeatures(features) {
    const merged = { computed: {}, watch: {}, methods: {} };
    const dataFactories = [];

    for (const feature of features) {
        if (typeof feature.data === 'function') dataFactories.push(feature.data);
        for (const section of SECTIONS) assignUnique(merged[section], feature[section], section);
    }

    merged.data = function data() {
        const state = {};
        for (const factory of dataFactories) assignUnique(state, factory.call(this), 'data');
        return state;
    };

    return merged;
}
