/** @jest-environment node */
import fs from 'fs';
import os from 'os';
import path from 'path';
import runtimeSkills from './bundled-skills';

const assets = path.resolve(__dirname, '../../../assets');

test('ships browser and desktop skills and retains account-specific skills', () => {
  const curated = { paths: ['/user/skills/weekly-report'], revision: 'alice' };
  const skills = runtimeSkills(assets, curated);
  expect(skills.paths).toEqual([
    path.join(assets, 'skills/browser'),
    path.join(assets, 'skills/connect-mcp'),
    path.join(assets, 'skills/cua-driver'),
    ...curated.paths,
  ]);
  expect(runtimeSkills(assets).paths).toHaveLength(3);
  expect(
    runtimeSkills(assets, { ...curated, revision: 'bob' }).revision,
  ).not.toBe(skills.revision);
  expect(
    runtimeSkills(assets, {
      paths: ['/user/skills/browser'],
      revision: 'override',
    }).paths,
  ).toEqual([
    path.join(assets, 'skills/connect-mcp'),
    path.join(assets, 'skills/cua-driver'),
    '/user/skills/browser',
  ]);
});

test('reads the resource root supplied by the host and invalidates changed instructions', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bundled-skills-'));
  try {
    expect(runtimeSkills(root).paths).toEqual([]);
    const folder = path.join(root, 'skills/browser');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'SKILL.md'), 'original');
    const before = runtimeSkills(root);
    expect(before.paths).toEqual([folder]);
    fs.writeFileSync(path.join(folder, 'SKILL.md'), 'updated');
    expect(runtimeSkills(root).revision).not.toBe(before.revision);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
