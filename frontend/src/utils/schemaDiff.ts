export type FieldMutationKind = 'added' | 'changed' | 'removed';

export interface FieldMutation {
  kind: FieldMutationKind;
  path: string;
  before?: string;
  after?: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function compactValue(value: unknown): string {
  if (value === undefined) return 'undefined';
  const raw = JSON.stringify(value);
  if (raw.length <= 28) return raw;
  return `${raw.slice(0, 25)}...`;
}

function valuesEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function computePayloadFieldMutations(
  rawPayload: Record<string, unknown>,
  targetPayload: Record<string, unknown> | null,
): FieldMutation[] {
  if (!targetPayload) {
    return [];
  }

  const mutations: FieldMutation[] = [];
  const allTopKeys = Array.from(
    new Set([...Object.keys(rawPayload), ...Object.keys(targetPayload)]),
  );

  for (const key of allTopKeys) {
    const hasRaw = Object.prototype.hasOwnProperty.call(rawPayload, key);
    const hasTarget = Object.prototype.hasOwnProperty.call(targetPayload, key);

    if (!hasRaw && hasTarget) {
      mutations.push({
        kind: 'added',
        path: key,
        after: compactValue(targetPayload[key]),
      });
      continue;
    }

    if (hasRaw && !hasTarget) {
      mutations.push({
        kind: 'removed',
        path: key,
        before: compactValue(rawPayload[key]),
      });
      continue;
    }

    const rawVal = rawPayload[key];
    const targetVal = targetPayload[key];

    if (isPlainObject(rawVal) && isPlainObject(targetVal)) {
      const nestedKeys = Array.from(
        new Set([...Object.keys(rawVal), ...Object.keys(targetVal)]),
      );
      for (const subKey of nestedKeys) {
        const hasSubRaw = Object.prototype.hasOwnProperty.call(rawVal, subKey);
        const hasSubTarget = Object.prototype.hasOwnProperty.call(targetVal, subKey);
        const nestedPath = `${key}.${subKey}`;

        if (!hasSubRaw && hasSubTarget) {
          mutations.push({
            kind: 'added',
            path: nestedPath,
            after: compactValue(targetVal[subKey]),
          });
        } else if (hasSubRaw && !hasSubTarget) {
          mutations.push({
            kind: 'removed',
            path: nestedPath,
            before: compactValue(rawVal[subKey]),
          });
        } else if (!valuesEqual(rawVal[subKey], targetVal[subKey])) {
          mutations.push({
            kind: 'changed',
            path: nestedPath,
            before: compactValue(rawVal[subKey]),
            after: compactValue(targetVal[subKey]),
          });
        }
      }
      continue;
    }

    if (!valuesEqual(rawVal, targetVal)) {
      mutations.push({
        kind: 'changed',
        path: key,
        before: compactValue(rawVal),
        after: compactValue(targetVal),
      });
    }
  }

  return mutations;
}
