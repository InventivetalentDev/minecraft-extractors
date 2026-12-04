import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { blockTextureRecords, expandBlocks, listTextures, loadBlockFamilies, validateBlocks } from '../../extractors/entity-models/blocks.js';
import { writeDataset } from '../../extractors/entity-models/lib.js';

const pose = { offset: [0, 0, 0], rotation: [0, 0, 0] };

function model(name, layers = { main: undefined }, parts = []) {
  return {
    id: `minecraft:${name}`,
    transform: [],
    layers: Object.fromEntries(Object.entries(layers).map(([layer, texture]) => [layer, {
      texture: [64, 64],
      ...(texture ? { textureLocation: `minecraft:textures/entity/${texture}.png` } : {}),
      root: { pose, cubes: [], children: Object.fromEntries(parts.map(part => [part, { pose, cubes: [], children: {} }])) },
    }])),
  };
}

const records = [
  model('chest', { main: 'chest/normal' }),
  model('double_chest_left', { main: 'chest/normal_left' }),
  model('double_chest_right', { main: 'chest/normal_right' }),
  model('bed_head', { main: 'bed/red' }),
  model('bed_foot', { main: 'bed/red' }),
  model('skeleton_skull', { main: 'skeleton/skeleton' }),
  model('standing_banner', { main: 'banner_base', flag: 'banner_base' }),
  model('sign/standing/oak', { main: 'signs/oak' }),
  model('copper_golem', { main: 'copper_golem/copper_golem', eyes: 'copper_golem/copper_golem_eyes' }),
  model('copper_golem_star'),
  model('shulker_box', { main: 'shulker/shulker' }),
  model('book', { main: 'enchanting_table_book' }, ['left_lid', 'right_lid', 'left_pages', 'right_pages', 'flip_page1', 'flip_page2']),
];
const facing = { property: 'facing', degrees: { south: 0, west: 270, north: 180, east: 90 } };

test('block families expand to parts, textures and rotations', async () => {
  const index = expandBlocks(await loadBlockFamilies(), records);
  assert.deepEqual(index['minecraft:trapped_chest'], {
    parts: [
      { model: 'minecraft:chest', textureLocation: 'minecraft:textures/entity/chest/trapped.png', when: { type: 'single' } },
      { model: 'minecraft:double_chest_left', textureLocation: 'minecraft:textures/entity/chest/trapped_left.png', when: { type: 'left' } },
      { model: 'minecraft:double_chest_right', textureLocation: 'minecraft:textures/entity/chest/trapped_right.png', when: { type: 'right' } },
    ],
    rotation: facing,
  });
  assert.deepEqual(index['minecraft:chest'].parts[0], { model: 'minecraft:chest', when: { type: 'single' } });
  assert.deepEqual(index['minecraft:waxed_exposed_copper_chest'].parts[1].textureLocation, 'minecraft:textures/entity/chest/copper_exposed_left.png');
  assert.deepEqual(index['minecraft:red_bed'].parts, [
    { model: 'minecraft:bed_head', when: { part: 'head' } },
    { model: 'minecraft:bed_foot', when: { part: 'foot' } },
  ]);
  assert.equal(index['minecraft:blue_bed'].parts[1].textureLocation, 'minecraft:textures/entity/bed/blue.png');
  assert.deepEqual(index['minecraft:skeleton_skull'], { parts: [{ model: 'minecraft:skeleton_skull' }], rotation: { property: 'rotation', step: -22.5 } });
  assert.deepEqual(index['minecraft:skeleton_wall_skull'], {
    parts: [{ model: 'minecraft:skeleton_skull' }],
    rotation: { property: 'facing', degrees: { north: 0, east: 270, south: 180, west: 90 } },
    translation: [0, 4, 4],
  });
  assert.deepEqual(index['minecraft:white_banner'].parts, [{ model: 'minecraft:standing_banner' }, { model: 'minecraft:standing_banner', layer: 'flag' }]);
  assert.deepEqual(index['minecraft:waxed_exposed_copper_golem_statue'], {
    parts: [
      { model: 'minecraft:copper_golem', textureLocation: 'minecraft:textures/entity/copper_golem/exposed_copper_golem.png',
        transform: [{ translate: [8, 0, 8] }, { rotate: [0, 3.1415927, 3.1415927] }, { translate: [0, -24, 0] }], when: { copper_golem_pose: 'standing' } },
      { model: 'minecraft:copper_golem_star', textureLocation: 'minecraft:textures/entity/copper_golem/exposed_copper_golem.png', when: { copper_golem_pose: 'star' } },
    ],
    rotation: facing,
  });
  const renamed = expandBlocks(await loadBlockFamilies(), records, undefined,
    listTextures(['assets/minecraft/textures/entity/copper_golem/copper_golem_exposed.png', 'assets/minecraft/blockstates/chest.json']));
  assert.equal(renamed['minecraft:exposed_copper_golem_statue'].parts[0].textureLocation, 'minecraft:textures/entity/copper_golem/copper_golem_exposed.png');
  assert.deepEqual(blockTextureRecords({ 'minecraft:blue_bed': index['minecraft:blue_bed'] })[0].layers['part 0'].textureLocation,
    'minecraft:textures/entity/bed/blue.png');
});

