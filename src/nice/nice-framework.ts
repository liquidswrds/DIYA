import { ConfigError } from '../types/errors';
import * as fs from 'fs';

export interface NiceTks {
  id: string;          // e.g. "S0025", "K0674", "T0020"
  type: 'task' | 'knowledge' | 'skill';
  description: string;
}

export interface NiceRole {
  id: string;          // e.g. "PR-CDA-001"
  title: string;
  description: string;
  tks: NiceTks[];
}

export interface NiceRolesData {
  source: string;
  category: string;
  roles: NiceRole[];
}

const TKS_ID_PATTERN = /^[TKS]\d{4}$/;
const ROLE_ID_PATTERN = /^PD-[A-Z]{3}-\d{3}$/;
const VALID_TKS_TYPES = ['task', 'knowledge', 'skill'];

export function loadNiceRoles(path: string): NiceRole[] {
  let raw: string;
  try {
    raw = fs.readFileSync(path, 'utf-8');
  } catch {
    throw new ConfigError(`Cannot read NICE roles file: ${path}`, 'nice-roles-path');
  }

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new ConfigError(`Invalid JSON in NICE roles file: ${path}`, 'nice-roles-json');
  }

  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new ConfigError('NICE roles file must be a JSON object', 'nice-roles-format');
  }

  const obj = data as Record<string, unknown>;

  if (!Array.isArray(obj.roles)) {
    throw new ConfigError('NICE roles file must contain a "roles" array', 'roles');
  }

  const roles: NiceRole[] = [];

  for (let i = 0; i < obj.roles.length; i++) {
    const role = obj.roles[i];
    if (typeof role !== 'object' || role === null || Array.isArray(role)) {
      throw new ConfigError(`Role at index ${i} must be an object`, `roles[${i}]`);
    }

    const r = role as Record<string, unknown>;

    if (typeof r.id !== 'string' || r.id.length === 0) {
      throw new ConfigError(`Role at index ${i} must have a non-empty "id" string`, `roles[${i}].id`);
    }

    if (!ROLE_ID_PATTERN.test(r.id)) {
      throw new ConfigError(
        `Role id "${r.id}" does not match expected format PD-XXX-000`,
        `roles[${i}].id`,
      );
    }

    if (typeof r.title !== 'string' || r.title.length === 0) {
      throw new ConfigError(`Role "${r.id}" must have a non-empty "title" string`, `roles[${i}].title`);
    }

    if (typeof r.description !== 'string') {
      throw new ConfigError(`Role "${r.id}" must have a "description" string`, `roles[${i}].description`);
    }

    if (!Array.isArray(r.tks) || r.tks.length === 0) {
      throw new ConfigError(`Role "${r.id}" must have a non-empty "tks" array`, `roles[${i}].tks`);
    }

    const tks: NiceTks[] = [];
    const seenTksIds = new Set<string>();

    for (let j = 0; j < r.tks.length; j++) {
      const item = r.tks[j];
      if (typeof item !== 'object' || item === null || Array.isArray(item)) {
        throw new ConfigError(
          `TKS at index ${j} in role "${r.id}" must be an object`,
          `roles[${i}].tks[${j}]`,
        );
      }

      const k = item as Record<string, unknown>;

      if (typeof k.id !== 'string' || k.id.length === 0) {
        throw new ConfigError(
          `TKS at index ${j} in role "${r.id}" must have a non-empty "id" string`,
          `roles[${i}].tks[${j}].id`,
        );
      }

      if (!TKS_ID_PATTERN.test(k.id)) {
        throw new ConfigError(
          `TKS id "${k.id}" in role "${r.id}" does not match expected format [TKS]0000`,
          `roles[${i}].tks[${j}].id`,
        );
      }

      if (seenTksIds.has(k.id)) {
        throw new ConfigError(
          `Duplicate TKS id "${k.id}" in role "${r.id}"`,
          `roles[${i}].tks[${j}].id`,
        );
      }
      seenTksIds.add(k.id);

      if (typeof k.type !== 'string' || !VALID_TKS_TYPES.includes(k.type)) {
        throw new ConfigError(
          `TKS "${k.id}" in role "${r.id}" must have type "task", "knowledge", or "skill"`,
          `roles[${i}].tks[${j}].type`,
        );
      }

      if (typeof k.description !== 'string' || k.description.length === 0) {
        throw new ConfigError(
          `TKS "${k.id}" in role "${r.id}" must have a non-empty "description" string`,
          `roles[${i}].tks[${j}].description`,
        );
      }

      tks.push({
        id: k.id,
        type: k.type as NiceTks['type'],
        description: k.description,
      });
    }

    roles.push({
      id: r.id,
      title: r.title,
      description: r.description,
      tks,
    });
  }

  // Check for duplicate role IDs
  const seenRoleIds = new Set<string>();
  for (const role of roles) {
    if (seenRoleIds.has(role.id)) {
      throw new ConfigError(`Duplicate role id "${role.id}"`, 'roles');
    }
    seenRoleIds.add(role.id);
  }

  return roles;
}

export function findRoleById(roles: NiceRole[], roleId: string): NiceRole | undefined {
  return roles.find(r => r.id === roleId);
}

export function getAllTks(roles: NiceRole[]): NiceTks[] {
  const seen = new Set<string>();
  const result: NiceTks[] = [];
  for (const role of roles) {
    for (const item of role.tks) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        result.push(item);
      }
    }
  }
  return result;
}

export function getTksByType(roles: NiceRole[], type: NiceTks['type']): NiceTks[] {
  return getAllTks(roles).filter(k => k.type === type);
}
