// Write side: Taskwarrior commands that modify tasks.

export class TaskCommandService {
    constructor(apiClient) {
        this.apiClient = apiClient;
    }

    async addTask(taskArgs, annotation) {
        if (Array.isArray(taskArgs)) {
            const args = taskArgs.map((value) => String(value ?? '')).filter((value) => value.length > 0);
            if (args.length === 0) return { success: false, output: '', error: 'No task description provided' };
            return await this.apiClient.execute(['add', ...args], annotation);
        }

        return await this.apiClient.execute(`add ${String(taskArgs || '').trim()}`, annotation);
    }

    async modifyTask(taskUuid, ...modifications) {
        const uuid = String(taskUuid || '').trim();
        if (!uuid) return { success: false, output: '', error: 'No task ID provided' };

        const mods = modifications
            .flat()
            .map((value) => String(value || '').trim())
            .filter(Boolean);

        if (mods.length === 0) {
            return { success: false, output: '', error: 'No modifications provided' };
        }

        return await this.apiClient.execute([uuid, 'modify', ...mods]);
    }

    async modifyTasks(taskUuids, modifications, config = []) {
        const uuids = Array.isArray(taskUuids) ? taskUuids.map((uuid) => String(uuid || '').trim()).filter(Boolean) : [];
        const configArgs = Array.isArray(config) ? config.map((value) => String(value || '').trim()).filter(Boolean) : [];
        if (uuids.length === 0) {
            return { success: false, output: '', error: 'No task IDs provided' };
        }

        if (Array.isArray(modifications)) {
            const mods = modifications.map((value) => String(value || '').trim()).filter(Boolean);
            if (mods.length === 0) {
                return { success: false, output: '', error: 'No modifications provided' };
            }
            return await this.apiClient.execute([...configArgs, ...uuids, 'mod', ...mods]);
        }

        const mods = String(modifications || '').trim();
        if (!mods) {
            return { success: false, output: '', error: 'No modifications provided' };
        }

        return configArgs.length > 0
            ? await this.apiClient.execute([...configArgs, ...uuids, 'mod', mods])
            : await this.apiClient.execute(`${uuids.join(' ')} mod ${mods}`);
    }

    async completeTask(taskUuid) {
        return await this.apiClient.execute([String(taskUuid), 'done']);
    }

    async markPending(taskUuid) {
        return await this.apiClient.execute([String(taskUuid), 'mod', 'status:pending']);
    }

    async deleteTask(taskUuid) {
        return await this.apiClient.execute([String(taskUuid), 'delete']);
    }

    async annotateTask(taskUuid, annotationText) {
        return await this.apiClient.execute([String(taskUuid), 'annotate', String(annotationText)]);
    }

    async denotateTask(taskUuid, pattern) {
        return await this.apiClient.execute([String(taskUuid), 'denotate', String(pattern)]);
    }

    async undo() {
        return await this.apiClient.execute(['undo']);
    }

    async exportTask(taskUuid) {
        return await this.apiClient.execute([String(taskUuid), 'export']);
    }

    async showTask(taskUuid) {
        return await this.apiClient.execute([String(taskUuid)]);
    }

    async executeCustom(command) {
        return await this.apiClient.execute(command);
    }
}
