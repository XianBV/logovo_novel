import { createHash, randomUUID } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';

export const INCIDENT_TABLE = 'site_runtime_incidents';

export function makeIncident({ operation, source, code, status, error, subject }, now = Date.now()) {
    const detectedAt = new Date(now).toISOString();
    const hour = detectedAt.slice(0, 13);
    const frame = String(error?.stack || '').split('\n').slice(1)
        .map(line => line.match(/[\\/]([a-z][a-z0-9-]*\.js:\d+:\d+)\)?$/i)?.[1])
        .find(Boolean);
    const id = createHash('sha256').update(JSON.stringify([hour, operation, source, code, status, frame, subject]))
        .digest('hex').slice(0, 16);
    return {
        id, detected_at: detectedAt, operation, source, code, status,
        upstream_status: Number.isInteger(error?.upstreamStatus) ? error.upstreamStatus : null,
        location: frame ?? null,
        subject: subject ?? null
    };
}

export function createLocalIncidentDb(filename) {
    let pending = Promise.resolve();
    async function read() {
        try {
            return JSON.parse(await readFile(filename, 'utf8'));
        } catch (error) {
            if (error.code === 'ENOENT') return [];
            throw error;
        }
    }

    return async (_table, query, options) => {
        if (options.method !== 'POST') {
            await pending;
            return (await read()).slice(0, Number(query.limit) || 30);
        }
        const write = pending.then(async () => {
            const rows = await read();
            if (rows.some(row => row.id === options.body.id)) return;
            const temporary = `${filename}.${randomUUID()}.log`;
            await writeFile(temporary, JSON.stringify([options.body, ...rows].slice(0, 200)), { mode: 0o600 });
            await rename(temporary, filename);
        });
        pending = write.catch(() => {});
        await write;
        return [];
    };
}
