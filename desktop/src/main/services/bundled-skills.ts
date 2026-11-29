import fs from 'fs';
import path from 'path';
import { createHash } from 'crypto';
import type { CuratedSkill } from '../../shared/workflow-training';

export function listBundledSkills(
  assetsRoot?: string,
): { skill: CuratedSkill; directory: string }[] {
  if (!assetsRoot) return [];
  return runtimeSkills(assetsRoot).paths.map((directory) => {
    const markdown = fs.readFileSync(path.join(directory, 'SKILL.md'), 'utf8');
    const name = path.basename(directory);
    // Bundled frontmatter uses a single plain-text description line.
    const description = /^description: (.+)$/m.exec(markdown)?.[1];
    if (!description)
      throw new Error(`Missing description for bundled skill ${name}.`);
    return {
      directory,
      skill: {
        id: `bundled:${name}`,
        name,
        description,
        markdown,
        instructions: markdown
          .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '')
          .trim(),
        files: [],
        savedAt: '',
      },
    };
  });
}

/** Bundled skills accompany the app in development and in extraResources. */
export default function runtimeSkills(
  assetsRoot: string,
  curated?: { paths: string[]; revision: string },
) {
  const overrides = new Set(
    curated?.paths.map((folder) => path.basename(folder)),
  );
  const bundled = ['browser', 'connect-mcp', 'cua-driver']
    .filter((name) => !overrides.has(name))
    .map((name) => path.join(assetsRoot, 'skills', name))
    .filter((folder) => fs.existsSync(path.join(folder, 'SKILL.md')));
  return {
    paths: [...bundled, ...(curated?.paths ?? [])],
    revision: createHash('sha256')
      .update(
        JSON.stringify([
          bundled.map((folder) => [
            folder,
            fs.readFileSync(path.join(folder, 'SKILL.md'), 'utf8'),
          ]),
          curated,
        ]),
      )
      .digest('hex'),
  };
}
