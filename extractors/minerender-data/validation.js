import { validateBlockCulling, validateBlockCullingFixtures } from './block-culling.js';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { assert, object, identifier, isImpliedItemDefault, versionId, DATASETS, OPTIONAL_MANIFEST_DATASETS, sha256, stableStringify } from './lib.js';
import { buildRules, UnsupportedRulesVersionError } from './rules.js';
import { registryCompatibility } from './support.js';
import { validateBlockAppearance, validateAppearanceFixtures } from './block-appearance.js';
import { validateRenames, validateRenameFixtures } from './renames.js';
import { validateLegacyBiomes, validateLegacyBiomeFixtures } from './legacy-biomes.js';
import { validateLegacyItems, validateLegacyItemFixtures } from './legacy-items.js';
import { validateFluidStates, validateFluidFixtures } from './fluid-states.js';
import { validateBlockLighting } from './block-lighting.js';

import { validateItemProperties, validateItemPropertyFixtures } from './item-properties.js';

const integer = (value, minimum, maximum) => Number.isSafeInteger(value) && value >= minimum && value <= maximum;
const color = value => integer(value, 0, 0xffffff);

export function validateRuntime(data, version) {
  assert(data.metadata?.minecraftVersion === version, `Extracted version does not match ${version}`);
  assert(integer(data.metadata.dataVersion, 0, 2147483647), 'Missing numeric Minecraft data version');
  for (const [id, components] of object(data.itemDefaults, 'Item defaults')) {
    identifier(id);
    for (const [component, value] of object(components, `Components of ${id}`)) {
      assert(['minecraft:max_stack_size', 'minecraft:max_damage', 'minecraft:damage', 'minecraft:enchantment_glint_override'].includes(component), `Unexpected default component: ${component}`);
      assert(component === 'minecraft:enchantment_glint_override' ? typeof value === 'boolean'
        : integer(value, component === 'minecraft:damage' ? 0 : 1, component === 'minecraft:max_stack_size' ? 99 : 2147483647), `Invalid ${component} on ${id}`);
    }
    assert(Object.hasOwn(components, 'minecraft:max_stack_size'), `Missing maximum stack size: ${id}`);
  }
  const { effects, potions } = data.potionColors;
  for (const [id, value] of object(effects, 'Effect colors')) { identifier(id); assert(color(value), `Invalid effect color: ${id}`); }
  for (const [id, values] of object(potions, 'Potions')) {
    identifier(id);
    assert(Array.isArray(values), `Invalid effects: ${id}`);
    for (const effect of values) {
      assert(Object.hasOwn(effects, effect.id) && integer(effect.amplifier, 0, 255), `Invalid potion effect: ${id}`);
    }
  }
  for (const [id, properties] of object(data.blockStates, 'Block states')) {
    identifier(id);
    for (const [name, property] of object(properties, `Properties of ${id}`)) {
      assert(/^[a-z0-9_]+$/.test(name), `Invalid property: ${id}/${name}`);
      assert(['boolean', 'int', 'enum'].includes(property.type) && typeof property.valueType === 'string', `Invalid property type: ${id}/${name}`);
      assert(Array.isArray(property.values) && property.values.length > 0 && property.values.includes(property.default), `Invalid property default: ${id}/${name}`);
      const expected = property.type === 'int' ? 'number' : property.type === 'boolean' ? 'boolean' : 'string';
      assert(property.values.every(value => typeof value === expected && (expected !== 'number' || Number.isInteger(value)))
        && new Set(property.values).size === property.values.length, `Invalid property values: ${id}/${name}`);
    }
  }
  for (const [id, rule] of object(data.fluids, 'Fluid blocks')) {
    assert(Object.hasOwn(data.blockStates, id) && ['water', 'lava'].includes(rule.kind) && typeof rule.renderModel === 'boolean', `Invalid fluid rule: ${id}`);
    if (rule.levelProperty !== undefined) assert(Object.hasOwn(data.blockStates[id], rule.levelProperty), `Unknown fluid level property: ${id}`);
  }
  const dyes = object(data.dyes, 'Dyes');
  assert(dyes.length === 16 && new Set(dyes.map(([, dye]) => dye.id)).size === 16, 'Expected 16 distinct dyes');
  for (const [name, dye] of dyes) assert(integer(dye.id, 0, 15) && [dye.textureDiffuseColor, dye.fireworkColor, dye.textColor].every(color), `Invalid dye: ${name}`);
  for (const values of [data.itemDefaults, effects, potions, data.blockStates, data.fluids]) assert(Object.keys(values).length > 0, 'Extracted dataset is empty');
  if (data.blockAppearance !== undefined) validateBlockAppearance(data.blockAppearance, data.blockStates);
  if (data.itemProperties !== undefined) validateItemProperties(data.itemProperties, data.itemDefaults);
  if (data.legacyBiomes !== undefined) validateLegacyBiomes(data.legacyBiomes);
  if (data.legacyItems !== undefined) validateLegacyItems(data.legacyItems);
  if (data.renames !== undefined) validateRenames(data.renames, data.blockStates, data.metadata.dataVersion);
  if (data.fluidStates !== undefined) validateFluidStates(data.fluidStates, data.blockStates);
  if (data.blockLighting !== undefined) validateBlockLighting(data.blockLighting, data.blockStates);
  if (data.blockCulling !== undefined) {
    assert(data.fluidStates, 'Block culling requires fluid state data');
    validateBlockCulling(data.blockCulling, data.blockStates);
  }
}

