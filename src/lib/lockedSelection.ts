// Seleção de métricas "travada" em um link compartilhado.
// O preview salva a seleção no localStorage; o gerador de link copia esse retrato
// para share_tokens.allowed_filters, e o dashboard público o aplica sem permitir troca.

export type FunnelType = 'captacao' | 'mensagem' | 'conversao';

export interface LockedSelection {
  weekly: string[];
  creative: string[];
  chart: string[];
  bigNumbers: string[];
  distributionCreative: string[];
  funnelType: FunnelType;
}

export const distributionColumnsStorageKey = (projectId: string) => `distribution-creative-columns:${projectId}`;
export const funnelTypeStorageKey = (projectId: string) => `funnel-type:${projectId}`;

const toList = (value: unknown): string[] =>
  Array.isArray(value) ? value.map((item) => String(item)).filter(Boolean) : [];

const toFunnelType = (value: unknown): FunnelType =>
  value === 'mensagem' || value === 'conversao' ? value : 'captacao';

export function readStoredList(key: string): string[] {
  try {
    return toList(JSON.parse(window.localStorage.getItem(key) || '[]'));
  } catch {
    return [];
  }
}

export function readStoredFunnelType(projectId: string): FunnelType {
  try {
    return toFunnelType(window.localStorage.getItem(funnelTypeStorageKey(projectId)));
  } catch {
    return 'captacao';
  }
}

// Monta o retrato do que está selecionado no preview deste navegador.
// Retorna null quando o preview ainda não foi aberto (não há o que travar).
export function captureSelection(projectId: string, sourceType: string): LockedSelection | null {
  const isMeta = sourceType === 'meta_ads';
  const prefix = isMeta ? 'meta' : 'sheet';
  const selection: LockedSelection = {
    weekly: readStoredList(`${prefix}-weekly-columns:${projectId}`),
    creative: readStoredList(`${prefix}-creative-columns:${projectId}`),
    chart: readStoredList(`${prefix}-chart-columns:${projectId}`),
    // Em Meta Ads os números grandes são fixos, não há seletor
    bigNumbers: isMeta ? [] : readStoredList(`sheet-big-numbers:${projectId}`),
    distributionCreative: readStoredList(distributionColumnsStorageKey(projectId)),
    funnelType: readStoredFunnelType(projectId),
  };

  const hasSelection = selection.weekly.length > 0 || selection.bigNumbers.length > 0;
  return hasSelection ? selection : null;
}

// Lê a seleção travada gravada no link (null = link sem trava)
export function parseLockedSelection(allowedFilters: unknown): LockedSelection | null {
  const raw = (allowedFilters as { locked_metrics?: Record<string, unknown> } | null | undefined)?.locked_metrics;
  if (!raw || typeof raw !== 'object') return null;
  return {
    weekly: toList(raw.weekly),
    creative: toList(raw.creative),
    chart: toList(raw.chart),
    bigNumbers: toList(raw.bigNumbers),
    distributionCreative: toList(raw.distributionCreative),
    funnelType: toFunnelType(raw.funnelType),
  };
}

// Aplica as colunas travadas; se nenhuma existir na fonte atual (ex.: visão Google), usa o padrão
export function applyLocked(
  locked: string[] | undefined,
  options: Array<{ key: string }>,
  fallback: string[],
): string[] {
  if (!locked) return fallback;
  const available = new Set(options.map((option) => option.key));
  const kept = locked.filter((key) => available.has(key));
  return kept.length > 0 ? kept : fallback;
}