test('parts carry the transform and pose that the block state selects', async () => {
  const data = await loadBlockFamilies();
  const index = expandBlocks(data, records);
  const shulker = index['minecraft:red_shulker_box'].parts;
  assert.deepEqual(shulker.map(part => part.when.facing), ['up|undefined', 'down', 'north', 'south', 'west', 'east']);
  assert.deepEqual(shulker[0], { model: 'minecraft:shulker_box', textureLocation: 'minecraft:textures/entity/shulker/shulker_red.png', when: { facing: 'up|undefined' } });
  assert.deepEqual(shulker[2].transform, [{ translate: [8, 8, 8] }, { scale: [0.9995, 0.9995, 0.9995] },
    { rotate: [1.5707964, 0, 0] }, { rotate: [0, 0, 3.1415927] }, { scale: [1, -1, -1] }, { translate: [0, -16, 0] }]);
  assert.deepEqual(index['minecraft:enchanting_table'], {
    parts: [{ model: 'minecraft:book', pose: { left_lid: { offset: [0, 0, -1], rotation: [0, 3.1415927, 0] } } }],
  });
  const [book] = index['minecraft:lectern'].parts;
  assert.deepEqual([book.when, book.transform[0], book.pose.flip_page2], [
    { has_book: 'true' }, { translate: [8, 17, 8] }, { offset: [0.9974911, 0, 0], rotation: [0, -1.2, 0] },
  ]);
  const family = (part, extra) => ({ ...data, families: [{ block: 'lectern', parts: [{ model: 'book', ...part }], ...extra }] });
  assert.throws(() => expandBlocks(family({ transform: 'missing' }), records), /Unknown transform: missing/);
  const raised = expandBlocks({ ...family({ pose: 'raised' }), poses: { raised: { root: pose } } }, records);
  assert.deepEqual(raised['minecraft:lectern'].parts[0].pose, { root: pose });
  assert.throws(() => expandBlocks({ ...family({ pose: 'lid' }), poses: { lid: { lid: pose } } }, records), /minecraft:book has no part lid/);
});

test('families without a model or a block in the version produce no entries', async () => {
  const data = await loadBlockFamilies();
  for (const family of data.families) assert.ok(family.note?.length > 20, `${family.block} needs an evidence note`);
  const index = expandBlocks(data, [records[0], records[7]], new Set(['minecraft:chest', 'minecraft:oak_sign', 'minecraft:red_bed']));
  assert.deepEqual(Object.keys(index), ['minecraft:chest', 'minecraft:oak_sign']);
  assert.deepEqual(index['minecraft:chest'].parts, [{ model: 'minecraft:chest', when: { type: 'single' } }]);
  assert.deepEqual(expandBlocks(data, []), {});
});

