// Read side: loads, sorts and groups tasks; caches report names and config lookups.

import { parseReportSortCriteria, sortTasksByReportSort } from '../lib/report-sort.js';
import { sanitizeTaskCommandArg, stripOuterQuotes } from '../lib/task-args.js';

export class TaskQueryService {
    constructor(apiClient) {
        this.apiClient = apiClient;
        this.groupSortValueOrders = new Map();

        this.reportCache = {
            value: null,
            expiresAt: 0,
        };
    }

    async getReportNamesCached(ttlMs = 15000) {
        const now = Date.now();
        if (this.reportCache.value && this.reportCache.expiresAt > now) {
            return this.reportCache.value;
        }

        // Only cache successful responses; on failure fall back to the last known names.
        let result;
        try {
            result = await this.apiClient.getReports();
        } catch {
            return this.reportCache.value || new Set();
        }
        if (!result?.success || !Array.isArray(result.reports)) {
            return this.reportCache.value || new Set();
        }

        const set = new Set(result.reports.map((value) => String(value || '').trim()).filter(Boolean));

        this.reportCache = {
            value: set,
            expiresAt: now + ttlMs,
        };

        return set;
    }

    async getTaskConfig(key) {
        const configKey = String(key || '').trim();
        if (!configKey) return null;

        const result = await this.apiClient.execute(`rc.hooks=0 _get rc.${sanitizeTaskCommandArg(configKey)}`);
        // undefined = request failed, null = not configured.
        if (!result?.success) return undefined;

        const output = String(result?.output || '').trim();
        if (!output) return null;

        // Taskwarrior may return quoted values.
        return stripOuterQuotes(output);
    }

    async getGroupOrderForField(field) {
        const groupBy = String(field || '').trim();
        if (!groupBy) return null;

        if (this.groupSortValueOrders.has(groupBy)) {
            return this.groupSortValueOrders.get(groupBy);
        }

        const configKey = `uda.${groupBy}.values`;
        let order = null;

        try {
            const raw = await this.getTaskConfig(configKey);
            // Do not cache failed lookups; retry on the next call.
            if (raw === undefined) return null;
            if (raw) {
                const values = raw
                    .split(',')
                    .map((value) => String(value || '').trim())
                    .filter(Boolean);

                if (values.length > 0) {
                    order = values;
                }
            }
        } catch {
            return null;
        }

        this.groupSortValueOrders.set(groupBy, order);
        return order;
    }

    async groupTasks(tasks, groupBy) {
        if (!groupBy || groupBy === 'none') {
            return [{ key: null, name: null, tasks }];
        }

        const groups = new Map();

        for (const task of tasks) {
            let groupKeys = [];

            switch (groupBy) {
                case 'project':
                    groupKeys = [task?.project || '(No Project)'];
                    break;

                case 'priority':
                    groupKeys = [task?.priority || '(No Priority)'];
                    break;

                case 'status':
                    groupKeys = [task?.status || 'unknown'];
                    break;

                case 'tags':
                    if (Array.isArray(task?.tags) && task.tags.length > 0) {
                        groupKeys = task.tags;
                    } else {
                        groupKeys = ['(No Tags)'];
                    }
                    break;

                default:
                    // For UDAs or other fields, use the field value directly
                    groupKeys = [task?.[groupBy] || `(No ${groupBy})`];
                    break;
            }

            for (const groupKey of groupKeys) {
                if (!groups.has(groupKey)) {
                    groups.set(groupKey, []);
                }
                groups.get(groupKey).push(task);
            }
        }

        const result = [];
        for (const [key, groupTasks] of groups.entries()) {
            result.push({
                key,
                name: String(key),
                tasks: groupTasks,
            });
        }

        const groupOrder = await this.getGroupOrderForField(groupBy);
        const indexFor = (name) => {
            if (!Array.isArray(groupOrder)) return null;
            const idx = groupOrder.findIndex((entry) => String(entry) === String(name));
            return idx >= 0 ? idx : null;
        };

        // Sort groups by configured UDA order when available, otherwise alphabetically.
        // Unknown keys fall back to alphabetical and are put after the known ones.
        result.sort((a, b) => {
            const aName = String(a.name || '');
            const bName = String(b.name || '');

            const aIdx = indexFor(aName);
            const bIdx = indexFor(bName);

            if (aIdx !== null && bIdx !== null) return aIdx - bIdx;
            if (aIdx !== null) return -1;
            if (bIdx !== null) return 1;

            return aName.localeCompare(bName);
        });

        return result;
    }

    async getTasks(filterOrReport, groupBy = null) {
        // Preserve "" as a valid filter expression (meaning "export all").
        // Only default to "next" when no argument was provided.
        const normalized = filterOrReport === undefined ? 'next' : String(filterOrReport || '').trim();

        const tokens = normalized ? normalized.split(/\s+/).filter(Boolean) : [];

        const reportNames = normalized && tokens.length > 0
            ? await this.getReportNamesCached()
            : new Set();

        let report = null;
        let filterTokens = tokens;
        if (tokens.length > 0) {
            const maybeReport = tokens[tokens.length - 1];
            if (reportNames.has(maybeReport)) {
                report = maybeReport;
                filterTokens = tokens.slice(0, -1);
            }
        }

        const argsFilterPart = filterTokens.length > 0 ? `${filterTokens.join(' ')} ` : '';
        const args = report ? `${argsFilterPart}export ${report}` : (normalized ? `${normalized} export` : 'export');

        const result = await this.apiClient.execute(args);

        if (!result?.success) {
            throw new Error(result?.error || 'Failed to load tasks');
        }

        const rawOutput = String(result?.output || '');
        if (!rawOutput.trim()) return { tasks: [], groups: [] };

        try {
            let tasks = JSON.parse(rawOutput);
            if (!Array.isArray(tasks)) {
                tasks = tasks ? [tasks] : [];
            }

            // Taskwarrior's JSON export does not necessarily preserve report sorting.
            // If we invoked a report: apply report sort settings manually.
            // Otherwise default to urgency desc.
            if (tasks.length > 1) {
                if (report) {
                    const sortConfigRaw = await this.getTaskConfig(`report.${report}.sort`);
                    const sortConfig = String(sortConfigRaw || '').trim();
                    if (sortConfig) {
                        const valueOrders = {};
                        if (parseReportSortCriteria(sortConfig).some((entry) => entry.field === 'priority')) {
                            valueOrders.priority = (await this.getGroupOrderForField('priority')) || ['H', 'M', 'L'];
                        }
                        tasks = sortTasksByReportSort(tasks, sortConfig, valueOrders);
                    }
                }

                if (!report) {
                    tasks = tasks.slice().sort((a, b) => {
                        const aUrg = Number(a?.urgency) || 0;
                        const bUrg = Number(b?.urgency) || 0;
                        return bUrg - aUrg;
                    });
                }
            }

            const groups = await this.groupTasks(tasks, groupBy);
            return { tasks, groups };
        } catch (error) {
            throw new Error(`Failed to parse task export JSON: ${error.message}`);
        }
    }
}
