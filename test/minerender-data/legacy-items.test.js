import test from 'node:test';
import assert from 'node:assert/strict';
import { legacyItem, validateLegacyItems, validateLegacyItemFixtures } from '../../extractors/minerender-data/legacy-items.js';

function fixture() {
  const data = {
    format: 'data-fixer-legacy-items', baseDataVersion: 101,
    items: { 1: 'minecraft:stone', '1:1': 'minecraft:granite', 276: 'minecraft:diamond_sword', 280: 'minecraft:stick',
      351: 'minecraft:ink_sac', '351:4': 'minecraft:lapis_lazuli', 355: 'minecraft:red_bed', '355:14': 'minecraft:red_bed' },
    variants: [1, 351, 355], durable: [276], fallbacks: { 355: 'minecraft:white_bed' },
    potions: Object.fromEntries(Array.from({ length: 128 }, (_, damage) => [damage, damage === 37 ? 'minecraft:strong_healing' : 'minecraft:water'])),
    spawnEggs: { 50: 'minecraft:creeper_spawn_egg', 100: 'minecraft:horse_spawn_egg' }
  };
  const stack = (id, damage, nativeId, extra = {}) => ({ id, damage, nativeId, registered: true, nativeDamage: null, nativePotion: null, ...extra });
  const stacks = [
    stack(1, 0, 'minecraft:stone'), stack(1, 1, 'minecraft:granite'), stack(1, 100, 'minecraft:stone'),
    stack(276, 15, 'minecraft:diamond_sword', { nativeDamage: 15 }), stack(280, 15, 'minecraft:stick'),
    stack(355, 0, 'minecraft:red_bed'), stack(355, 100, 'minecraft:white_bed'),
    stack(373, 8229, 'minecraft:potion', { nativePotion: 'minecraft:strong_healing' }),
    stack(373, 16421, 'minecraft:splash_potion', { nativePotion: 'minecraft:strong_healing' }),
    stack(8, 0, 'minecraft:flowing_water', { registered: false })
  ];
  const spawnEggs = Array.from({ length: 256 }, (_, damage) => {
    const egg = data.spawnEggs[damage] ?? null;
    return { damage, composed: egg, native: egg ?? 'minecraft:pig_spawn_egg' };
  });
  return { data, samples: { stacks, spawnEggs } };
}

test('numeric IDs resolve variants, durability, potions, and spawn eggs', () => {
  const { data, samples } = fixture();
  assert.equal(validateLegacyItems(data), 8);
  assert.deepEqual(validateLegacyItemFixtures(data, samples), { legacyItemSamples: 10, legacySpawnEggNativeSamples: 256 });
  assert.deepEqual(legacyItem(data, 351, 4), { id: 'minecraft:lapis_lazuli' });
  assert.deepEqual(legacyItem(data, 383, 50), { id: 'minecraft:creeper_spawn_egg' });
  for (const [id, damage] of [[383, 0], [9999, 0], [-1, 0], [1.5, 0], ['1', 0], [1, NaN]]) assert.equal(legacyItem(data, id, damage), undefined);
});

test('invalid legacy item data is rejected', () => {
  for (const [change, pattern] of [
    [data => { data.format = 'other'; }, /Invalid legacy item format/],
    [data => { data.items['01'] = 'minecraft:stone'; }, /Invalid legacy item key/],
    [data => { data.items['276:1'] = 'minecraft:stone'; }, /variant without a base item/],
    [data => { data.items['1:2'] = 'minecraft:stone'; }, /Redundant legacy item variant/],
    [data => { data.items[373] = 'minecraft:potion'; }, /use their own tables/],
    [data => { data.durable.push(1); }, /Invalid durable legacy items/],
    [data => { data.fallbacks[276] = 'minecraft:stone'; }, /Invalid legacy item fallback/],
    [data => { delete data.potions[5]; }, /must cover damage values/],
    [data => { data.variants.push('280'); }, /Invalid legacy item variants/],
    [data => { data.durable.push('280'); }, /Invalid durable legacy items/],
    [data => { data.fallbacks['0355'] = 'minecraft:white_bed'; }, /Invalid legacy item fallback/],
    [data => { data.potions['05'] = data.potions[5]; delete data.potions[5]; }, /must cover damage values/],
    [data => { delete data.spawnEggs[100]; }, /Missing legacy horse spawn egg/],
    [data => { data.spawnEggs[51] = 'minecraft:bone'; }, /Invalid legacy spawn egg/]
  ]) {
    const { data } = fixture();
    change(data);
    assert.throws(() => validateLegacyItems(data), pattern);
  }
});

test('native fixtures reject results that differ from the data fixer', () => {
  for (const [change, pattern] of [
    [samples => { samples.stacks[1].nativeId = 'minecraft:diorite'; }, /Native legacy item differs: 1:1/],
    [samples => { samples.stacks[3].nativeDamage = null; }, /Native legacy item differs: 276:15/],
    [samples => { samples.stacks[7].nativePotion = 'minecraft:healing'; }, /Native legacy item differs: 373:8229/],
    [samples => { samples.spawnEggs[50].native = 'minecraft:pig_spawn_egg'; }, /native conversion: 50/],
    [samples => { Object.assign(samples.spawnEggs[51], { native: 'minecraft:skeleton_spawn_egg', nativeEntity: 'minecraft:skeleton' }); }, /native conversion: 51/],
    [samples => { samples.spawnEggs.pop(); }, /Incomplete native legacy item fixtures/]
  ]) {
    const { data, samples } = fixture();
    change(samples);
    assert.throws(() => validateLegacyItemFixtures(data, samples), pattern);
  }
});
