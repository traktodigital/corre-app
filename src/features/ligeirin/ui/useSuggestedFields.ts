import { useCallback, useState } from 'react';

export function suggestedLabel(label: string, suggested: boolean): string {
  return suggested ? `${label} · sugestão, confere` : label;
}

export function useSuggestedFields() {
  const [fields, setFields] = useState<ReadonlySet<string>>(() => new Set());

  const mark = useCallback((keys: string[]) => {
    if (keys.length === 0) {
      return;
    }
    setFields(current => new Set([...current, ...keys]));
  }, []);

  const clear = useCallback((key: string) => {
    setFields(current => {
      if (!current.has(key)) {
        return current;
      }
      const next = new Set(current);
      next.delete(key);
      return next;
    });
  }, []);

  const has = useCallback((key: string) => fields.has(key), [fields]);

  return { has, mark, clear };
}