export function effectColor(effects, colors, legacy = false) {
  let weight = 0, red = 0, green = 0, blue = 0;
  // PotionUtils accumulates normalized RGB channels as Java floats.
  const add = (total, value) => legacy ? Math.fround(total + Math.fround(value / 255)) : total + value;
  for (const effect of effects) {
    if (effect.show_particles === false) continue;
    const value = colors[effect.id], contribution = effect.amplifier + 1;
    assert(color(value), `Unknown effect color: ${effect.id}`);
    weight += contribution;
    red = add(red, (value >> 16 & 255) * contribution);
    green = add(green, (value >> 8 & 255) * contribution);
    blue = add(blue, (value & 255) * contribution);
  }
  if (!weight) return legacy ? (effects.length ? 0 : 3694022) : null;
  const channel = value => Math.floor(legacy ? Math.fround(Math.fround(value / weight) * 255) : value / weight);
  return channel(red) << 16 | channel(green) << 8 | channel(blue);
}

export function validateFixtures(data, fixture) {
  assert(fixture.minecraftVersion === data.metadata.minecraftVersion, 'Native fixture version mismatch');
  const { legacyPotionColors, durabilityBars } = registryCompatibility(data.metadata.minecraftVersion);
  if (fixture.capabilities !== undefined || !durabilityBars) {
    assert(fixture.capabilities?.itemBars === durabilityBars, 'Native durability bar capability does not match the Minecraft version');
  }
  let stacks = 0;
  assert(Object.keys(fixture.items).length === Object.keys(data.itemDefaults).length, 'Incomplete native item fixtures');
  for (const [id, samples] of object(fixture.items, 'Item fixtures')) {
    const defaults = data.itemDefaults[id];
    assert(defaults && Array.isArray(samples) && samples.length, `Invalid item fixture: ${id}`);
    const maximum = defaults['minecraft:max_damage'] ?? 0;
    const expected = [1, 8, 16, 32, 64].map(count => ({ count, damage: defaults['minecraft:damage'] ?? 0 }));
    if (maximum > 0) expected.push({ count: 1, damage: Math.floor(maximum / 2) }, { count: 1, damage: maximum });
    assert(samples.length === expected.length, `Incomplete native stack samples: ${id}`);
    for (const [index, sample] of samples.entries()) {
      if (!durabilityBars) assert(['barVisible', 'barWidth', 'barColor'].every(name => !Object.hasOwn(sample, name)), `Unexpected native durability bar sample: ${id}`);
      if (id === 'minecraft:air') continue;
      assert(sample.maxStackSize === defaults['minecraft:max_stack_size'] && sample.maxDamage === (defaults['minecraft:max_damage'] ?? 0), `Native item defaults differ: ${id}`);
      assert(sample.count === expected[index].count && sample.damage === expected[index].damage, `Native stack count or damage differs: ${id}`);
      if (maximum > 0 && durabilityBars) {
        const damageFraction = Math.fround(Math.fround(Math.fround(sample.damage) * 13) / Math.fround(maximum));
        const width = Math.max(0, Math.min(13, Math.round(Math.fround(13 - damageFraction))));
        assert(sample.barVisible === (sample.damage > 0) && sample.barWidth === width, `Native durability bar differs: ${id}`);
      }
      stacks++;
    }
  }
  assert(Object.keys(fixture.potions).length === Object.keys(data.potionColors.potions).length, 'Incomplete native potion fixtures');
  for (const [id, expected] of object(fixture.potions, 'Potion fixtures')) {
    assert(effectColor(data.potionColors.potions[id], data.potionColors.effects, legacyPotionColors) === expected, `Native potion color differs: ${id}`);
  }
  for (const entry of fixture.effectMixtures) assert(effectColor(entry.effects, data.potionColors.effects, legacyPotionColors) === entry.color, 'Native mixed-effect color differs');
  const checks = { itemSamples: stacks, potionColors: Object.keys(fixture.potions).length, effectMixtures: fixture.effectMixtures.length };
  if (data.blockAppearance !== undefined) Object.assign(checks, validateAppearanceFixtures(data.blockAppearance, data.blockStates, fixture.blockAppearance));
  if (data.itemProperties !== undefined) Object.assign(checks, validateItemPropertyFixtures(data.itemProperties, fixture.itemProperties));
  if (data.legacyBiomes !== undefined) Object.assign(checks, validateLegacyBiomeFixtures(data.legacyBiomes, fixture.legacyBiomes));
  if (data.legacyItems !== undefined) Object.assign(checks, validateLegacyItemFixtures(data.legacyItems, fixture.legacyItems));
  if (data.renames !== undefined) Object.assign(checks, validateRenameFixtures(data.renames, fixture.renames, data.blockStates, data.metadata.dataVersion));
  if (data.fluidStates !== undefined) Object.assign(checks, validateFluidFixtures(data.fluidStates, data.blockStates, fixture.fluidStates));
  if (data.blockCulling !== undefined) Object.assign(checks, validateBlockCullingFixtures(data.blockCulling, data.blockStates, data.fluidStates, fixture.blockCulling));
  if (!durabilityBars) checks.unavailableChecks = { durabilityBars: 'Minecraft 1.16.5 does not expose native durability bar methods.' };
  return checks;
}

