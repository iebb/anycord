import path from 'node:path';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { preferences } from './preferences.js';

export function devicePreferences(directory) {
  const file = path.join(directory, 'preferences.json');
  let pending = Promise.resolve();
  return {
    async read() {
      await pending;
      try { return preferences(JSON.parse(await readFile(file, 'utf8'))); }
      catch (error) {
        if (error.code === 'ENOENT' || error instanceof SyntaxError) return preferences();
        throw error;
      }
    },
    write(input) {
      const value = preferences(input);
      const save = pending.then(async () => {
        await writeFile(file + '.tmp', JSON.stringify(value), { mode: 0o600 });
        await rename(file + '.tmp', file);
        return value;
      });
      pending = save.catch(() => {});
      return save;
    },
  };
}
