import { assert, identifier, object } from './lib.js';

const POTION = 373, SPAWN_EGG = 383, SPLASH = 16384;
const KEY = /^(0|[1-9][0-9]*)(?::(0|[1-9][0-9]*))?$/;

const idList = (data, ids) => Array.isArray(ids) && ids.every(id => Number.isSafeInteger(id) && Object.hasOwn(data.items, id))
  && new Set(ids).size === ids.length;

// Mirrors the vanilla conversion that the dataset records; MineRender's legacy item lookup follows the same rules.
export function legacyItem(data, id, damage = 0) {
  if (!Number.isSafeInteger(id) || !Number.isSafeInteger(damage)) return undefined;
  if (id === POTION) {
    const potion = data.potions[damage & 127];
    return potion && { id: (damage & SPLASH) === SPLASH ? 'minecraft:splash_potion' : 'minecraft:potion', potion };
  }
  if (id === SPAWN_EGG) {
    const egg = data.spawnEggs[damage & 255];
    return egg && { id: egg };
  }
  const base = data.items[id];
  if (!base) return undefined;
  if (data.variants.includes(id)) return { id: damage === 0 ? base : data.items[`${id}:${damage}`] ?? data.fallbacks[id] ?? base };
  return damage !== 0 && data.durable.includes(id) ? { id: base, damage } : { id: base };
}

export function validateLegacyItems(data) {
  assert(data?.format === 'data-fixer-legacy-items' && data.baseDataVersion === 101, 'Invalid legacy item format');
  const items = object(data.items, 'Legacy items');
  assert(items.length > 0, 'Empty legacy items');
  for (const [key, id] of items) {
    const match = KEY.exec(key);
    assert(match && Number(match[1]) <= 32767 && (match[2] === undefined || Number(match[2]) <= 32767), `Invalid legacy item key: ${key}`);
    assert(![POTION, SPAWN_EGG].includes(Number(match[1])), `Potions and spawn eggs use their own tables: ${key}`);
    identifier(id);
    if (match[2] !== undefined) {
      assert(data.variants.includes(Number(match[1])) && Object.hasOwn(data.items, match[1]), `Legacy item variant without a base item: ${key}`);
      assert(id !== (data.fallbacks[match[1]] ?? data.items[match[1]]), `Redundant legacy item variant: ${key}`);
    }
  }
  assert(idList(data, data.variants), 'Invalid legacy item variants');
  assert(idList(data, data.durable) && !data.durable.some(id => data.variants.includes(id)), 'Invalid durable legacy items');
  for (const [key, id] of object(data.fallbacks, 'Legacy item fallbacks')) {
    assert(KEY.test(key) && data.variants.includes(Number(key)) && id !== data.items[key], `Invalid legacy item fallback: ${key}`);
    identifier(id);
  }
  const potions = object(data.potions, 'Legacy potions');
  assert(potions.length === 128 && potions.every(([key]) => KEY.test(key) && Number(key) < 128), 'Legacy potions must cover damage values 0-127');
  for (const [, potion] of potions) identifier(potion);
  for (const [key, egg] of object(data.spawnEggs, 'Legacy spawn eggs')) {
    assert(KEY.test(key) && !key.includes(':') && Number(key) < 256, `Invalid legacy spawn egg key: ${key}`);
    identifier(egg);
    assert(egg.endsWith('_spawn_egg'), `Invalid legacy spawn egg: ${egg}`);
  }
  // The horse is the only egg whose legacy entity name needs a rename before EntityIdFix.
  assert(data.spawnEggs[100] === 'minecraft:horse_spawn_egg', 'Missing legacy horse spawn egg');
  return items.length;
}

export function validateLegacyItemFixtures(data, fixture) {
  validateLegacyItems(data);
  assert(Array.isArray(fixture?.stacks) && fixture.stacks.length > 0 && Array.isArray(fixture.spawnEggs) && fixture.spawnEggs.length === 256,
    'Incomplete native legacy item fixtures');
  for (const sample of fixture.stacks) {
    const actual = legacyItem(data, sample.id, sample.damage);
    assert(typeof sample.registered === 'boolean', `Invalid native legacy item sample: ${sample.id}:${sample.damage}`);
    const expected = !sample.registered ? undefined
      : { id: sample.nativeId, ...(sample.nativePotion !== null && sample.nativePotion !== undefined && { potion: sample.nativePotion }),
        ...(sample.nativeDamage !== null && sample.nativeDamage !== undefined && { damage: sample.nativeDamage }) };
    assert(JSON.stringify(actual) === JSON.stringify(expected), `Native legacy item differs: ${sample.id}:${sample.damage}`);
  }
  let nativeEggs = 0;
  for (const sample of fixture.spawnEggs) {
    assert((data.spawnEggs[sample.damage] ?? null) === sample.composed, `Legacy spawn egg differs from its composed conversion: ${sample.damage}`);
    if (sample.native === null) continue;
    nativeEggs++;
    // Where the full conversion succeeds, mapped eggs must agree with it; unmapped ones convert to a default egg, not their entity's own.
    assert(sample.composed !== null ? sample.native === sample.composed : sample.native !== `${sample.nativeEntity}_spawn_egg`, `Legacy spawn egg differs from the native conversion: ${sample.damage}`);
  }
  return { legacyItemSamples: fixture.stacks.length, legacySpawnEggNativeSamples: nativeEggs };
}
