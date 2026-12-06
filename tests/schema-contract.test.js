import test from 'node:test';
import assert from 'node:assert/strict';
import { apply } from '../index.js';

function capture() {
  const tools = [];
  const commands = [];
  const provided = {};
  const ctx = {
    get(key) {
      if (key === 'profileContext') return { home: process.env.TEST_AINEWS_HOME || process.cwd(), name: 'test' };
      return undefined;
    },
    provide(name, value) {
      provided[name] = value;
    },
    inject(deps, callback) {
      const scope = {};
      for (const dep of deps) {
        if (dep === 'tools') scope.tools = { register: (definition) => tools.push(definition) };
        else if (dep === 'commands') scope.commands = { register: (definition) => commands.push(definition) };
        else return;
      }
      callback(scope);
    },
    effect(factory) {
      return factory();
    },
    on() {},
  };
  apply(ctx);
  return { tools, commands, provided };
}

/** Mirror of the host compiler in @deepseek-ai/dsh-tools/src/schema.ts. */
function compilePropertyMap(spec, path = 'parameters') {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    throw new Error(`${path} must be a property map object`);
  }
  const properties = {};
  const required = [];
  for (const [name, node] of Object.entries(spec)) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) {
      throw new Error(`${path}.${name} must be a value schema object`);
    }
    const compiled = compileValue(node, `${path}.${name}`);
    properties[name] = compiled.schema;
    if (compiled.required) required.push(name);
  }
  return { type: 'object', properties, ...(required.length > 0 ? { required } : {}) };
}

function compileValue(node, path) {
  if (node.oneOf) {
    return { schema: { oneOf: node.oneOf.map((entry, index) => compileValue(entry, `${path}.oneOf[${index}]`).schema) }, required: false };
  }
  if (node.type === 'json') return { schema: { type: 'json' }, required: false };
  if (node.type === 'object') {
    if (typeof node.additionalProperties !== 'boolean') {
      throw new Error(`${path} (object) must set additionalProperties to a boolean`);
    }
    const inner = compilePropertyMap(node.properties ?? {}, `${path}.properties`);
    return {
      schema: { type: 'object', properties: inner.properties, ...(inner.required ? { required: inner.required } : {}), additionalProperties: node.additionalProperties },
      required: false,
    };
  }
  if (node.type === 'array') {
    if (!node.items) throw new Error(`${path} (array) must declare items`);
    const inner = compileValue(node.items, `${path}.items`);
    return { schema: { type: 'array', items: inner.schema }, required: false };
  }
  const allowed = ['string', 'number', 'integer', 'boolean'];
  if (!allowed.includes(node.type)) throw new Error(`${path} has unsupported type ${node.type}`);
  if (node.required !== undefined && node.required !== true) {
    throw new Error(`${path}.required must be the literal true, not ${JSON.stringify(node.required)}`);
  }
  const schema = { type: node.type };
  if (node.description) schema.description = node.description;
  if (Array.isArray(node.enum)) schema.enum = node.enum.slice();
  return { schema, required: node.required === true };
}

function assertWireSafe(node, path, violations) {
  if (!node || typeof node !== 'object') return;
  if ('required' in node && !Array.isArray(node.required)) {
    violations.push(`${path}.required must be a string array`);
  }
  for (const [key, value] of Object.entries(node)) {
    if (key === 'properties' && value && typeof value === 'object') {
      for (const [name, child] of Object.entries(value)) assertWireSafe(child, `${path}.properties.${name}`, violations);
    } else if (key === 'items' || key === 'oneOf') {
      assertWireSafe(value, `${path}.${key}`, violations);
    }
  }
}

test('registers the four documented tools', () => {
  const { tools } = capture();
  assert.deepEqual(tools.map((tool) => tool.name).sort(), ['ainews_brief', 'ainews_learn', 'ainews_quiz', 'ainews_sources']);
  for (const tool of tools) {
    assert.ok(tool.description.length > 30, `${tool.name} needs a real description`);
    assert.equal(tool.output.schema.properties.text.type, 'string');
    assert.deepEqual(tool.output.schema.required, ['text']);
    assert.equal(typeof tool.output.render, 'function');
    assert.equal(tool.presentCall().card, 'generic');
    assert.equal(typeof tool.execute, 'function');
  }
});

test('every tool declares parameters as a property map the host can compile', () => {
  const { tools } = capture();
  for (const tool of tools) {
    const parameters = tool.parameters ?? {};
    assert.equal(typeof parameters, 'object');
    assert.equal('type' in parameters, false, `${tool.name}.parameters must not have a schema root`);
    assert.equal('properties' in parameters, false, `${tool.name}.parameters must not nest properties`);
    for (const value of Object.values(parameters)) {
      assert.ok(value && typeof value === 'object' && typeof value.type === 'string', `${tool.name} has a malformed parameter`);
    }
    const compiled = compilePropertyMap(parameters, `${tool.name}.parameters`);
    assert.equal(compiled.type, 'object');
    const violations = [];
    assertWireSafe(compiled, `${tool.name}.parameters`, violations);
    assert.deepEqual(violations, [], `${tool.name} would ship a malformed schema`);
  }
});

test('required flags are lifted to a root string array', () => {
  const { tools } = capture();
  const learn = tools.find((tool) => tool.name === 'ainews_learn');
  const compiled = compilePropertyMap(learn.parameters);
  assert.equal(Array.isArray(compiled.required), false, 'the only parameter is optional');
  const quiz = tools.find((tool) => tool.name === 'ainews_quiz');
  assert.equal('required' in compilePropertyMap(quiz.parameters), false);
});

test('status tool has no parameters at all', () => {
  const { tools } = capture();
  const sources = tools.find((tool) => tool.name === 'ainews_sources');
  assert.deepEqual(sources.parameters, {});
  assert.deepEqual(compilePropertyMap(sources.parameters), { type: 'object', properties: {} });
});

test('this replay catches a JSON-Schema root written where the DSL belongs', () => {
  assert.throws(
    () => compilePropertyMap({ type: 'object', additionalProperties: false, properties: { action: { type: 'string' } } }),
    /must be a value schema object/,
  );
});

test('registers the /ainews command', () => {
  const { commands } = capture();
  assert.equal(commands.length, 1);
  assert.equal(commands[0].name, 'ainews');
  assert.equal(commands[0].definitionId, 'dsh-ainews:command');
  assert.equal(typeof commands[0].handler, 'function');
});

test('provides an ainews service for extensions', () => {
  const { provided } = capture();
  assert.ok(provided.ainews);
  assert.equal(typeof provided.ainews.refresh, 'function');
  assert.ok(Array.isArray(provided.ainews.cards));
});
