const test = require('node:test');
const assert = require('node:assert');
const ED = require('./load');

const memory = (saved = {}) => ({ saved, getItem: k => (k in saved ? saved[k] : null), setItem(k, v) { saved[k] = v; } });
const NEW_PLAYER = { vehicle: 'car', course: 'semi', automatic: false, mode: 1, cockpitView: false, helpHidden: false, shadows: null };

test('a new player gets the usual start', () => {
  assert.deepStrictEqual(new ED.Choices(memory()).values, NEW_PLAYER);
  assert.deepStrictEqual(new ED.Choices(null).values, NEW_PLAYER, 'without storage too');
});

test('every choice is there again on the next visit', () => {
  const storage = memory();
  const mine = { vehicle: 'truck', course: 'ocean', automatic: true, mode: 2, cockpitView: true, helpHidden: true, shadows: false };
  const first = new ED.Choices(storage);
  for (const [name, value] of Object.entries(mine)) first.set(name, value);
  assert.deepStrictEqual(new ED.Choices(storage).values, mine);
});

test('damaged or outdated saved choices fall back one by one, and never break the game', () => {
  for (const bad of ['{', 'null', '7', '"car"', '[]', '{}']) {
    assert.deepStrictEqual(new ED.Choices(memory({ [ED.CHOICES_STORAGE_KEY]: bad })).values, NEW_PLAYER, bad);
  }
  const mixed = JSON.stringify({ vehicle: 'constructor', course: 'moon', automatic: 'yes', mode: 3, cockpitView: true });
  assert.deepStrictEqual(new ED.Choices(memory({ [ED.CHOICES_STORAGE_KEY]: mixed })).values, { ...NEW_PLAYER, cockpitView: true });
});

test('a browser that refuses to store anything still lets you choose', () => {
  const refuse = () => { throw new Error('denied'); };
  const choices = new ED.Choices({ getItem: refuse, setItem: refuse });
  choices.set('vehicle', 'bike');
  assert.strictEqual(choices.get('vehicle'), 'bike');
  assert.throws(() => choices.set('colour', 'red'), /Unknown choice/);
});

test('the controls can start in either mode', () => {
  const parts = { wheel: new ED.SteeringWheel(), shifter: new ED.Shifter() };
  assert.strictEqual(new ED.Controls(parts).mode, ED.MOUSE_STEERING);
  assert.strictEqual(new ED.Controls({ ...parts, mode: 2 }).mode, ED.KEY_STEERING);
});
