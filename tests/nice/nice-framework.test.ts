import * as fs from 'fs';
import * as path from 'path';
import { ConfigError } from '../../src/types/errors';
import {
  loadNiceRoles,
  findRoleById,
  getAllTks,
  getTksByType,
  NiceRole,
  NiceTks,
} from '../../src/nice/nice-framework';

const FIXTURES_DIR = path.join(__dirname, 'fixtures');

function writeFixture(name: string, content: string): string {
  if (!fs.existsSync(FIXTURES_DIR)) {
    fs.mkdirSync(FIXTURES_DIR, { recursive: true });
  }
  const filePath = path.join(FIXTURES_DIR, name);
  fs.writeFileSync(filePath, content, 'utf-8');
  return filePath;
}

function makeRolesJson(roles: unknown[]): string {
  return JSON.stringify({
    source: 'test',
    category: 'Protect and Defend (PR)',
    roles,
  });
}

function makeValidRole(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'PD-WRL-001',
    title: 'Defensive Cybersecurity',
    description: 'Analyzes cyber events.',
    tks: [
      { id: 'K0674', type: 'knowledge', description: 'Knowledge of networking.' },
      { id: 'S0572', type: 'skill', description: 'Skill in PCAP analysis.' },
    ],
    ...overrides,
  };
}

afterAll(() => {
  // Clean up fixtures directory
  if (fs.existsSync(FIXTURES_DIR)) {
    fs.rmSync(FIXTURES_DIR, { recursive: true, force: true });
  }
});

