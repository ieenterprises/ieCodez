import { BRIDGE_HTTP } from './plugins';

const DISABLED_ENGINES_KEY = 'iecodez_disabled_engines_v1';

export function loadDisabledEngines() {
    try {
        const raw = localStorage.getItem(DISABLED_ENGINES_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
        return [];
    }
}

export function saveDisabledEngines(ids) {
    try {
        localStorage.setItem(DISABLED_ENGINES_KEY, JSON.stringify([...new Set(ids.map(String))]));
    } catch {
        // ignore storage errors
    }
}

export function isEngineEnabled(id, disabledIds = loadDisabledEngines()) {
    return !disabledIds.includes(String(id));
}

export function setEngineEnabled(id, enabled) {
    const key = String(id);
    const current = loadDisabledEngines().filter(x => x !== key);
    if (!enabled) current.push(key);
    saveDisabledEngines(current);
    return current;
}

export async function fetchEnginesStatus() {
    const res = await fetch(`${BRIDGE_HTTP}/api/engines`);
    const data = await res.json();
    if (!data?.ok || !Array.isArray(data.engines)) {
        return { engines: [], readyCount: 0, totalCount: 0 };
    }
    return {
        engines: data.engines,
        readyCount: Number(data.readyCount) || 0,
        totalCount: Number(data.totalCount) || data.engines.length,
    };
}