test('block index validation rejects malformed entries', () => {
  const entry = () => ({ parts: [{ model: 'minecraft:chest', when: { type: 'left|right' } }], rotation: structuredClone(facing) });
  assert.doesNotThrow(() => validateBlocks({ 'minecraft:chest': entry() }));
  const invalid = [
    index => { index.chest = index['minecraft:chest']; },
    index => { index['minecraft:chest'].parts = []; },
    index => { index['minecraft:chest'].parts[0].model = 'chest'; },
    index => { index['minecraft:chest'].parts[0].layer = 'main'; },
    index => { index['minecraft:chest'].parts[0].textureLocation = 'minecraft:entity/chest.png'; },
    index => { index['minecraft:chest'].parts[0].when = { type: true }; },
    index => { index['minecraft:chest'].parts[0].extra = 1; },
    index => { index['minecraft:chest'].parts[0].transform = [{ translate: [8, 0] }]; },
    index => { index['minecraft:chest'].parts[0].pose = {}; },
    index => { index['minecraft:chest'].parts[0].pose = { lid: { offset: [0, 0, 0] } }; },
    index => { index['minecraft:chest'].rotation.step = -22.5; },
    index => { index['minecraft:chest'].rotation.degrees.south = 360; },
    index => { index['minecraft:chest'].translation = [0, 0, 0]; },
  ];
  for (const change of invalid) {
    const index = { 'minecraft:chest': entry() };
    change(index);
    assert.throws(() => validateBlocks(index), change.toString());
  }
});

test('the dataset writer writes blocks.json and publish accepts it', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'minecraft-entity-models-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const index = { 'minecraft:chest': { parts: [{ model: 'minecraft:chest' }], rotation: facing } };
  await assert.rejects(writeDataset(path.join(directory, 'invalid'), { id: '1.0' }, [records[0]], { blocks: { chest: {} } }), /chest/);
  const output = path.join(directory, 'dataset');
  assert.equal(await writeDataset(output, { id: '1.0' }, [records[0]], { blocks: index }), 1);
  assert.deepEqual(JSON.parse(await readFile(path.join(output, 'blocks.json'), 'utf8')), index);
  assert.deepEqual(JSON.parse(await readFile(path.join(output, '_list.json'), 'utf8')).files, ['blocks.json', 'version.json']);

  const repository = path.join(directory, 'repository');
  const env = { ...process.env, GIT_AUTHOR_NAME: 'test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'test', GIT_COMMITTER_EMAIL: 'test@example.com' };
  const run = (command, args, cwd = repository) => spawnSync(command, args, { cwd, env, encoding: 'utf8' });
  const tooling = path.join(directory, 'tooling');
  await mkdir(tooling);
  const source = fileURLToPath(new URL('../../', import.meta.url));
  for (const file of ['lib', 'tools', 'extractors', 'package.json', '.gitignore']) {
    await cp(path.join(source, file), path.join(tooling, file), { recursive: true });
  }
  for (const checkout of [repository, tooling]) {
    assert.equal(spawnSync('git', ['init', '--quiet', checkout], { encoding: 'utf8' }).status, 0);
    assert.equal(run('git', ['config', 'commit.gpgSign', 'false'], checkout).status, 0);
    assert.equal(run('git', ['add', '--all'], checkout).status, 0);
    assert.equal(run('git', ['commit', '--quiet', '--allow-empty', '-m', 'initial'], checkout).status, 0);
  }
  const publish = path.join(tooling, 'tools/publish.js');
  const published = run(process.execPath, [publish, '--dataset', 'entity-models', '--version', '1.0', '--input', output, '--repository', repository]);
  assert.equal(published.status, 0, published.stderr);
  assert.match(run('git', ['ls-tree', '-r', '--name-only', '1.0']).stdout, /^blocks\.json$/m);
  await writeFile(path.join(output, 'blocks.json'), '{"minecraft:chest":{"parts":[]}}');
  const rejected = run(process.execPath, [publish, '--dataset', 'entity-models', '--version', '1.0', '--input', output, '--repository', repository]);
  assert.notEqual(rejected.status, 0);
  assert.match(rejected.stderr, /minecraft:chest: Expected at least one part/);
});