describe('loadNiceRoles', () => {
  test('loads valid roles file', () => {
    const filePath = writeFixture('valid.json', makeRolesJson([makeValidRole()]));
    const roles = loadNiceRoles(filePath);
    expect(roles).toHaveLength(1);
    expect(roles[0].id).toBe('PD-WRL-001');
    expect(roles[0].title).toBe('Defensive Cybersecurity');
    expect(roles[0].description).toBe('Analyzes cyber events.');
    expect(roles[0].tks).toHaveLength(2);
  });

  test('returns typed TKS objects', () => {
    const filePath = writeFixture('typed.json', makeRolesJson([makeValidRole()]));
    const roles = loadNiceRoles(filePath);
    const item = roles[0].tks[0];
    expect(item.id).toBe('K0674');
    expect(item.type).toBe('knowledge');
    expect(item.description).toBe('Knowledge of networking.');
  });

  test('loads multiple roles', () => {
    const filePath = writeFixture('multi.json', makeRolesJson([
      makeValidRole({ id: 'PD-WRL-001' }),
      makeValidRole({ id: 'PD-WRL-004', title: 'Infrastructure Support', tks: [
        { id: 'K0675', type: 'knowledge', description: 'Risk management.' },
      ]}),
    ]));
    const roles = loadNiceRoles(filePath);
    expect(roles).toHaveLength(2);
    expect(roles[0].id).toBe('PD-WRL-001');
    expect(roles[1].id).toBe('PD-WRL-004');
  });

  test('throws ConfigError for missing file', () => {
    expect(() => loadNiceRoles('/nonexistent/path.json')).toThrow(ConfigError);
    expect(() => loadNiceRoles('/nonexistent/path.json')).toThrow(/Cannot read NICE roles file/);
  });

  test('throws ConfigError for invalid JSON', () => {
    const filePath = writeFixture('invalid-json.json', '{not valid json}');
    expect(() => loadNiceRoles(filePath)).toThrow(ConfigError);
    expect(() => loadNiceRoles(filePath)).toThrow(/Invalid JSON/);
  });

  test('throws ConfigError for non-object root', () => {
    const filePath = writeFixture('non-object.json', JSON.stringify([1, 2, 3]));
    expect(() => loadNiceRoles(filePath)).toThrow(ConfigError);
    expect(() => loadNiceRoles(filePath)).toThrow(/must be a JSON object/);
  });

  test('throws ConfigError for missing roles array', () => {
    const filePath = writeFixture('no-roles.json', JSON.stringify({ source: 'test' }));
    expect(() => loadNiceRoles(filePath)).toThrow(ConfigError);
    expect(() => loadNiceRoles(filePath)).toThrow(/must contain a "roles" array/);
  });

  test('throws ConfigError for non-object role entry', () => {
    const filePath = writeFixture('bad-role.json', makeRolesJson(['not an object']));
    expect(() => loadNiceRoles(filePath)).toThrow(ConfigError);
    expect(() => loadNiceRoles(filePath)).toThrow(/Role at index 0 must be an object/);
  });

  test('throws ConfigError for missing role id', () => {
    const filePath = writeFixture('no-role-id.json', makeRolesJson([
      makeValidRole({ id: undefined }),
    ]));
    expect(() => loadNiceRoles(filePath)).toThrow(ConfigError);
    expect(() => loadNiceRoles(filePath)).toThrow(/must have a non-empty "id" string/);
  });

  test('throws ConfigError for invalid role id format', () => {
    const filePath = writeFixture('bad-role-id.json', makeRolesJson([
      makeValidRole({ id: 'INVALID-ID' }),
    ]));
    expect(() => loadNiceRoles(filePath)).toThrow(ConfigError);
    expect(() => loadNiceRoles(filePath)).toThrow(/does not match expected format PD-XXX-000/);
  });

  test('throws ConfigError for missing role title', () => {
    const filePath = writeFixture('no-title.json', makeRolesJson([
      makeValidRole({ title: undefined }),
    ]));
    expect(() => loadNiceRoles(filePath)).toThrow(ConfigError);
    expect(() => loadNiceRoles(filePath)).toThrow(/must have a non-empty "title" string/);
  });

  test('throws ConfigError for missing role description', () => {
    const filePath = writeFixture('no-desc.json', makeRolesJson([
      makeValidRole({ description: undefined }),
    ]));
    expect(() => loadNiceRoles(filePath)).toThrow(ConfigError);
    expect(() => loadNiceRoles(filePath)).toThrow(/must have a "description" string/);
  });

  test('throws ConfigError for empty tks array', () => {
    const filePath = writeFixture('empty-tks.json', makeRolesJson([
      makeValidRole({ tks: [] }),
    ]));
    expect(() => loadNiceRoles(filePath)).toThrow(ConfigError);
    expect(() => loadNiceRoles(filePath)).toThrow(/must have a non-empty "tks" array/);
  });

  test('throws ConfigError for non-object TKS', () => {
    const filePath = writeFixture('bad-tks.json', makeRolesJson([
      makeValidRole({ tks: ['not an object'] }),
    ]));
    expect(() => loadNiceRoles(filePath)).toThrow(ConfigError);
    expect(() => loadNiceRoles(filePath)).toThrow(/TKS at index 0.*must be an object/);
  });

  test('throws ConfigError for missing TKS id', () => {
    const filePath = writeFixture('no-tks-id.json', makeRolesJson([
      makeValidRole({ tks: [{ type: 'knowledge', description: 'test' }] }),
    ]));
    expect(() => loadNiceRoles(filePath)).toThrow(ConfigError);
    expect(() => loadNiceRoles(filePath)).toThrow(/must have a non-empty "id" string/);
  });

  test('throws ConfigError for invalid TKS id format', () => {
    const filePath = writeFixture('bad-tks-id.json', makeRolesJson([
      makeValidRole({ tks: [{ id: 'X9999', type: 'knowledge', description: 'test' }] }),
    ]));
    expect(() => loadNiceRoles(filePath)).toThrow(ConfigError);
    expect(() => loadNiceRoles(filePath)).toThrow(/does not match expected format/);
  });

  test('throws ConfigError for invalid TKS type', () => {
    const filePath = writeFixture('bad-tks-type.json', makeRolesJson([
      makeValidRole({ tks: [{ id: 'K0001', type: 'unknown', description: 'test' }] }),
    ]));
    expect(() => loadNiceRoles(filePath)).toThrow(ConfigError);
    expect(() => loadNiceRoles(filePath)).toThrow(/must have type "task", "knowledge", or "skill"/);
  });

  test('throws ConfigError for missing TKS description', () => {
    const filePath = writeFixture('no-tks-desc.json', makeRolesJson([
      makeValidRole({ tks: [{ id: 'K0001', type: 'knowledge', description: '' }] }),
    ]));
    expect(() => loadNiceRoles(filePath)).toThrow(ConfigError);
    expect(() => loadNiceRoles(filePath)).toThrow(/must have a non-empty "description" string/);
  });

  test('throws ConfigError for duplicate TKS id within a role', () => {
    const filePath = writeFixture('dup-tks.json', makeRolesJson([
      makeValidRole({ tks: [
        { id: 'K0001', type: 'knowledge', description: 'First' },
        { id: 'K0001', type: 'knowledge', description: 'Duplicate' },
      ]}),
    ]));
    expect(() => loadNiceRoles(filePath)).toThrow(ConfigError);
    expect(() => loadNiceRoles(filePath)).toThrow(/Duplicate TKS id "K0001"/);
  });

  test('throws ConfigError for duplicate role id', () => {
    const filePath = writeFixture('dup-role.json', makeRolesJson([
      makeValidRole({ id: 'PD-WRL-001' }),
      makeValidRole({ id: 'PD-WRL-001' }),
    ]));
    expect(() => loadNiceRoles(filePath)).toThrow(ConfigError);
    expect(() => loadNiceRoles(filePath)).toThrow(/Duplicate role id "PD-WRL-001"/);
  });

  test('allows same TKS id across different roles', () => {
    const filePath = writeFixture('shared-tks.json', makeRolesJson([
      makeValidRole({ id: 'PD-WRL-001', tks: [
        { id: 'K0674', type: 'knowledge', description: 'Networking' },
      ]}),
      makeValidRole({ id: 'PD-WRL-004', title: 'Infra', tks: [
        { id: 'K0674', type: 'knowledge', description: 'Networking' },
      ]}),
    ]));
    const roles = loadNiceRoles(filePath);
    expect(roles).toHaveLength(2);
    expect(roles[0].tks[0].id).toBe('K0674');
    expect(roles[1].tks[0].id).toBe('K0674');
  });

  test('loads the actual config/nice-pd-roles.json file', () => {
    const configPath = path.join(__dirname, '../../config/nice-pd-roles.json');
    const roles = loadNiceRoles(configPath);
    expect(roles.length).toBeGreaterThanOrEqual(7);
    for (const role of roles) {
      expect(role.id).toMatch(/^PD-[A-Z]{3}-\d{3}$/);
      expect(role.title.length).toBeGreaterThan(0);
      expect(role.tks.length).toBeGreaterThanOrEqual(15);
      for (const item of role.tks) {
        expect(item.id).toMatch(/^[TKS]\d{4}$/);
        expect(['task', 'knowledge', 'skill']).toContain(item.type);
        expect(item.description.length).toBeGreaterThan(0);
      }
    }
  });

  test('ConfigError has correct field property', () => {
    const filePath = writeFixture('field-check.json', makeRolesJson([
      makeValidRole({ id: 'BAD' }),
    ]));
    try {
      loadNiceRoles(filePath);
      fail('Expected ConfigError');
    } catch (e) {
      expect(e).toBeInstanceOf(ConfigError);
      expect((e as ConfigError).field).toBe('roles[0].id');
    }
  });
});