export async function validateDirectory(directory, expectedVersion) {
  const files = (await readdir(directory, { withFileTypes: true }));
  assert(files.every(file => file.isFile() && file.name.endsWith('.json')), 'Dataset directory must contain only JSON files');
  const read = async file => JSON.parse(await readFile(path.join(directory, file), 'utf8'));
  const manifest = await read('manifest.json');
  versionId(manifest.minecraftVersion);
  if (expectedVersion) assert(manifest.minecraftVersion === expectedVersion, 'Published dataset version mismatch');
  assert(manifest.schemaVersion === 1, 'Unsupported dataset schema');
  assert(manifest.source?.client?.sha1?.match(/^[a-f0-9]{40}$/) && manifest.extractor?.sha256?.match(/^[a-f0-9]{64}$/), 'Missing dataset provenance');
  const version = await read('version.json');
  assert(version.id === manifest.minecraftVersion && version.sha1 === manifest.source.metadata?.sha1
    && version.url === manifest.source.metadata?.url && /^[a-f0-9]{40}$/.test(version.sha1), 'Mojang version metadata mismatch');
  for (const name of ['client', 'metadata', 'mappings']) {
    const source = manifest.source[name];
    if (name === 'mappings' && source === undefined) continue;
    assert(source && /^[a-f0-9]{40}$/.test(source.sha1) && typeof source.url === 'string' && source.url.startsWith('https://'), `Invalid ${name} provenance`);
  }
  if (manifest.source.mappings) assert(typeof manifest.source.remapper?.version === 'string'
    && /^[a-f0-9]{40}$/.test(manifest.source.remapper.sha1), 'Missing remapper provenance');
  const unavailable = Object.fromEntries(object(manifest.unavailable, 'Unavailable datasets'));
  for (const [name, reason] of Object.entries(unavailable)) {
    assert(Object.hasOwn(DATASETS, name) && typeof reason === 'string' && reason.length > 0
      && !Object.hasOwn(manifest.datasets, name), `Invalid unavailable dataset: ${name}`);
  }
  for (const name of Object.keys(DATASETS).filter(name => !OPTIONAL_MANIFEST_DATASETS.includes(name))) {
    assert(Object.hasOwn(manifest.datasets, name) || Object.hasOwn(unavailable, name), `Unreported dataset: ${name}`);
  }
  const allowed = new Set(['manifest.json', 'version.json', '_list.json']);
  const runtime = { metadata: { minecraftVersion: manifest.minecraftVersion, dataVersion: manifest.dataVersion } };
  for (const [name, entry] of object(manifest.datasets, 'Dataset manifest')) {
    assert(DATASETS[name] === entry.file, `Unexpected dataset: ${name}`);
    assert(!allowed.has(entry.file), `Duplicate dataset file: ${entry.file}`);
    allowed.add(entry.file);
    const bytes = await readFile(path.join(directory, entry.file));
    assert(sha256(bytes) === entry.sha256 && bytes.length === entry.bytes, `Dataset checksum mismatch: ${entry.file}`);
    runtime[name] = JSON.parse(bytes);
  }
  assert(files.length === allowed.size && files.every(file => allowed.has(file.name)), 'Unlisted dataset files');
  const list = await read('_list.json');
  assert(Array.isArray(list.directories) && list.directories.length === 0 && JSON.stringify(list.files) === JSON.stringify([...allowed].filter(file => file !== '_list.json').sort()), 'Invalid directory index');
  validateRuntime(runtime, manifest.minecraftVersion);
  assert(Object.values(runtime.itemDefaults).every(components => !isImpliedItemDefault(components)),
    'item-defaults.json must omit items whose only default is a stack size of 64');
  let rules;
  try { rules = await buildRules(manifest.minecraftVersion, runtime.blockStates); }
  catch (error) { if (!(error instanceof UnsupportedRulesVersionError)) throw error; }
  for (const name of ['blockTints', 'legacyBlocks']) {
    assert(rules ? stableStringify(runtime[name]) === stableStringify(rules[name]) : !Object.hasOwn(runtime, name), `Unreviewed or mismatched dataset: ${name}`);
    if (rules) assert(stableStringify(manifest.datasets[name].provenance) === stableStringify(rules.provenance[name]), `Reviewed provenance mismatch: ${name}`);
  }
  return manifest;
}