describe('findRoleById', () => {
  const roles: NiceRole[] = [
    { id: 'PD-WRL-001', title: 'Defensive Cybersecurity', description: 'desc', tks: [{ id: 'K0674', type: 'knowledge', description: 'test' }] },
    { id: 'PD-WRL-004', title: 'Infrastructure Support', description: 'desc', tks: [{ id: 'K0675', type: 'knowledge', description: 'test' }] },
  ];

  test('returns role when found', () => {
    const role = findRoleById(roles, 'PD-WRL-001');
    expect(role).toBeDefined();
    expect(role!.title).toBe('Defensive Cybersecurity');
  });

  test('returns undefined when not found', () => {
    expect(findRoleById(roles, 'PD-XXX-999')).toBeUndefined();
  });

  test('returns undefined for empty array', () => {
    expect(findRoleById([], 'PD-WRL-001')).toBeUndefined();
  });
});

describe('getAllTks', () => {
  test('deduplicates TKS items across roles', () => {
    const roles: NiceRole[] = [
      { id: 'PD-WRL-001', title: 'A', description: 'd', tks: [
        { id: 'K0674', type: 'knowledge', description: 'Networking' },
        { id: 'S0572', type: 'skill', description: 'PCAP' },
      ]},
      { id: 'PD-WRL-004', title: 'B', description: 'd', tks: [
        { id: 'K0674', type: 'knowledge', description: 'Networking' },
        { id: 'K0675', type: 'knowledge', description: 'Risk' },
      ]},
    ];
    const allTks = getAllTks(roles);
    expect(allTks).toHaveLength(3); // K0674, S0572, K0675 (deduplicated)
    const ids = allTks.map(k => k.id);
    expect(ids).toContain('K0674');
    expect(ids).toContain('S0572');
    expect(ids).toContain('K0675');
  });

  test('returns empty array for empty roles', () => {
    expect(getAllTks([])).toHaveLength(0);
  });

  test('returns all TKS items from single role', () => {
    const roles: NiceRole[] = [
      { id: 'PD-WRL-001', title: 'A', description: 'd', tks: [
        { id: 'K0674', type: 'knowledge', description: 'a' },
        { id: 'S0572', type: 'skill', description: 'b' },
      ]},
    ];
    expect(getAllTks(roles)).toHaveLength(2);
  });
});

describe('getTksByType', () => {
  const roles: NiceRole[] = [
    { id: 'PD-WRL-001', title: 'A', description: 'd', tks: [
      { id: 'K0674', type: 'knowledge', description: 'a' },
      { id: 'K0675', type: 'knowledge', description: 'b' },
      { id: 'S0572', type: 'skill', description: 'c' },
    ]},
  ];

  test('returns only knowledge TKS items', () => {
    const knowledge = getTksByType(roles, 'knowledge');
    expect(knowledge).toHaveLength(2);
    expect(knowledge.every(k => k.type === 'knowledge')).toBe(true);
  });

  test('returns only skill TKS items', () => {
    const skills = getTksByType(roles, 'skill');
    expect(skills).toHaveLength(1);
    expect(skills[0].id).toBe('S0572');
  });

  test('returns empty for no matches', () => {
    const roles: NiceRole[] = [
      { id: 'PD-WRL-001', title: 'A', description: 'd', tks: [
        { id: 'K0674', type: 'knowledge', description: 'a' },
      ]},
    ];
    expect(getTksByType(roles, 'skill')).toHaveLength(0);
  });
});
