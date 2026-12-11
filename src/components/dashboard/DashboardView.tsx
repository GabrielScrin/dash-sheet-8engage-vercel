import * as React from 'react';
import { useState, useMemo, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Button } from '@/components/ui/button';
import { Loader2, AlertCircle, RefreshCw, ExternalLink, Image as ImageIcon, Youtube, TrendingUp } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { BigNumberCard } from '@/components/dashboard/BigNumberCard';
import { WeeklyComparisonTable } from '@/components/dashboard/WeeklyComparisonTable';
import { CreativePerformanceTable } from '@/components/dashboard/CreativePerformanceTable';
import { FunnelVisualization } from '@/components/dashboard/FunnelVisualization';
import { DashboardFilters } from '@/components/dashboard/DashboardFilters';
import {
  applyLocked,
  distributionColumnsStorageKey,
  funnelTypeStorageKey,
  readStoredFunnelType,
  readStoredList,
  type FunnelType,
  type LockedSelection,
} from '@/lib/lockedSelection';
import { useColumnMappings } from '@/hooks/useColumnMappings';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { processDashboardData } from '@/lib/dashboard-utils';
import { getMetaMetricFormat, getMetaMetricLabel, getMetaMetricValue } from '@/lib/meta-metric-labels';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { eachDayOfInterval, eachMonthOfInterval, eachWeekOfInterval, format, startOfMonth, startOfWeek, subDays } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { DateRange } from 'react-day-picker';
import { useAuth } from '@/contexts/AuthContext';
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart';
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts';

// Helper to safely type source_config from Json
interface MetaSourceConfig {
  ad_account_id?: string;
  sheet_perpetua?: string | null;
  sheet_distribuicao?: string | null;
  sheet_consideracao?: string | null;
  sheet_criativos?: string | null;
  hidden_tabs?: string[] | null;
  sheet_perpetuo_sos?: string | null;
  label_perpetua?: string | null;
  label_distribuicao?: string | null;
  label_consideracao?: string | null;
  label_criativos?: string | null;
  label_perpetuo_sos?: string | null;
  [key: string]: unknown;
}

interface GoogleAdsCampaignMetricRow {
  id: string;
  name: string;
  campaignType?: string;
  spend: number;
  impressions: number;
  clicks: number;
  ctr: number;
  averageCpc: number;
  conversions: number;
  costPerConversion: number;
  uniqueUsers: number;
  averageFrequency: number;
  averageCpv: number;
  videoViews: number;
  videoQuartile25: number;
  videoQuartile50: number;
  videoQuartile75: number;
  videoQuartile100: number;
  ads?: Array<{
    id: string;
    title: string;
    adType?: string;
    link?: string;
    thumbnailUrl?: string;
    youtubeVideoId?: string;
    youtubeUrl?: string;
    spend: number;
    impressions: number;
    clicks: number;
    conversions: number;
    averageCpc: number;
    uniqueUsers: number;
    averageFrequency: number;
    averageCpv: number;
    videoViews: number;
    videoQuartile25: number;
    videoQuartile50: number;
    videoQuartile75: number;
    videoQuartile100: number;
  }>;
  videos?: Array<{
    id: string;
    title: string;
    youtubeVideoId?: string;
    youtubeUrl?: string;
    thumbnailUrl?: string;
    spend: number;
    impressions: number;
    uniqueUsers: number;
    averageFrequency: number;
    averageCpv: number;
    videoViews: number;
    videoQuartile25: number;
    videoQuartile50: number;
    videoQuartile75: number;
    videoQuartile100: number;
  }>;
}

const GOOGLE_ADS_CAMPAIGN_TYPE_LABELS: Record<string, string> = {
  SEARCH: 'Search',
  DISPLAY: 'Display',
  VIDEO: 'Video',
  SHOPPING: 'Shopping',
  PERFORMANCE_MAX: 'Performance Max',
  DEMAND_GEN: 'Demand Gen',
  DISCOVERY: 'Discovery',
  MULTI_CHANNEL: 'Multi-channel',
  LOCAL: 'Local',
  HOTEL: 'Hotel',
  SMART: 'Smart',
  APP: 'App',
};

const getGoogleAdsCampaignTypeLabel = (value: string | null | undefined) => {
  const normalized = String(value || '').trim().toUpperCase();
  if (!normalized) return 'Sem tipo';
  return GOOGLE_ADS_CAMPAIGN_TYPE_LABELS[normalized] || normalized.replace(/_/g, ' ');
};

const getGoogleVideoThumbnailCandidates = (item: {
  thumbnailUrl?: string;
  youtubeVideoId?: string;
}) => {
  const candidates = new Set<string>();
  if (item.thumbnailUrl) candidates.add(item.thumbnailUrl);
  if (item.youtubeVideoId) {
    candidates.add(`https://i.ytimg.com/vi/${item.youtubeVideoId}/maxresdefault.jpg`);
    candidates.add(`https://i.ytimg.com/vi/${item.youtubeVideoId}/sddefault.jpg`);
    candidates.add(`https://i.ytimg.com/vi/${item.youtubeVideoId}/hqdefault.jpg`);
    candidates.add(`https://i.ytimg.com/vi/${item.youtubeVideoId}/mqdefault.jpg`);
    candidates.add(`https://i.ytimg.com/vi/${item.youtubeVideoId}/default.jpg`);
  }
  return Array.from(candidates);
};

function getSourceConfig(config: unknown): MetaSourceConfig | null {
  if (config && typeof config === 'object' && !Array.isArray(config)) {
    return config as MetaSourceConfig;
  }
  return null;
}

function pickConfiguredSheetName(
  sheetNames: string[] | null | undefined,
  preferredIndex: number,
  patterns: RegExp[] = [],
  fallback: string = '',
) {
  const names = Array.isArray(sheetNames) ? sheetNames.map((value) => String(value || '').trim()).filter(Boolean) : [];
  const direct = names[preferredIndex];
  if (direct) return direct;
  for (const pattern of patterns) {
    const found = names.find((name) => pattern.test(normalizeMetricName(name)));
    if (found) return found;
  }
  return fallback;
}

const normalizeKey = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '');

const findColumnKey = (rows: Array<Record<string, unknown>>, candidates: string[]) => {
  if (!rows.length) return null;
  const normalizedCandidates = candidates.map(normalizeKey).filter(Boolean);
  const candidateSet = new Set(normalizedCandidates);
  const sampleKeys = Object.keys(rows[0] || {});

  // Prefer exact normalized matches first.
  for (const key of sampleKeys) {
    if (candidateSet.has(normalizeKey(key))) return key;
  }

  // Then allow robust partial match for headers like "Spend (Cost, Amount Spent)".
  for (const key of sampleKeys) {
    const normalizedKey = normalizeKey(key);
    if (!normalizedKey) continue;
    if (normalizedCandidates.some((candidate) => normalizedKey.includes(candidate) || candidate.includes(normalizedKey))) {
      return key;
    }
  }
  return null;
};

const parseSheetNumber = (value: unknown) => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (value === null || value === undefined) return 0;
  const raw = String(value).trim();
  if (!raw) return 0;
  const cleaned = raw.replace(/[R$\s%]/g, '');
  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');

  let normalized = cleaned;
  if (hasComma && hasDot) {
    normalized =
      cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')
        ? cleaned.replace(/\./g, '').replace(',', '.')
        : cleaned.replace(/,/g, '');
  } else if (hasDot) {
    const parts = cleaned.split('.');
    const leading = parts[0] || '';
    const isThousandsStyle =
      parts.length > 2 ||
      (parts.length === 2 && parts[1].length === 3 && leading.length <= 3 && leading !== '0' && leading !== '-0');
    normalized = isThousandsStyle ? cleaned.replace(/\./g, '') : cleaned;
  } else if (hasComma) {
    const parts = cleaned.split(',');
    const leading = parts[0] || '';
    const isThousandsStyle =
      parts.length > 2 ||
      (parts.length === 2 && parts[1].length === 3 && leading.length <= 3 && leading !== '0' && leading !== '-0');
    normalized = isThousandsStyle ? cleaned.replace(/,/g, '') : cleaned.replace(',', '.');
  }

  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
};

const parseSheetDateValue = (value: unknown): Date | null => {
  if (value === null || value === undefined) return null;
  const raw = String(value).trim();
  if (!raw) return null;

  const brWithoutYear = raw.match(/^(\d{1,2})[\/\-](\d{1,2})$/);
  if (brWithoutYear) {
    const day = Number(brWithoutYear[1]);
    const month = Number(brWithoutYear[2]);
    const year = new Date().getFullYear();
    const parsed = new Date(year, month - 1, day);
    if (
      !Number.isNaN(parsed.getTime()) &&
      parsed.getDate() === day &&
      parsed.getMonth() === month - 1
    ) {
      return parsed;
    }
  }

  const br = raw.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (br) {
    const day = Number(br[1]);
    const month = Number(br[2]);
    const year = Number(br[3].length === 2 ? `20${br[3]}` : br[3]);
    const parsed = new Date(year, month - 1, day);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }

  const iso = raw.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if (iso) {
    const year = Number(iso[1]);
    const month = Number(iso[2]);
    const day = Number(iso[3]);
    const parsed = new Date(year, month - 1, day);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }

  const direct = new Date(raw);
  if (!Number.isNaN(direct.getTime())) return direct;

  return null;
};

const getInstagramThumbnailFromLink = (value: string | undefined) => {
  const link = String(value || '').trim();
  if (!link) return '';
  try {
    const url = new URL(link);
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length >= 2 && (parts[0] === 'p' || parts[0] === 'reel' || parts[0] === 'tv')) {
      const shortcode = parts[1];
      return `https://www.instagram.com/${parts[0]}/${shortcode}/media/?size=t`;
    }
  } catch {
    // noop
  }
  return '';
};

const getPeriodKeysFromDateRange = (dateRange: DateRange | undefined, viewMode: 'day' | 'week' | 'month') => {
  if (!dateRange?.from) return [];

  const start = new Date(dateRange.from);
  const end = new Date(dateRange.to || new Date());
  start.setHours(0, 0, 0, 0);
  end.setHours(0, 0, 0, 0);

  const rangeStart = start <= end ? start : end;
  const rangeEnd = start <= end ? end : start;

  if (viewMode === 'day') {
    return eachDayOfInterval({ start: rangeStart, end: rangeEnd }).map((day) => format(day, 'yyyy-MM-dd'));
  }

  if (viewMode === 'month') {
    return eachMonthOfInterval({
      start: startOfMonth(rangeStart),
      end: startOfMonth(rangeEnd),
    }).map((month) => format(month, 'yyyy-MM'));
  }

  return eachWeekOfInterval(
    {
      start: startOfWeek(rangeStart, { weekStartsOn: 0 }),
      end: startOfWeek(rangeEnd, { weekStartsOn: 0 }),
    },
    { weekStartsOn: 0 }
  ).map((week) => format(week, 'yyyy-MM-dd'));
};

type SheetMetricFormat = 'number' | 'currency' | 'percentage' | 'decimal' | 'link';
const SHEET_DERIVED_REVENUE_KEY = '__derived_revenue';
const SHEET_DERIVED_CPA_KEY = '__derived_cpa';
const SHEET_DERIVED_PURCHASES_KEY = '__derived_purchases';
const SHEET_DERIVED_PURCHASES_LAST_CLICK_KEY = '__derived_purchases_last_click';
const SHEET_DERIVED_CPA_LAST_CLICK_KEY = '__derived_cpa_last_click';
const SHEET_DERIVED_ROAS_LAST_CLICK_KEY = '__derived_roas_last_click';

const normalizeMetricName = (value: string) =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const capitalizePtBr = (value: string) =>
  value
    .split(' ')
    .filter(Boolean)
    .map((token) => {
      const lower = token.toLowerCase();
      if (['de', 'da', 'do', 'das', 'dos', 'por', 'para', 'com', 'sem', 'em', 'no', 'na', 'nos', 'nas', 'e'].includes(lower)) {
        return lower;
      }
      if (['cpc', 'cpm', 'ctr', 'cpl', 'cpa', 'roas', 'roi', 'lp', 'id'].includes(lower)) {
        return lower.toUpperCase();
      }
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');

const humanizeSheetMetricPtBr = (columnName: string) => {
  const normalized = normalizeMetricName(columnName);
  if (!normalized) return columnName;

  const base = normalized
    .replace(/\bcost per\b/g, 'custo por')
    .replace(/\bper\b/g, 'por')
    .replace(/\brate\b/g, 'taxa')
    .replace(/\bfrequency\b/g, 'frequencia')
    .replace(/\breach\b/g, 'alcance')
    .replace(/\bimpressions\b/g, 'impressoes')
    .replace(/\bclicks?\b/g, 'cliques')
    .replace(/\bleads?\b/g, 'leads')
    .replace(/\bmessages?\b/g, 'mensagens')
    .replace(/\bmessage conversations started\b/g, 'conversas iniciadas')
    .replace(/\bprofile visits?\b/g, 'visitas ao perfil')
    .replace(/\bpost engagement\b/g, 'engajamento com o post')
    .replace(/\binline link clicks?\b/g, 'cliques no link')
    .replace(/\blanding page views?\b/g, 'visualizacoes da pagina de destino')
    .replace(/\bview content\b/g, 'visualizacao de conteudo')
    .replace(/\bcheckout initiated\b/g, 'inicio de checkout')
    .replace(/\bpurchases?\b/g, 'compras')
    .replace(/\brevenue\b/g, 'faturamento')
    .replace(/\bspend\b/g, 'investimento')
    .replace(/\bresults?\b/g, 'resultado')
    .replace(/\bvideo views?\b/g, 'visualizacoes de video')
    .replace(/\bthruplay\b/g, 'thruplay')
    .replace(/\bhook rate\b/g, 'hook rate')
    .replace(/\bhold rate\b/g, 'hold rate');

  const withAccents = base
    .replace(/\bfrequencia\b/g, 'frequência')
    .replace(/\bimpressoes\b/g, 'impressões')
    .replace(/\bvisualizacoes\b/g, 'visualizações')
    .replace(/\bpagina\b/g, 'página')
    .replace(/\bconteudo\b/g, 'conteúdo')
    .replace(/\bconversao\b/g, 'conversão');

  return capitalizePtBr(withAccents);
};

const SHEET_METRIC_NAME_MAP: Array<{ pattern: RegExp; label: string; format: SheetMetricFormat }> = [
  { pattern: /\bfrequency\b|\bfrequencia\b/, label: 'Frequência', format: 'percentage' },
  { pattern: /\bcpc\b|cost per click|custo por clique/, label: 'CPC (Custo por Clique)', format: 'currency' },
  { pattern: /\bcpm\b|cost per mille|custo por mil/, label: 'CPM (Custo por Mil Impressões)', format: 'currency' },
  { pattern: /\bctr\b|click through rate|taxa de clique/, label: 'CTR (Taxa de Cliques)', format: 'percentage' },
  { pattern: /\broas\s+last\s+click\b|\broas_last_click\b|\blastclick\s+roas\b/, label: 'ROAS Last Click', format: 'decimal' },
  { pattern: /\bcpa\s+last\s+click\b|cost per purchase last click|cost per sale last click|custo por compra last click|custo por venda last click/, label: 'Custo por Venda Last Click', format: 'currency' },
  { pattern: /\b(revenue|faturamento|purchase value|valor de compra|valor de compras|sales value|valor vendido)\s+last\s+click\b|\b(revenue|faturamento|purchase value|valor de compra|valor de compras|sales value|valor vendido)_last_click\b|\blast\s+click\s+(revenue|faturamento|purchase value|valor de compra|valor de compras|sales value|valor vendido)\b/, label: 'Faturamento Last Click', format: 'currency' },
  { pattern: /\b(compras?|vendas?|purchases?)\s+last\s+click\b|\b(compras?|vendas?|purchases?)_last_click\b|\blast\s+click\s+(purchases?|sales|vendas?|compras?)\b/, label: 'Vendas Last Click', format: 'number' },
  { pattern: /\broas real\b|\broas\b/, label: 'ROAS', format: 'decimal' },
  { pattern: /\broi\b/, label: 'ROI', format: 'percentage' },
  { pattern: /\bspend\b|\binvestment\b|\binvestimento\b|\bgasto\b/, label: 'Investimento', format: 'currency' },
  { pattern: /\brevenue\b|\bfaturamento\b|\bfaturameto\b|\bvalor vendido\b|\bsales value\b/, label: 'Faturamento', format: 'currency' },
  { pattern: /\bimpressions\b|\bimpressoes\b/, label: 'Impressões', format: 'number' },
  { pattern: /\breach\b|\balcance\b/, label: 'Alcance', format: 'number' },
  { pattern: /\bclicks\b|\bcliques\b/, label: 'Cliques', format: 'number' },
  { pattern: /\bmessages\b|\bmensagens\b/, label: 'Mensagens', format: 'number' },
  { pattern: /\bleads?\b/, label: 'Leads', format: 'number' },
  { pattern: /\bprofile visits?\b|\bvisitas ao perfil\b/, label: 'Visitas ao Perfil', format: 'number' },
  { pattern: /\bpost engagement\b|\bengajamento\b/, label: 'Engajamento com o Post', format: 'number' },
  { pattern: /cost per result|custo por resultado/, label: 'Custo por Resultado', format: 'currency' },
  { pattern: /cost per lead|custo por lead/, label: 'Custo por Lead', format: 'currency' },
  { pattern: /cost per message|custo por mensagem/, label: 'Custo por Mensagem', format: 'currency' },
  { pattern: /\bcpa\b|cost per purchase|custo por compra|custo pro compra|custo por venda/, label: 'Custo por Venda', format: 'currency' },
  { pattern: /cost per profile visit|custo por visita ao perfil/, label: 'Custo por Visita ao Perfil', format: 'currency' },
  { pattern: /\bresult\b|\bresultado\b/, label: 'Resultado da Campanha', format: 'number' },
  { pattern: /\broas real\b|\bwebsite purchase roas\b|\broas\b/, label: 'ROAS', format: 'decimal' },
  { pattern: /\bpurchase value\b|valor de compra|valor de compras/, label: 'Valor de Compras', format: 'currency' },
  { pattern: /\binline link clicks?\b|\baction link clicks?\b|cliques no link/, label: 'Cliques no Link', format: 'number' },
  { pattern: /\blanding page views?\b|\baction landing page view\b|lp views?|visualizacoes da pagina/, label: 'Visualizações da Página', format: 'number' },
  { pattern: /\baction omni initiated checkout\b|\binitiate checkout\b|\bcheckout\b|inicio de checkout/, label: 'Início de Checkout', format: 'number' },

  { pattern: /\baction 3s video views?\b|\bvideo 3s views?\b|\bvideo3s\b/, label: 'Visualizacoes de Video 3s', format: 'number' },
  { pattern: /\bvideo thruplay watched actions?\b|\bthruplay\b/, label: 'Thruplay', format: 'number' },
  { pattern: /\bvideo views?\b|visualizacoes de video/, label: 'Visualizacoes de Video', format: 'number' },
  { pattern: /\bhook rate\b|\bhook\b/, label: 'Hook Rate', format: 'percentage' },
  { pattern: /\bhold rate\b|\bhold\b/, label: 'Hold Rate', format: 'percentage' },
  { pattern: /\bconnect rate\b/, label: 'Connect Rate', format: 'percentage' },
  { pattern: /\baction omni purchase\b|\bpurchases?\b|\bvendas?\b/, label: 'Vendas', format: 'number' },
  { pattern: /\bcustom action\b.*\b(compra|purchase)\b/, label: 'Vendas', format: 'number' },
  { pattern: /\bfollows?\b|seguidores?/, label: 'Seguidores', format: 'number' },
  { pattern: /\bview content\b|visualizacao de conteudo/, label: 'Visualização de Conteúdo', format: 'number' },
  { pattern: /\badd to cart\b|adicao ao carrinho/, label: 'Adições ao Carrinho', format: 'number' },
  { pattern: /\binitiate checkout\b|inicio de checkout/, label: 'Início de Checkout', format: 'number' },
  { pattern: /\blead form\b|cadastro/, label: 'Leads do Formulário', format: 'number' },
];

const looksLikeTextMetricName = (columnName: string) => {
  const name = normalizeMetricName(columnName);
  return /\b(name|nome|campaign|campanha|adset|ad set|adname|ad name|anuncio|criativo|creative|titulo|title|url|link|permalink|thumbnail|thumb|image|imagem)\b/.test(name);
};

const looksLikeUrl = (value: unknown) => /^https?:\/\//i.test(String(value ?? '').trim());

const pickFirstMatchingKey = (keys: string[], patterns: RegExp[]) => {
  for (const pattern of patterns) {
    const found = keys.find((key) => pattern.test(normalizeMetricName(key)));
    if (found) return found;
  }
  return undefined;
};

const isCustomActionMetric = (key: string) => /\bcustom action\b/.test(normalizeMetricName(key));
const isCustomPurchaseActionMetric = (key: string) => {
  const normalized = normalizeMetricName(key);
  return /\bcustom action\b/.test(normalized) && /\b(compra|purchase)\b/.test(normalized);
};
const isCtrLikeMetric = (key: string, label?: string) => {
  const source = `${key} ${label || ''}`;
  return /\b(ctr|click\s*through\s*rate|clickthrough\s*rate|taxa de cliques?|taxa de clique)\b/.test(normalizeMetricName(source));
};
const isFollowerMetricKey = (key: string, label?: string) => {
  const source = `${key} ${label || ''}`;
  return /\b(followers|follows|seguidores?)\b/.test(normalizeMetricName(source));
};
const isCostPerFollowerMetricKey = (key: string, label?: string) => {
  const source = `${key} ${label || ''}`;
  return /\b(cost per follow|cost per follower|custo por seguidores?|custo por seguidor)\b/.test(normalizeMetricName(source));
};
const sumMetricValues = (rows: Array<Record<string, unknown>>, key: string) =>
  rows.reduce((sum, row) => sum + parseSheetNumber(row?.[key]), 0);

const inferSheetMetricMeta = (columnName: string, sampleValues: unknown[]): { label: string; format: SheetMetricFormat } => {
  const normalized = normalizeMetricName(columnName);
  const mapped = SHEET_METRIC_NAME_MAP.find((entry) => entry.pattern.test(normalized));
  if (mapped) return { label: mapped.label, format: mapped.format };

  const numericValues = sampleValues
    .map((value) => parseSheetNumber(value))
    .filter((value) => Number.isFinite(value) && value !== 0);

  const looksLikePercentByName = /\b(rate|taxa|percent|porcentagem)\b/.test(normalized);
  if (looksLikePercentByName) return { label: columnName, format: 'percentage' };

  const looksLikeCurrencyByName =
    /\b(cost|custo|spend|invest|investimento|gasto|revenue|faturamento|valor|amount|price|preco)\b/.test(normalized);
  if (looksLikeCurrencyByName) return { label: columnName, format: 'currency' };

  const hasDecimals = numericValues.some((value) => Math.abs(value % 1) > 0.0001);
  if (hasDecimals) return { label: humanizeSheetMetricPtBr(columnName), format: 'decimal' };

  return { label: humanizeSheetMetricPtBr(columnName), format: 'number' };
};

interface DashboardViewProps {
  projectId: string;
  isPreview?: boolean;
  shareToken?: string;
  initialProject?: any;
  initialMappings?: any[];
  lockedSelection?: LockedSelection | null;
}

export function DashboardView({ projectId, isPreview = false, shareToken, initialProject, initialMappings, lockedSelection }: DashboardViewProps) {
  const isLocked = !!lockedSelection;
  const { signInWithGoogle } = useAuth();
  const [activeTab, setActiveTab] = useState('perpetua');
  const [sheetDashboardSource, setSheetDashboardSource] = useState<'meta' | 'google'>('meta');
  const [selectedCreative, setSelectedCreative] = useState<string | null>(null);
  const [selectedCampaignIds, setSelectedCampaignIds] = useState<string[]>([]);
  const [viewMode, setViewMode] = useState<'day' | 'week' | 'month'>('week');
  const [weeklyColumnsState, setWeeklyMetricColumns] = useState<string[]>(['result', 'impressions', 'reach', 'cpc', 'ctr']);
  const [creativeColumnsState, setCreativeMetricColumns] = useState<string[]>(['post_engagement', 'hook_rate', 'hold_rate', 'cpc', 'cost_per_result']);
  const [metaChartColumnsState, setMetaChartMetricColumns] = useState<string[]>(['investment', 'impressions', 'clicks', 'result']);
  const [sheetBigNumbersState, setSheetBigNumberColumns] = useState<string[]>([]);
  const [sheetWeeklyColumnsState, setSheetWeeklyMetricColumns] = useState<string[]>([]);
  const [sheetCreativeColumnsState, setSheetCreativeMetricColumns] = useState<string[]>([]);
  const [sheetChartColumnsState, setSheetChartMetricColumns] = useState<string[]>([]);
  const [distributionColumnsState, setDistributionCreativeMetricColumns] = useState<string[]>(() => {
    const stored = readStoredList(distributionColumnsStorageKey(projectId));
    return stored.length > 0 ? stored : ['investment', 'impressions', 'clicks', 'ctr', 'cpc'];
  });
  const [funnelTypeState, setFunnelType] = useState<FunnelType>(() => readStoredFunnelType(projectId));
  const funnelType = lockedSelection?.funnelType ?? funnelTypeState;
  const [distributionPhase, setDistributionPhase] = useState<'all' | 'descoberta' | 'consideracao'>('all');
  const [googleReconnectRequired, setGoogleReconnectRequired] = useState(false);
  const [isReconnecting, setIsReconnecting] = useState(false);
  const [dateRange, setDateRange] = useState<DateRange | undefined>({
    from: subDays(new Date(), 30),
    to: new Date(),
  });

  const invokeEdge = async (path: string, body?: Record<string, unknown>) => {
    const headers: Record<string, string> = {};
    if (shareToken) headers['x-share-token'] = shareToken;
    const { data, error } = await supabase.functions.invoke(path, { body, headers });
    if (error) {
      const context = (error as any)?.context;
      if (context && typeof context.json === 'function') {
        let errorBody: any = null;
        try {
          errorBody = await context.json();
        } catch {
          errorBody = null;
        }
        if (errorBody?.error) throw new Error(errorBody.error);
      }
      throw error;
    }
    return data;
  };
  const invokeMeta = async (path: string, body?: Record<string, unknown>) => invokeEdge(path, body);
  const invokePaymentAttribution = async (path: string, body?: Record<string, unknown>) => invokeEdge(path, body);

  // 1. Fetch Project Details
  const { data: projectData, isLoading: loadingProject } = useQuery({
    queryKey: ['project', projectId],
    queryFn: async () => {
      // If we have a shareToken, we might need a public endpoint or bypass RLS
      // For now, let's assume the user has access or we use the supabase service role indirectly
      const { data, error } = await supabase
        .from('projects')
        .select('*')
        .eq('id', projectId)
        .single();
      if (error) throw error;
      return data;
    },
    enabled: !!projectId && !initialProject,
  });
  const project = (initialProject ?? projectData) as any;

  // 2. Fetch Column Mappings
  const { mappings, isLoading: loadingMappings } = useColumnMappings(projectId);
  const resolvedMappings = (shareToken && initialMappings) ? initialMappings : mappings;

  const sourceConfig = getSourceConfig(project?.source_config);
  const adAccountId = sourceConfig?.ad_account_id;
  const weeklyColumnsStorageKey = `meta-weekly-columns:${projectId}`;
  const creativeColumnsStorageKey = `meta-creative-columns:${projectId}`;
  const metaChartColumnsStorageKey = `meta-chart-columns:${projectId}`;
  const sheetBigNumbersStorageKey = `sheet-big-numbers:${projectId}`;
  const sheetWeeklyStorageKey = `sheet-weekly-columns:${projectId}`;
  const sheetCreativeStorageKey = `sheet-creative-columns:${projectId}`;
  const sheetChartStorageKey = `sheet-chart-columns:${projectId}`;

  React.useEffect(() => {
    if (project?.source_type !== 'meta_ads') return;
    try {
      const raw = window.localStorage.getItem(weeklyColumnsStorageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      const normalized = parsed.map((value: unknown) => String(value)).filter(Boolean);
      if (normalized.length > 0) {
        setWeeklyMetricColumns((prev) => (prev.join('|') === normalized.join('|') ? prev : normalized));
      }
    } catch {
      // noop
    }
  }, [project?.source_type, weeklyColumnsStorageKey]);

  React.useEffect(() => {
    if (isLocked || project?.source_type !== 'meta_ads') return;
    try {
      window.localStorage.setItem(weeklyColumnsStorageKey, JSON.stringify(weeklyColumnsState));
    } catch {
      // noop
    }
  }, [project?.source_type, weeklyColumnsStorageKey, weeklyColumnsState, isLocked]);

  React.useEffect(() => {
    if (project?.source_type !== 'meta_ads') return;
    try {
      const raw = window.localStorage.getItem(creativeColumnsStorageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      const normalized = parsed.map((value: unknown) => String(value)).filter(Boolean);
      if (normalized.length > 0) {
        setCreativeMetricColumns((prev) => (prev.join('|') === normalized.join('|') ? prev : normalized));
      }
    } catch {
      // noop
    }
  }, [creativeColumnsStorageKey, project?.source_type]);

  React.useEffect(() => {
    if (isLocked || project?.source_type !== 'meta_ads') return;
    try {
      window.localStorage.setItem(creativeColumnsStorageKey, JSON.stringify(creativeColumnsState));
    } catch {
      // noop
    }
  }, [creativeColumnsStorageKey, creativeColumnsState, project?.source_type, isLocked]);

  React.useEffect(() => {
    if (project?.source_type !== 'meta_ads') return;
    try {
      const raw = window.localStorage.getItem(metaChartColumnsStorageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      const normalized = parsed.map((value: unknown) => String(value)).filter(Boolean);
      if (normalized.length > 0) {
        setMetaChartMetricColumns((prev) => (prev.join('|') === normalized.join('|') ? prev : normalized));
      }
    } catch {
      // noop
    }
  }, [metaChartColumnsStorageKey, project?.source_type]);

  React.useEffect(() => {
    if (isLocked || project?.source_type !== 'meta_ads') return;
    try {
      window.localStorage.setItem(metaChartColumnsStorageKey, JSON.stringify(metaChartColumnsState));
    } catch {
      // noop
    }
  }, [metaChartColumnsStorageKey, metaChartColumnsState, project?.source_type, isLocked]);

  React.useEffect(() => {
    if (isLocked || !project || project.source_type === 'meta_ads') return;
    try {
      const entries: Array<[string, string[]]> = [
        [sheetBigNumbersStorageKey, sheetBigNumbersState],
        [sheetWeeklyStorageKey, sheetWeeklyColumnsState],
        [sheetCreativeStorageKey, sheetCreativeColumnsState],
        [sheetChartStorageKey, sheetChartColumnsState],
      ];
      for (const [key, columns] of entries) {
        if (columns.length > 0) window.localStorage.setItem(key, JSON.stringify(columns));
      }
    } catch {
      // noop
    }
  }, [
    isLocked,
    project,
    sheetBigNumbersState,
    sheetBigNumbersStorageKey,
    sheetCreativeColumnsState,
    sheetCreativeStorageKey,
    sheetChartColumnsState,
    sheetChartStorageKey,
    sheetWeeklyColumnsState,
    sheetWeeklyStorageKey,
  ]);

  // Descoberta/Consideração e funil também precisam ficar salvos para poder travar
  React.useEffect(() => {
    if (isLocked) return;
    try {
      window.localStorage.setItem(distributionColumnsStorageKey(projectId), JSON.stringify(distributionColumnsState));
      window.localStorage.setItem(funnelTypeStorageKey(projectId), funnelTypeState);
    } catch {
      // noop
    }
  }, [distributionColumnsState, funnelTypeState, isLocked, projectId]);

  const metaAccountInsightsQuery = useQuery({
    queryKey: [
      'meta-account-insights',
      adAccountId,
      dateRange?.from ? dateRange.from.toISOString() : null,
      dateRange?.to ? dateRange.to.toISOString() : null,
    ],
    queryFn: async () => {
      if (!adAccountId) return [];

      const startDate = dateRange?.from ? format(dateRange.from, 'yyyy-MM-dd') : format(subDays(new Date(), 30), 'yyyy-MM-dd');
      const endDate = format(dateRange?.to || new Date(), 'yyyy-MM-dd');

      const data = await invokeMeta(
        `meta-api?action=insights&accountId=${encodeURIComponent(adAccountId)}&startDate=${startDate}&endDate=${endDate}&level=account`
      );

      return (data?.data || []) as Array<Record<string, any>>;
    },
    enabled: project?.source_type === 'meta_ads' && !!adAccountId,
  });

  const metaAccountTotalsQuery = useQuery({
    queryKey: [
      'meta-account-totals',
      adAccountId,
      dateRange?.from ? dateRange.from.toISOString() : null,
      dateRange?.to ? dateRange.to.toISOString() : null,
    ],
    queryFn: async () => {
      if (!adAccountId) return [];

      const startDate = dateRange?.from ? format(dateRange.from, 'yyyy-MM-dd') : format(subDays(new Date(), 30), 'yyyy-MM-dd');
      const endDate = format(dateRange?.to || new Date(), 'yyyy-MM-dd');

      const data = await invokeMeta(
        `meta-api?action=insights&accountId=${encodeURIComponent(adAccountId)}&startDate=${startDate}&endDate=${endDate}&level=account&timeIncrement=all`
      );

      return (data?.data || []) as Array<Record<string, any>>;
    },
    enabled: project?.source_type === 'meta_ads' && !!adAccountId,
  });

  const metaInsightsQuery = useQuery({
    queryKey: [
      'meta-insights',
      adAccountId,
      dateRange?.from ? dateRange.from.toISOString() : null,
      dateRange?.to ? dateRange.to.toISOString() : null,
    ],
    queryFn: async () => {
      if (!adAccountId) return [];

      const startDate = dateRange?.from ? format(dateRange.from, 'yyyy-MM-dd') : format(subDays(new Date(), 30), 'yyyy-MM-dd');
      const endDate = format(dateRange?.to || new Date(), 'yyyy-MM-dd');

      const data = await invokeMeta(
        `meta-api?action=insights&accountId=${encodeURIComponent(adAccountId)}&startDate=${startDate}&endDate=${endDate}&level=campaign`
      );

      return (data?.data || []) as Array<Record<string, any>>;
    },
    enabled: project?.source_type === 'meta_ads' && !!adAccountId,
  });

  const metaCampaignTotalsQuery = useQuery({
    queryKey: [
      'meta-campaign-totals',
      adAccountId,
      dateRange?.from ? dateRange.from.toISOString() : null,
      dateRange?.to ? dateRange.to.toISOString() : null,
    ],
    queryFn: async () => {
      if (!adAccountId) return [];

      const startDate = dateRange?.from ? format(dateRange.from, 'yyyy-MM-dd') : format(subDays(new Date(), 30), 'yyyy-MM-dd');
      const endDate = format(dateRange?.to || new Date(), 'yyyy-MM-dd');

      const data = await invokeMeta(
        `meta-api?action=insights&accountId=${encodeURIComponent(adAccountId)}&startDate=${startDate}&endDate=${endDate}&level=campaign&timeIncrement=all`
      );

      return (data?.data || []) as Array<Record<string, any>>;
    },
    enabled: project?.source_type === 'meta_ads' && !!adAccountId,
  });

  const metaAdsQuery = useQuery({
    queryKey: [
      'meta-ads-insights',
      adAccountId,
      dateRange?.from ? dateRange.from.toISOString() : null,
      dateRange?.to ? dateRange.to.toISOString() : null,
    ],
    queryFn: async () => {
      if (!adAccountId) return [];

      const startDate = dateRange?.from ? format(dateRange.from, 'yyyy-MM-dd') : format(subDays(new Date(), 30), 'yyyy-MM-dd');
      const endDate = format(dateRange?.to || new Date(), 'yyyy-MM-dd');

      const data = await invokeMeta(
        `meta-api?action=insights&accountId=${encodeURIComponent(adAccountId)}&startDate=${startDate}&endDate=${endDate}&level=ad`
      );

      return (data?.data || []) as Array<Record<string, any>>;
    },
    enabled: project?.source_type === 'meta_ads' && !!adAccountId,
  });

  const metaPlatformBreakdownQuery = useQuery({
    queryKey: [
      'meta-platform-breakdown',
      adAccountId,
      dateRange?.from ? dateRange.from.toISOString() : null,
      dateRange?.to ? dateRange.to.toISOString() : null,
      selectedCampaignIds.slice().sort().join(','),
    ],
    queryFn: async () => {
      if (!adAccountId) return [];

      const startDate = dateRange?.from ? format(dateRange.from, 'yyyy-MM-dd') : format(subDays(new Date(), 30), 'yyyy-MM-dd');
      const endDate = format(dateRange?.to || new Date(), 'yyyy-MM-dd');

      // Note: breakdowns are only used for the "Distribuição de Conteúdos" tab.
      // We query account-level breakdowns and optionally filter by campaign on the client (campaign-level breakdowns can explode).
      const data = await invokeMeta(
        `meta-api?action=insights&accountId=${encodeURIComponent(adAccountId)}&startDate=${startDate}&endDate=${endDate}&level=account&timeIncrement=all&breakdowns=publisher_platform`
      );

      return (data?.data || []) as Array<Record<string, any>>;
    },
    enabled: project?.source_type === 'meta_ads' && !!adAccountId,
  });

  const metaCampaignsQuery = useQuery({
    queryKey: ['meta-campaigns', adAccountId],
    queryFn: async () => {
      if (!adAccountId) return [];

      let data: any;
      try {
        data = await invokeMeta(`meta-api?action=campaigns&accountId=${encodeURIComponent(adAccountId)}`);
      } catch (error: any) {
        const message = String((error as any)?.message || '');
        // Backwards compatibility: older deployed edge function versions don't support action=campaigns yet.
        if (message.toLowerCase().includes('invalid action')) return [];
        throw error;
      }

      return (data?.campaigns || []) as Array<{ id: string; name: string; effective_status?: string; status?: string }>;
    },
    enabled: project?.source_type === 'meta_ads' && !!adAccountId,
  });

  const metaMetricsCatalogQuery = useQuery({
    queryKey: ['meta-metrics-catalog', adAccountId],
    queryFn: async () => {
      if (!adAccountId) return { actions: [], action_values: [] };
      try {
        const data = await invokeMeta(
          `meta-api?action=metrics-catalog&accountId=${encodeURIComponent(adAccountId)}`
        );
        const catalog = data?.catalog || {};
        return {
          actions: Array.isArray(catalog.actions) ? catalog.actions : [],
          action_values: Array.isArray(catalog.action_values) ? catalog.action_values : [],
        } as { actions: string[]; action_values: string[] };
      } catch {
        return { actions: [], action_values: [] };
      }
    },
    enabled: project?.source_type === 'meta_ads' && !!adAccountId,
  });

  const googleAdsInsightsQuery = useQuery({
    queryKey: [
      'google-ads-insights',
      projectId,
      dateRange?.from ? dateRange.from.toISOString() : null,
      dateRange?.to ? dateRange.to.toISOString() : null,
    ],
    queryFn: async () => {
      const startDate = dateRange?.from ? format(dateRange.from, 'yyyy-MM-dd') : format(subDays(new Date(), 30), 'yyyy-MM-dd');
      const endDate = format(dateRange?.to || new Date(), 'yyyy-MM-dd');
      try {
        const data = await invokeEdge('google-ads-api?action=insights', { projectId, startDate, endDate });
        return (data?.totals ?? null) as { spend: number; impressions: number; clicks: number; conversions: number } | null;
      } catch {
        return null;
      }
    },
    enabled: project?.source_type === 'meta_ads' && !!projectId,
    retry: false,
    staleTime: 5 * 60 * 1000,
  });

  const googleAdsCampaignOverviewQuery = useQuery({
    queryKey: [
      'google-ads-campaign-overview',
      projectId,
      dateRange?.from ? dateRange.from.toISOString() : null,
      dateRange?.to ? dateRange.to.toISOString() : null,
      activeTab,
      project?.source_type === 'sheet' && sheetDashboardSource === 'google',
    ],
    queryFn: async () => {
      const startDate = dateRange?.from ? format(dateRange.from, 'yyyy-MM-dd') : format(subDays(new Date(), 30), 'yyyy-MM-dd');
      const endDate = format(dateRange?.to || new Date(), 'yyyy-MM-dd');
      try {
        const data = await invokeEdge('google-ads-api?action=portal-overview', { projectId, startDate, endDate });
        return {
          totals: (data?.totals ?? null) as { spend: number; impressions: number; conversions: number } | null,
          campaigns: Array.isArray(data?.campaigns) ? (data.campaigns as GoogleAdsCampaignMetricRow[]) : [],
          errorMessage: null as string | null,
        };
      } catch (error: any) {
        return {
          totals: null,
          campaigns: [] as GoogleAdsCampaignMetricRow[],
          errorMessage: error?.message || 'Erro ao buscar dados do Google Ads.',
        };
      }
    },
    enabled: !!projectId && project?.source_type === 'sheet' && sheetDashboardSource === 'google',
    retry: false,
    staleTime: 5 * 60 * 1000,
  });

  const paymentAttributionSummaryQuery = useQuery({
    queryKey: [
      'payment-attribution-summary',
      projectId,
      dateRange?.from ? dateRange.from.toISOString() : null,
      dateRange?.to ? dateRange.to.toISOString() : null,
      selectedCampaignIds.slice().sort().join(','),
    ],
    queryFn: async () => {
      if (project?.source_type !== 'meta_ads' || !projectId) return null;
      const startDate = dateRange?.from ? format(dateRange.from, 'yyyy-MM-dd') : format(subDays(new Date(), 30), 'yyyy-MM-dd');
      const endDate = format(dateRange?.to || new Date(), 'yyyy-MM-dd');
      const campaignIdsParam = selectedCampaignIds.length > 0
        ? `&campaignIds=${encodeURIComponent(selectedCampaignIds.join(','))}`
        : '';
      try {
        return await invokePaymentAttribution(
          `payment-attribution?action=attribution-summary&projectId=${encodeURIComponent(projectId)}&startDate=${startDate}&endDate=${endDate}${campaignIdsParam}`
        );
      } catch {
        return null;
      }
    },
    enabled: project?.source_type === 'meta_ads' && !!projectId,
  });

  const isYoutubeTabEnabled = project?.source_type === 'sheet' && sheetDashboardSource === 'google' && !!projectId;
  const googleAdsCustomerId = (sourceConfig as any)?.google_ads_customer_id;

  // Busca o canal YouTube vinculado à conta Google Ads do projeto
  const youtubeChannelIdQuery = useQuery({
    queryKey: ['youtube-channel-id', projectId, shareToken],
    queryFn: async () => {
      const { data: sessionData } = await supabase.auth.getSession();
      const invokeHeaders: Record<string, string> = {};
      if (shareToken) invokeHeaders['x-share-token'] = shareToken;
      const { data } = await supabase.functions.invoke('google-ads-api?action=get-linked-youtube-channel', {
        headers: invokeHeaders,
        body: { projectId },
      });
      return (data?.channelId as string | null) ?? null;
    },
    enabled: isYoutubeTabEnabled && !!googleAdsCustomerId,
    staleTime: 30 * 60 * 1000,
    gcTime: 60 * 60 * 1000,
    retry: false,
  });

  // YouTube Analytics Query
  const youtubeAnalyticsQuery = useQuery({
    queryKey: [
      'youtube-analytics',
      projectId,
      shareToken,
      youtubeChannelIdQuery.data,
      dateRange?.from ? dateRange.from.toISOString() : null,
      dateRange?.to ? dateRange.to.toISOString() : null,
    ],
    queryFn: async () => {
      const { data: sessionData } = await supabase.auth.getSession();
      const providerToken = sessionData.session?.provider_token;
      const invokeHeaders: Record<string, string> = {};
      if (providerToken) invokeHeaders['x-google-token'] = providerToken;
      if (shareToken) invokeHeaders['x-share-token'] = shareToken;

      const body: Record<string, string> = {};
      if (youtubeChannelIdQuery.data) body['youtubeChannelId'] = youtubeChannelIdQuery.data;
      body['startDate'] = dateRange?.from ? format(dateRange.from, 'yyyy-MM-dd') : format(subDays(new Date(), 28), 'yyyy-MM-dd');
      body['endDate'] = format(dateRange?.to || new Date(), 'yyyy-MM-dd');

      const { data, error } = await supabase.functions.invoke('youtube-analytics', {
        headers: invokeHeaders,
        body,
      });

      if (error) throw error;
      if (data?.code === 'YOUTUBE_SCOPE_REQUIRED') return { requiresYoutubeScope: true };
      return data;
    },
    enabled: isYoutubeTabEnabled && !!dateRange?.from && !!dateRange?.to && (
      !googleAdsCustomerId || youtubeChannelIdQuery.isFetched
    ),
    staleTime: 5 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
    retry: false,
  });

  // 3. Fetch Sheet Data from all configured sheets
  // Abas ocultadas pelo usuário na etapa de conexão
  const hiddenTabs: string[] = Array.isArray(sourceConfig?.hidden_tabs) ? (sourceConfig?.hidden_tabs as string[]) : [];
  const isTabHidden = (key: string) => hiddenTabs.includes(key);
  const sheetPerpetuaName = isTabHidden('perpetua') ? '' :
    String(sourceConfig?.sheet_perpetua || '') ||
    pickConfiguredSheetName(project?.sheet_names as string[] | null | undefined, 0, [/\bperpet/], String(project?.sheet_name || ''));
  const sheetDistribuicaoName = isTabHidden('descoberta') ? '' :
    String(sourceConfig?.sheet_distribuicao || '') ||
    pickConfiguredSheetName(project?.sheet_names as string[] | null | undefined, 1, [/\bdescob/, /\bdistribuicao\b/, /\bdistrib/], String(project?.sheet_name || ''));
  const sheetConsideracaoName = isTabHidden('consideracao') ? '' :
    String(sourceConfig?.sheet_consideracao || '') ||
    pickConfiguredSheetName(project?.sheet_names as string[] | null | undefined, 2, [/\bconsider/], String(project?.sheet_name || ''));
  const sheetCriativosName = isTabHidden('criativos') ? '' :
    String(sourceConfig?.sheet_criativos || '') ||
    pickConfiguredSheetName(project?.sheet_names as string[] | null | undefined, 3, [/\bcriativ/, /\bcreative/], String(project?.sheet_name || ''));
  const sheetPerpetuoSosName = isTabHidden('perpetuo_sos') ? '' :
    String(sourceConfig?.sheet_perpetuo_sos || '') ||
    pickConfiguredSheetName(project?.sheet_names as string[] | null | undefined, 4, [/\bsos\b/], '');
  const hasGoogleSheetConfig =
    project?.source_type === 'sheet' && Boolean(sourceConfig?.google_ads_customer_id || sourceConfig?.google_ads_customer_name);
  const isGoogleSheetView =
    project?.source_type === 'sheet' && sheetDashboardSource === 'google';
  const hasPerpetuoSosConfig =
    project?.source_type === 'sheet' && Boolean(sheetPerpetuoSosName) && !isTabHidden('perpetuo_sos');

  const sheetNames: string[] = Array.from(
    new Set(
      [
        sheetPerpetuaName,
        sheetDistribuicaoName,
        sheetConsideracaoName,
        sheetCriativosName,
        sheetPerpetuoSosName,
      ].filter(Boolean),
    ),
  );

  React.useEffect(() => {
    if (project?.source_type !== 'sheet') {
      if (sheetDashboardSource !== 'meta') setSheetDashboardSource('meta');
      // Abas ocultadas não podem ser a aba padrão; as demais ficam livres para navegação
      if (activeTab !== 'perpetua' && !hiddenTabs.includes('perpetua') && hiddenTabs.length === 0) setActiveTab('perpetua');
      return;
    }

    if (sheetDashboardSource === 'google' && (activeTab === 'perpetua' || activeTab === 'perpetuo_sos')) {
      setActiveTab('descoberta');
    }

    if (sheetDashboardSource === 'meta' && activeTab === 'seguidores') {
      setActiveTab('descoberta');
    }
  }, [activeTab, project?.source_type, sheetDashboardSource]);

  // Quantidade de abas visíveis (para o layout do TabsList)
  const visibleTabCount = isGoogleSheetView
    ? ['descoberta', 'consideracao'].filter((k) => !isTabHidden(k)).length + 1
    : ['perpetua', 'descoberta', 'consideracao', 'criativos'].filter((k) => !isTabHidden(k)).length +
      (hasPerpetuoSosConfig ? 1 : 0);

  // Se a aba ativa foi ocultada, vai para a primeira aba visível
  React.useEffect(() => {
    if (!hiddenTabs.includes(activeTab)) return;
    const order = isGoogleSheetView
      ? ['descoberta', 'consideracao', 'seguidores']
      : ['perpetua', 'perpetuo_sos', 'descoberta', 'consideracao', 'criativos'];
    const next = order.find((key) => !hiddenTabs.includes(key));
    if (next) setActiveTab(next);
  }, [activeTab, hiddenTabs.join('|'), isGoogleSheetView]);

  // We'll use a custom query to fetch all sheets in parallel
  const allSheetsQuery = useQuery({
    queryKey: ['all-sheets-data', project?.spreadsheet_id, sheetNames, shareToken],
    queryFn: async () => {
      const results = await Promise.all(
        sheetNames.map(async (name: string) => {
          try {
            const range = `'${name}'!A:ZZ`;
            const { data: sessionData } = await supabase.auth.getSession();
            const providerToken = sessionData.session?.provider_token;

            const invokeHeaders: Record<string, string> = {};
            if (providerToken) invokeHeaders['x-google-token'] = providerToken;
            if (shareToken) invokeHeaders['x-share-token'] = shareToken;

            console.log(`Fetching sheet: ${name}, Range: ${range}`);
            const { data, error } = await supabase.functions.invoke('google-sheets', {
              body: {
                action: 'read-data',
                spreadsheetId: project?.spreadsheet_id,
                range
              },
              headers: invokeHeaders,
            });

            if (error) {
              console.error(`Error fetching sheet ${name}:`, error);
              // Check for Google reconnect error
              const errorBody = error.message || '';
              if (errorBody.includes('GOOGLE_RECONNECT_REQUIRED')) {
                setGoogleReconnectRequired(true);
              }
              return [];
            }

            // Basic row transformation (similar to useSheetData)
            const rows = data.values || [];
            console.log(`Sheet ${name} returned ${rows.length} rows`);

            if (rows.length < 2) return [];
            const headers = rows[0] as string[];
            return rows.slice(1).map((row: any[]) => {
              const obj: Record<string, any> = {};
              headers.forEach((h, i) => { obj[h] = row[i] || ''; });
              return obj;
            });
          } catch (err: any) {
            console.error(`Unexpected error fetching sheet ${name}:`, err);
            // Check for Google reconnect error in catch
            if (err?.message?.includes('GOOGLE_RECONNECT_REQUIRED') || 
                err?.context?.body?.includes('GOOGLE_RECONNECT_REQUIRED')) {
              setGoogleReconnectRequired(true);
            }
            return [];
          }
        })
      );
      const bySheet = sheetNames.reduce((acc, name, index) => {
        acc[name] = results[index] || [];
        return acc;
      }, {} as Record<string, any[]>);

      const flattened = results.flat();
      console.log(`Total rows aggregated: ${flattened.length}`);
      return { bySheet, all: flattened };
    },
    enabled: !!project?.spreadsheet_id && sheetNames.length > 0,
  });

  const sheetRowsByName = (allSheetsQuery.data as any)?.bySheet || {};
  const sourceRows =
    (project?.source_type === 'meta_ads'
      ? (metaInsightsQuery.data || [])
      : (activeTab === 'perpetuo_sos'
          ? (sheetRowsByName[sheetPerpetuoSosName] || (allSheetsQuery.data as any)?.all || [])
          : (sheetRowsByName[sheetPerpetuaName] || (allSheetsQuery.data as any)?.all || []))) as any[];
  const discoverySourceRows =
    (project?.source_type === 'meta_ads'
      ? []
      : (sheetRowsByName[sheetDistribuicaoName] || sheetRowsByName[sheetPerpetuaName] || (allSheetsQuery.data as any)?.all || [])) as any[];
  const considerationSourceRows =
    (project?.source_type === 'meta_ads'
      ? []
      : (sheetRowsByName[sheetConsideracaoName] || sheetRowsByName[sheetDistribuicaoName] || sheetRowsByName[sheetPerpetuaName] || (allSheetsQuery.data as any)?.all || [])) as any[];
  const creativeSourceRows =
    (project?.source_type === 'meta_ads'
      ? []
      : (sheetRowsByName[sheetCriativosName] || sheetRowsByName[sheetPerpetuaName] || (allSheetsQuery.data as any)?.all || [])) as any[];
  const distributionSourceRows =
    (activeTab === 'consideracao' ? considerationSourceRows : discoverySourceRows) as any[];
  const metaAccountRows = (metaAccountInsightsQuery.data || []) as any[];

  const sheetDateColumnKey = useMemo(
    () => findColumnKey(sourceRows as Array<Record<string, unknown>>, ['date', 'data', 'day', 'dia']),
    [sourceRows],
  );
  const sheetCreativeDateColumnKey = useMemo(
    () => findColumnKey(creativeSourceRows as Array<Record<string, unknown>>, ['date', 'data', 'day', 'dia']),
    [creativeSourceRows],
  );
  const sheetAdNameColumnKey = useMemo(
    () => findColumnKey(creativeSourceRows as Array<Record<string, unknown>>, ['adname', 'ad name', 'nome do anuncio', 'anuncio']),
    [creativeSourceRows],
  );
  const sheetAdsetNameColumnKey = useMemo(
    () => findColumnKey(creativeSourceRows as Array<Record<string, unknown>>, ['adset name', 'adset', 'nome do conjunto', 'conjunto']),
    [creativeSourceRows],
  );
  const sheetCampaignColumnKey = useMemo(
    () => findColumnKey(sourceRows as Array<Record<string, unknown>>, ['campaign name', 'campaign', 'nome da campanha', 'campanha']),
    [sourceRows],
  );
  const sheetAdsetFilterColumnKey = useMemo(
    () =>
      findColumnKey(sourceRows as Array<Record<string, unknown>>, [
        'adset name',
        'adset',
        'nome do conjunto',
        'conjunto',
      ]),
    [sourceRows],
  );
  const sheetPermalinkColumnKey = useMemo(
    () =>
      findColumnKey(creativeSourceRows as Array<Record<string, unknown>>, [
        'instagram permalink url',
        'instagram_permalink_url',
        'permalink',
        'post url',
        'url',
        'link',
      ]),
    [creativeSourceRows],
  );
  const sheetThumbnailColumnKey = useMemo(
    () =>
      findColumnKey(creativeSourceRows as Array<Record<string, unknown>>, [
        'thumbnail',
        'thumb',
        'image',
        'image url',
        'image_url',
        'creative thumbnail',
      ]),
    [creativeSourceRows],
  );

  // Identifica o criativo de uma linha: nome do anúncio; sem essa coluna, o post
  // (permalink); em último caso, o conjunto.
  const getSheetCreativeName = useCallback(
    (row: Record<string, unknown>) => {
      const read = (key: string | null) => (key ? String(row?.[key] ?? '').trim() : '');
      if (sheetAdNameColumnKey) return read(sheetAdNameColumnKey);
      const permalink = read(sheetPermalinkColumnKey);
      if (!permalink) return read(sheetAdsetNameColumnKey);
      const postCode = permalink.match(/instagram\.com\/(?:p|reel|tv)\/([^/?#]+)/i)?.[1];
      return postCode ? `Post ${postCode}` : permalink;
    },
    [sheetAdNameColumnKey, sheetAdsetNameColumnKey, sheetPermalinkColumnKey],
  );

  const distributionDateColumnKey = useMemo(
    () => findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, ['date', 'data', 'day', 'dia']),
    [distributionSourceRows],
  );
  const distributionCampaignColumnKey = useMemo(
    () =>
      findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, [
        'campaign name',
        'campaign',
        'nome da campanha',
        'campanha',
      ]),
    [distributionSourceRows],
  );
  const distributionAdsetFilterColumnKey = useMemo(
    () =>
      findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, [
        'adset name',
        'adset',
        'nome do conjunto',
        'conjunto',
      ]),
    [distributionSourceRows],
  );
  const distributionReachColumnKey = useMemo(
    () => findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, ['reach', 'alcance', 'usuarios exclusivos', 'usuarios unicos', 'unique users']),
    [distributionSourceRows],
  );
  const distributionImpressionsColumnKey = useMemo(
    () => findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, ['impressions', 'impressoes']),
    [distributionSourceRows],
  );
  const distributionFrequencyColumnKey = useMemo(
    () =>
      findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, [
        'frequency',
        'frequencia',
        'freq med impr usuario',
        'freq media impr usuario',
        'avg impr user',
      ]),
    [distributionSourceRows],
  );
  const distributionEngagementColumnKey = useMemo(
    () =>
      findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, [
        'engagement',
        'post engagement',
        'engajamento',
        'taxa de engajamento',
      ]),
    [distributionSourceRows],
  );
  const distributionVideoViewsColumnKey = useMemo(
    () =>
      findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, [
        'video views',
        'video_view',
        'views',
        'visualizacoes de video',
        'visualizacoes',
        'thruplay',
        'visualizacao do trueview',
        'trueview view',
      ]),
    [distributionSourceRows],
  );
  const distributionVideo3sColumnKey = useMemo(
    () =>
      findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, [
        'action 3s video views',
        'video 3s views',
        'video3s',
      ]),
    [distributionSourceRows],
  );
  const distributionThruplayColumnKey = useMemo(
    () =>
      findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, [
        'video thruplay watched actions',
        'thruplay',
        'video thruplay',
      ]),
    [distributionSourceRows],
  );
  const distributionFollowersColumnKey = useMemo(
    () =>
      findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, [
        'followers',
        'follows',
        'instagram follows',
        'seguidores',
      ]),
    [distributionSourceRows],
  );
  const distributionPlatformColumnKey = useMemo(
    () =>
      findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, [
        'platform',
        'plataforma',
        'publisher_platform',
      ]),
    [distributionSourceRows],
  );
  const distributionPermalinkColumnKey = useMemo(
    () =>
      findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, [
        'instagram permalink url',
        'instagram_permalink_url',
        'permalink',
        'post url',
        'video link',
        'url',
        'link',
      ]),
    [distributionSourceRows],
  );
  const distributionThumbnailColumnKey = useMemo(
    () =>
      findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, [
        'thumbnail',
        'thumb',
        'image',
        'image url',
        'image_url',
        'creative thumbnail',
      ]),
    [distributionSourceRows],
  );
  const distributionAdNameColumnKey = useMemo(
    () =>
      findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, [
        'ad name',
        'adname',
        'nome do anuncio',
        'anuncio',
        'creative name',
        'criativo',
      ]),
    [distributionSourceRows],
  );
  const distributionSpendColumnKey = useMemo(
    () =>
      findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, [
        'spend',
        'amount spent',
        'cost',
        'custo',
        'investimento',
        'valor investido',
      ]),
    [distributionSourceRows],
  );
  const distributionLandingPageViewColumnKey = useMemo(
    () =>
      findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, [
        'action landing page view',
        'landing page view',
        'landing page views',
        'lp view',
        'visualizacao da pagina',
        'visualizacoes da pagina',
      ]),
    [distributionSourceRows],
  );
  const distributionLeadsColumnKey = useMemo(
    () =>
      findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, [
        'action leads',
        'leads',
      ]),
    [distributionSourceRows],
  );
  const distributionCostPerLeadColumnKey = useMemo(
    () =>
      findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, [
        'cost per action leads',
        'cost per lead',
        'custo por lead',
      ]),
    [distributionSourceRows],
  );
  const distributionProfileVisitsColumnKey = useMemo(
    () =>
      findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, [
        'profile visits',
        'instagram profile visits',
        'action profile visit',
        'visitas ao perfil',
      ]),
    [distributionSourceRows],
  );
  const distributionCheckoutColumnKey = useMemo(
    () =>
      findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, [
        'action omni initiated checkout',
        'initiate checkout',
        'checkout',
        'inicio de checkout',
      ]),
    [distributionSourceRows],
  );
  const distributionPurchasesColumnKey = useMemo(
    () =>
      findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, [
        'action omni purchase',
        'website purchases',
        'purchase',
        'purchases',
        'vendas',
        'compras',
      ]),
    [distributionSourceRows],
  );
  const distributionRoasColumnKey = useMemo(
    () =>
      findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, [
        'roas real',
        'website purchase roas',
        'purchase roas',
        'roas',
      ]),
    [distributionSourceRows],
  );
  const distributionCpmColumnKey = useMemo(
    () =>
      findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, [
        'cpm',
        'cost per mille',
        'custo por mil',
      ]),
    [distributionSourceRows],
  );
  const distributionRevenueColumnKey = useMemo(
    () =>
      findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, [
        'revenue',
        'faturamento',
        'faturameto',
        'purchase value',
        'valor de compras',
        'valor de compra',
      ]),
    [distributionSourceRows],
  );
  const distributionCpaColumnKey = useMemo(
    () =>
      findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, [
        'cpa',
        'cost per purchase',
        'custo por compra',
        'custo pro compra',
        'custo por venda',
        'cost conv',
        'cost per conversion',
        'custo conv',
        'custo conversao',
      ]),
    [distributionSourceRows],
  );
  const distributionLinkClicksColumnKey = useMemo(
    () =>
      findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, [
        'action link clicks',
        'inline link clicks',
        'link clicks',
        'clicks',
        'cliques',
      ]),
    [distributionSourceRows],
  );
  const distributionCpcColumnKey = useMemo(
    () => findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, ['cpc', 'cost per click', 'custo por clique']),
    [distributionSourceRows],
  );
  const distributionCtrColumnKey = useMemo(
    () => findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, ['ctr', 'clickthrough rate', 'taxa de clique']),
    [distributionSourceRows],
  );
  const distributionGoogleVideo25ColumnKey = useMemo(
    () => findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, ['video assistido ate 25', 'video watched to 25', 'video 25']),
    [distributionSourceRows],
  );
  const distributionGoogleVideo50ColumnKey = useMemo(
    () => findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, ['video assistido ate 50', 'video watched to 50', 'video 50']),
    [distributionSourceRows],
  );
  const distributionGoogleVideo75ColumnKey = useMemo(
    () => findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, ['video assistido ate 75', 'video watched to 75', 'video 75']),
    [distributionSourceRows],
  );
  const distributionGoogleVideo100ColumnKey = useMemo(
    () => findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, ['video assistido ate 100', 'video watched to 100', 'video 100']),
    [distributionSourceRows],
  );
  const distributionGoogleCpvColumnKey = useMemo(
    () => findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, ['cpv', 'cpv medio do trueview', 'average cpv', 'cpv medio']),
    [distributionSourceRows],
  );
  const distributionGoogleTrueviewColumnKey = useMemo(
    () => findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, ['visualizacao do trueview', 'trueview views', 'visualizacao trueview']),
    [distributionSourceRows],
  );
  const distributionGoogleConversionsColumnKey = useMemo(
    () => findColumnKey(distributionSourceRows as Array<Record<string, unknown>>, ['conversions', 'conversoes', 'conversao']),
    [distributionSourceRows],
  );
  const distributionSheetMetricOptions = useMemo(() => {
    if (project?.source_type === 'meta_ads') return [];
    const rows = distributionSourceRows as Array<Record<string, unknown>>;
    const keys = Object.keys(rows[0] || {});
    const excluded = new Set(
      [
        distributionDateColumnKey,
        distributionCampaignColumnKey,
        distributionAdsetFilterColumnKey,
        distributionAdNameColumnKey,
        distributionPlatformColumnKey,
        distributionPermalinkColumnKey,
        distributionThumbnailColumnKey,
      ]
        .filter(Boolean)
        .map(String),
    );
    const metricKeys = keys.filter((key) => {
      if (String(key ?? '').trim().length === 0) return false;
      if (excluded.has(key)) return false;
      if (looksLikeTextMetricName(key)) return false;
      const samples = rows
        .slice(0, 80)
        .map((row) => row?.[key])
        .filter((value) => String(value ?? '').trim().length > 0);
      if (samples.length > 0 && samples.some((value) => looksLikeUrl(value))) return false;
      return true;
    });
    return metricKeys.map((key) => {
      const sampleValues = rows.slice(0, 80).map((row) => row?.[key]);
      const meta = inferSheetMetricMeta(key, sampleValues);
      return {
        key,
        label: meta.label,
        format: meta.format,
      };
    });
  }, [
    distributionAdNameColumnKey,
    distributionAdsetFilterColumnKey,
    distributionCampaignColumnKey,
    distributionDateColumnKey,
    distributionPermalinkColumnKey,
    distributionPlatformColumnKey,
    distributionSourceRows,
    distributionThumbnailColumnKey,
    project?.source_type,
  ]);

  const sheetMetricOptions = useMemo(() => {
    if (project?.source_type === 'meta_ads') return [];
    const rows = sourceRows as Array<Record<string, unknown>>;
    const keys = Object.keys(rows[0] || {});
    const excluded = new Set([sheetDateColumnKey, sheetAdNameColumnKey, sheetCampaignColumnKey].filter(Boolean).map(String));
    const metricKeys = keys.filter((key) => {
      if (String(key ?? '').trim().length === 0) return false;
      if (excluded.has(key)) return false;
      if (looksLikeTextMetricName(key)) return false;
      const samples = rows.slice(0, 80).map((row) => row?.[key]).filter((value) => String(value ?? '').trim().length > 0);
      if (samples.length > 0 && samples.some((value) => looksLikeUrl(value))) return false;
      return true;
    });
    const options = metricKeys.map((key) => {
      const sampleValues = rows.slice(0, 80).map((row) => row?.[key]);
      const meta = inferSheetMetricMeta(key, sampleValues);
      return {
        key,
        label: meta.label,
        format: meta.format,
      };
    });
    const hasRevenue = options.some((metric) => /\b(revenue|faturamento|purchase value|valor de compra|valor de compras)\b/.test(normalizeMetricName(metric.key)));
    const hasCpa = options.some((metric) => /\b(cpa|cost per purchase|custo por compra|custo por venda)\b/.test(normalizeMetricName(metric.key)));
    const hasPurchases = options.some((metric) => {
      const normalized = normalizeMetricName(metric.key);
      return (
        (/\b(action omni purchase|omni purchase|website purchases?|purchase|purchases|vendas|compras)\b/.test(normalized) || isCustomPurchaseActionMetric(metric.key)) &&
        !/\blast click\b/.test(normalized) &&
        (!isCustomActionMetric(metric.key) || isCustomPurchaseActionMetric(metric.key))
      );
    });
    const hasPurchasesLastClick = options.some((metric) => /\b(compras?|vendas?|purchases?|sales)\s+last\s+click\b|\b(compras?|vendas?|purchases?|sales)_last_click\b/.test(normalizeMetricName(metric.key)));
    const hasCpaLastClick = options.some((metric) => /\b(cpa|custo por compra|custo por venda)\s+last\s+click\b|\bcpa_last_click\b/.test(normalizeMetricName(metric.key)));
    const hasRoasLastClick = options.some((metric) => /\broas\s+last\s+click\b|\broas_last_click\b/.test(normalizeMetricName(metric.key)));
    if (!hasPurchases) {
      options.push({ key: SHEET_DERIVED_PURCHASES_KEY, label: 'Vendas', format: 'number' });
    }
    if (!hasRevenue) {
      options.push({ key: SHEET_DERIVED_REVENUE_KEY, label: 'Faturamento', format: 'currency' });
    }
    if (!hasCpa) {
      options.push({ key: SHEET_DERIVED_CPA_KEY, label: 'Custo por Venda', format: 'currency' });
    }
    if (!hasPurchasesLastClick) {
      options.push({ key: SHEET_DERIVED_PURCHASES_LAST_CLICK_KEY, label: 'Vendas Last Click', format: 'number' });
    }
    if (!hasCpaLastClick) {
      options.push({ key: SHEET_DERIVED_CPA_LAST_CLICK_KEY, label: 'Custo por Venda Last Click', format: 'currency' });
    }
    if (!hasRoasLastClick) {
      options.push({ key: SHEET_DERIVED_ROAS_LAST_CLICK_KEY, label: 'ROAS Last Click', format: 'decimal' });
    }
    return options;
  }, [project?.source_type, sheetAdNameColumnKey, sheetCampaignColumnKey, sheetDateColumnKey, sourceRows]);

  const sheetInvestmentMetricKey = useMemo(() => {
    const keys = sheetMetricOptions.map((metric) => metric.key);
    return pickFirstMatchingKey(keys, [
      /\bamount spent\b/,
      /\bspend\b/,
      /\binvestment\b/,
      /\binvestimento\b/,
      /\bgasto\b/,
      /\bcost\b/,
    ]);
  }, [sheetMetricOptions]);
  const sheetRevenueMetricKey = useMemo(() => {
    const keys = sheetMetricOptions.map((metric) => metric.key);
    return pickFirstMatchingKey(keys, [
      /derived revenue/,
      /\bwebsite purchases conversion value\b/,
      /\bpurchase conversion value\b/,
      /\bconversion value\b/,
      /\bpurchase value\b/,
      /\brevenue\b/,
      /\bfaturamento\b/,
      /\bfaturameto\b/,
      /\bvalor vendido\b/,
      /\bvalor de compras\b/,
      /\bvalor compra\b/,
      /\btotal vendido\b/,
    ]);
  }, [sheetMetricOptions]);
  const sheetRevenueLastClickMetricKey = useMemo(() => {
    const keys = sheetMetricOptions.map((metric) => metric.key);
    return pickFirstMatchingKey(keys, [
      /\b(revenue|faturamento|purchase value|valor de compra|valor de compras|sales value|valor vendido)\s+last\s+click\b/,
      /\blast\s+click\s+(revenue|faturamento|purchase value|valor de compra|valor de compras|sales value|valor vendido)\b/,
      /\b(revenue|faturamento|purchase value|valor de compra|valor de compras|sales value|valor vendido)_last_click\b/,
    ]);
  }, [sheetMetricOptions]);
  const sheetRoasMetricKey = useMemo(() => {
    const keys = sheetMetricOptions.map((metric) => metric.key);
    const nonLastClick = keys.find((key) => {
      const normalized = normalizeMetricName(key);
      return /\broas\b/.test(normalized) && !/\blast click\b/.test(normalized);
    });
    if (nonLastClick) return nonLastClick;
    return pickFirstMatchingKey(keys, [/\broas\b/]);
  }, [sheetMetricOptions]);
  const sheetCheckoutMetricKey = useMemo(
    () => pickFirstMatchingKey(sheetMetricOptions.map((metric) => metric.key), [/\bomni initiated checkout\b/, /\binitiate checkout\b/, /\bcheckout\b/]),
    [sheetMetricOptions],
  );
  const sheetPurchasesMetricKey = useMemo(() => {
    const keys = sheetMetricOptions.map((metric) => metric.key);
    const rows = sourceRows as Array<Record<string, unknown>>;
    const purchaseCandidates = keys.filter((key) => {
      const normalized = normalizeMetricName(key);
      return (
        (/\b(action omni purchase|omni purchase|website purchases?|purchase|purchases|vendas|compras)\b/.test(normalized) || isCustomPurchaseActionMetric(key)) &&
        !/\blast click\b/.test(normalized) &&
        (!isCustomActionMetric(key) || isCustomPurchaseActionMetric(key))
      );
    });
    const customCandidates = purchaseCandidates.filter((key) => isCustomPurchaseActionMetric(key));
    const customWithData = customCandidates.find((key) => sumMetricValues(rows, key) > 0);
    if (customWithData) return customWithData;
    const genericWithData = purchaseCandidates.find((key) => sumMetricValues(rows, key) > 0);
    if (genericWithData) return genericWithData;
    if (customCandidates.length > 0) return customCandidates[0];
    if (purchaseCandidates.length > 0) return purchaseCandidates[0];
    const fallback = pickFirstMatchingKey(
      keys.filter((key) => !isCustomActionMetric(key) || isCustomPurchaseActionMetric(key)),
      [/\bcustom action\b.*\b(compra|purchase)\b/, /\bpurchases?\b/, /\bvendas\b/, /\bcompras\b/],
    );
    return fallback || SHEET_DERIVED_PURCHASES_KEY;
  }, [sheetMetricOptions, sourceRows]);
  const sheetReachMetricKey = useMemo(
    () => pickFirstMatchingKey(sheetMetricOptions.map((metric) => metric.key), [/\breach\b/, /\balcance\b/]),
    [sheetMetricOptions],
  );
  const sheetImpressionsMetricKey = useMemo(
    () => pickFirstMatchingKey(sheetMetricOptions.map((metric) => metric.key), [/\bimpressions\b/, /\bimpressoes\b/]),
    [sheetMetricOptions],
  );
  const sheetClicksMetricKey = useMemo(
    () =>
      pickFirstMatchingKey(sheetMetricOptions.map((metric) => metric.key), [
        /\baction link clicks\b/,
        /\binline link clicks\b/,
        /\blink clicks?\b/,
        /\bclicks?\b/,
        /\bcliques?\b/,
      ]),
    [sheetMetricOptions],
  );
  const sheetFrequencyMetricKey = useMemo(
    () => pickFirstMatchingKey(sheetMetricOptions.map((metric) => metric.key), [/\bfrequency\b/, /\bfrequencia\b/]),
    [sheetMetricOptions],
  );
  const sheetCpcMetricKey = useMemo(
    () => pickFirstMatchingKey(sheetMetricOptions.map((metric) => metric.key), [/\bcpc\b/, /cost per click/, /custo por clique/]),
    [sheetMetricOptions],
  );
  const sheetCtrMetricKey = useMemo(
    () => pickFirstMatchingKey(sheetMetricOptions.map((metric) => metric.key), [/\bctr\b/, /click through rate/, /taxa de clique/]),
    [sheetMetricOptions],
  );
  const sheetCpaMetricKey = useMemo(() => {
    const keys = sheetMetricOptions.map((metric) => metric.key);
    const nonLastClick = keys.find((key) => {
      const normalized = normalizeMetricName(key);
      return /\b(cpa|cost per purchase|custo por compra|custo pro compra|custo por venda)\b/.test(normalized) && !/\blast click\b/.test(normalized);
    });
    if (nonLastClick) return nonLastClick;
    return pickFirstMatchingKey(keys, [/derived cpa/, /\bcpa\b/, /cost per purchase/, /custo por compra/, /custo pro compra/, /custo por venda/]);
  }, [sheetMetricOptions]);
  const sheetPurchasesLastClickMetricKey = useMemo(
    () => {
      const found = pickFirstMatchingKey(sheetMetricOptions.map((metric) => metric.key), [
        /\b(compras?|vendas?|purchases?|sales)\s+last\s+click\b/,
        /\blast\s+click\s+(purchases?|sales|vendas?|compras?)\b/,
        /\b(compras?|vendas?|purchases?|sales)_last_click\b/,
        /\blastclick\s+(purchases?|sales|vendas?|compras?)\b/,
      ]);
      return found || SHEET_DERIVED_PURCHASES_LAST_CLICK_KEY;
    },
    [sheetMetricOptions],
  );
  const sheetCpaLastClickMetricKey = useMemo(
    () => {
      const found = pickFirstMatchingKey(sheetMetricOptions.map((metric) => metric.key), [
        /\b(cpa|custo por compra|custo por venda)\s+last\s+click\b/,
        /cost per purchase last click/,
        /cost per sale last click/,
        /custo por compra last click/,
        /custo por venda last click/,
        /\bcpa_last_click\b/,
        /\blastclick\s+cpa\b/,
      ]);
      return found || SHEET_DERIVED_CPA_LAST_CLICK_KEY;
    },
    [sheetMetricOptions],
  );
  const sheetRoasLastClickMetricKey = useMemo(
    () => {
      const found = pickFirstMatchingKey(sheetMetricOptions.map((metric) => metric.key), [
        /\broas\s+last\s+click\b/,
        /\broas_last_click\b/,
        /\blastclick\s+roas\b/,
      ]);
      return found || SHEET_DERIVED_ROAS_LAST_CLICK_KEY;
    },
    [sheetMetricOptions],
  );
  const sheetDefaultWeeklyColumns = useMemo(() => {
    const fallback = sheetMetricOptions.slice(0, 5).map((metric) => metric.key);
    const prioritized = [
      sheetPurchasesMetricKey,
      sheetInvestmentMetricKey,
      sheetRevenueMetricKey,
      sheetRoasMetricKey,
      sheetCpaMetricKey,
      sheetCheckoutMetricKey,
      sheetImpressionsMetricKey,
      sheetReachMetricKey,
    ].filter(Boolean) as string[];
    const unique = Array.from(new Set(prioritized));
    if (unique.length >= 5) return unique.slice(0, 5);
    return Array.from(new Set([...unique, ...fallback])).slice(0, 5);
  }, [
    sheetCpaMetricKey,
    sheetCheckoutMetricKey,
    sheetImpressionsMetricKey,
    sheetInvestmentMetricKey,
    sheetMetricOptions,
    sheetPurchasesMetricKey,
    sheetReachMetricKey,
    sheetRevenueMetricKey,
    sheetRoasMetricKey,
  ]);
  const sheetDefaultBigNumberColumns = useMemo(() => {
    const fallback = sheetMetricOptions.slice(0, 8).map((metric) => metric.key);
    const prioritized = [
      sheetPurchasesMetricKey,
      sheetCpaMetricKey,
      sheetInvestmentMetricKey,
      sheetRevenueMetricKey,
      sheetRoasMetricKey,
      sheetPurchasesLastClickMetricKey,
      sheetRevenueLastClickMetricKey,
      sheetCpaLastClickMetricKey,
      sheetRoasLastClickMetricKey,
    ].filter(Boolean) as string[];
    const unique = Array.from(new Set(prioritized));
    if (unique.length >= 8) return unique.slice(0, 8);
    return Array.from(new Set([...unique, ...fallback])).slice(0, 8);
  }, [
    sheetCpaLastClickMetricKey,
    sheetCpaMetricKey,
    sheetInvestmentMetricKey,
    sheetMetricOptions,
    sheetPurchasesLastClickMetricKey,
    sheetPurchasesMetricKey,
    sheetRevenueLastClickMetricKey,
    sheetRevenueMetricKey,
    sheetRoasLastClickMetricKey,
    sheetRoasMetricKey,
  ]);

  const sheetCreativeMetricOptions = useMemo(() => {
    if (project?.source_type === 'meta_ads') return [];
    const rows = creativeSourceRows as Array<Record<string, unknown>>;
    const keys = Object.keys(rows[0] || {});
    const excluded = new Set(
      [
        sheetCreativeDateColumnKey,
        sheetAdNameColumnKey,
        sheetAdsetNameColumnKey,
        sheetPermalinkColumnKey,
        sheetThumbnailColumnKey,
      ]
        .filter(Boolean)
        .map(String),
    );
    const metricKeys = keys.filter((key) => {
      if (String(key ?? '').trim().length === 0) return false;
      if (excluded.has(key)) return false;
      if (looksLikeTextMetricName(key)) return false;
      const samples = rows.slice(0, 80).map((row) => row?.[key]).filter((value) => String(value ?? '').trim().length > 0);
      if (samples.length > 0 && samples.some((value) => looksLikeUrl(value))) return false;
      return true;
    });
    const options = metricKeys.map((key) => {
      const sampleValues = rows.slice(0, 80).map((row) => row?.[key]);
      const meta = inferSheetMetricMeta(key, sampleValues);
      return {
        key,
        label: meta.label,
        format: meta.format,
      };
    });
    const hasRevenue = options.some((metric) => /\b(revenue|faturamento|purchase value|valor de compra|valor de compras)\b/.test(normalizeMetricName(metric.key)));
    const hasCpa = options.some((metric) => /\b(cpa|cost per purchase|custo por compra|custo por venda)\b/.test(normalizeMetricName(metric.key)));
    const hasPurchases = options.some((metric) => {
      const normalized = normalizeMetricName(metric.key);
      return (
        (/\b(action omni purchase|omni purchase|website purchases?|purchase|purchases|vendas|compras)\b/.test(normalized) || isCustomPurchaseActionMetric(metric.key)) &&
        !/\blast click\b/.test(normalized) &&
        (!isCustomActionMetric(metric.key) || isCustomPurchaseActionMetric(metric.key))
      );
    });
    if (!hasPurchases) {
      options.push({ key: SHEET_DERIVED_PURCHASES_KEY, label: 'Vendas', format: 'number' });
    }
    if (!hasRevenue) {
      options.push({ key: SHEET_DERIVED_REVENUE_KEY, label: 'Faturamento', format: 'currency' });
    }
    if (!hasCpa) {
      options.push({ key: SHEET_DERIVED_CPA_KEY, label: 'Custo por Venda', format: 'currency' });
    }
    if (sheetPermalinkColumnKey) {
      options.push({
        key: sheetPermalinkColumnKey,
        label: 'Instagram Permalink URL',
        format: 'link' as const,
      });
    }
    return options;
  }, [
    creativeSourceRows,
    project?.source_type,
    sheetAdNameColumnKey,
    sheetAdsetNameColumnKey,
    sheetCreativeDateColumnKey,
    sheetPermalinkColumnKey,
    sheetThumbnailColumnKey,
  ]);

  const creativeInvestmentMetricKey = useMemo(
    () =>
      pickFirstMatchingKey(sheetCreativeMetricOptions.map((metric) => metric.key), [
        /\bamount spent\b/,
        /\bspend\b/,
        /\binvestment\b/,
        /\binvestimento\b/,
        /\bgasto\b/,
        /\bcost\b/,
      ]),
    [sheetCreativeMetricOptions],
  );
  const creativeRevenueMetricKey = useMemo(
    () =>
      pickFirstMatchingKey(sheetCreativeMetricOptions.map((metric) => metric.key), [
        /derived revenue/,
        /\bwebsite purchases conversion value\b/,
        /\bpurchase conversion value\b/,
        /\bconversion value\b/,
        /\bpurchase value\b/,
        /\brevenue\b/,
        /\bfaturamento\b/,
        /\bfaturameto\b/,
        /\bvalor vendido\b/,
        /\bvalor de compras\b/,
        /\bvalor compra\b/,
        /\btotal vendido\b/,
      ]),
    [sheetCreativeMetricOptions],
  );
  const creativeRoasMetricKey = useMemo(() => {
    const keys = sheetCreativeMetricOptions.map((metric) => metric.key);
    const nonLastClick = keys.find((key) => {
      const normalized = normalizeMetricName(key);
      return /\broas\b/.test(normalized) && !/\blast click\b/.test(normalized);
    });
    if (nonLastClick) return nonLastClick;
    return pickFirstMatchingKey(keys, [/\broas\b/]);
  }, [sheetCreativeMetricOptions]);
  const creativePurchasesMetricKey = useMemo(() => {
    const keys = sheetCreativeMetricOptions.map((metric) => metric.key);
    const rows = creativeSourceRows as Array<Record<string, unknown>>;
    const purchaseCandidates = keys.filter((key) => {
      const normalized = normalizeMetricName(key);
      return (
        (/\b(action omni purchase|omni purchase|website purchases?|purchase|purchases|vendas|compras)\b/.test(normalized) || isCustomPurchaseActionMetric(key)) &&
        !/\blast click\b/.test(normalized) &&
        (!isCustomActionMetric(key) || isCustomPurchaseActionMetric(key))
      );
    });
    const customCandidates = purchaseCandidates.filter((key) => isCustomPurchaseActionMetric(key));
    const customWithData = customCandidates.find((key) => sumMetricValues(rows, key) > 0);
    if (customWithData) return customWithData;
    const genericWithData = purchaseCandidates.find((key) => sumMetricValues(rows, key) > 0);
    if (genericWithData) return genericWithData;
    if (customCandidates.length > 0) return customCandidates[0];
    if (purchaseCandidates.length > 0) return purchaseCandidates[0];
    return SHEET_DERIVED_PURCHASES_KEY;
  }, [creativeSourceRows, sheetCreativeMetricOptions]);
  const creativeReachMetricKey = useMemo(
    () => pickFirstMatchingKey(sheetCreativeMetricOptions.map((metric) => metric.key), [/\breach\b/, /\balcance\b/]),
    [sheetCreativeMetricOptions],
  );
  const creativeImpressionsMetricKey = useMemo(
    () => pickFirstMatchingKey(sheetCreativeMetricOptions.map((metric) => metric.key), [/\bimpressions\b/, /\bimpressoes\b/]),
    [sheetCreativeMetricOptions],
  );
  const creativeClicksMetricKey = useMemo(
    () =>
      pickFirstMatchingKey(sheetCreativeMetricOptions.map((metric) => metric.key), [
        /\baction link clicks\b/,
        /\binline link clicks\b/,
        /\blink clicks?\b/,
        /\bclicks?\b/,
        /\bcliques?\b/,
      ]),
    [sheetCreativeMetricOptions],
  );
  const creativeFrequencyMetricKey = useMemo(
    () => pickFirstMatchingKey(sheetCreativeMetricOptions.map((metric) => metric.key), [/\bfrequency\b/, /\bfrequencia\b/]),
    [sheetCreativeMetricOptions],
  );
  const creativeCpcMetricKey = useMemo(
    () => pickFirstMatchingKey(sheetCreativeMetricOptions.map((metric) => metric.key), [/\bcpc\b/, /cost per click/, /custo por clique/]),
    [sheetCreativeMetricOptions],
  );
  const creativeCtrMetricKey = useMemo(
    () => pickFirstMatchingKey(sheetCreativeMetricOptions.map((metric) => metric.key), [/\bctr\b/, /click through rate/, /taxa de clique/]),
    [sheetCreativeMetricOptions],
  );
  const creativeCpaMetricKey = useMemo(() => {
    const keys = sheetCreativeMetricOptions.map((metric) => metric.key);
    return pickFirstMatchingKey(keys, [/derived cpa/, /\bcpa\b/, /cost per purchase/, /custo por compra/, /custo por venda/]) || SHEET_DERIVED_CPA_KEY;
  }, [sheetCreativeMetricOptions]);
  const sheetDefaultCreativeColumns = useMemo(() => {
    const fallback = sheetCreativeMetricOptions.slice(0, 5).map((metric) => metric.key);
    const prioritized = [
      creativePurchasesMetricKey,
      creativeReachMetricKey,
      creativeImpressionsMetricKey,
      creativeRevenueMetricKey,
      creativeRoasMetricKey,
      creativeCpaMetricKey,
      creativeClicksMetricKey,
    ].filter(Boolean) as string[];
    const unique = Array.from(new Set(prioritized));
    if (unique.length >= 5) return unique.slice(0, 5);
    return Array.from(new Set([...unique, ...fallback])).slice(0, 5);
  }, [
    creativeCpaMetricKey,
    creativeClicksMetricKey,
    creativeImpressionsMetricKey,
    creativePurchasesMetricKey,
    creativeReachMetricKey,
    creativeRevenueMetricKey,
    creativeRoasMetricKey,
    sheetCreativeMetricOptions,
  ]);

  React.useEffect(() => {
    if (project?.source_type === 'meta_ads') return;
    const available = sheetMetricOptions.map((option) => option.key);
    if (!available.length) return;

    const readStored = (key: string) => {
      try {
        const raw = window.localStorage.getItem(key);
        if (!raw) return [] as string[];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed.map((v: unknown) => String(v)).filter(Boolean) : [];
      } catch {
        return [] as string[];
      }
    };

    const clampToAvailable = (values: string[], fallbackCount: number) => {
      const filtered = Array.from(new Set(values.filter((value) => available.includes(value))));
      const filler = available.filter((value) => !filtered.includes(value));
      const merged = [...filtered, ...filler].slice(0, fallbackCount);
      if (merged.length > 0) return merged;
      return available.slice(0, fallbackCount);
    };

    setSheetBigNumberColumns((prev) => {
      const stored = readStored(sheetBigNumbersStorageKey);
      const seed = prev.length > 0 ? prev : (stored.length > 0 ? stored : sheetDefaultBigNumberColumns);
      const migrated = [...seed];
      const purchasesKey = sheetPurchasesMetricKey || SHEET_DERIVED_PURCHASES_KEY;
      const hasPurchases = purchasesKey && migrated.includes(purchasesKey);
      const legacyCustomCompraIndex = migrated.findIndex((key) => isCustomActionMetric(key) && /\bcompra\b/.test(normalizeMetricName(key)));
      if (!hasPurchases && purchasesKey && available.includes(purchasesKey) && legacyCustomCompraIndex >= 0) {
        migrated[legacyCustomCompraIndex] = purchasesKey;
      }
      return clampToAvailable(migrated, Math.max(8, migrated.length));
    });
    setSheetWeeklyMetricColumns((prev) => {
      const seed = prev.length > 0 ? prev : readStored(sheetWeeklyStorageKey);
      return clampToAvailable(seed, Math.max(5, seed.length));
    });
    setSheetCreativeMetricColumns((prev) => {
      const seed = prev.length > 0 ? prev : readStored(sheetCreativeStorageKey);
      return clampToAvailable(seed, Math.max(5, seed.length));
    });
    setSheetChartMetricColumns((prev) => {
      if (prev.length > 0) return clampToAvailable(prev, 4);
      return clampToAvailable(readStored(sheetChartStorageKey), 4);
    });
  }, [
    project?.source_type,
    sheetBigNumbersStorageKey,
    sheetDefaultBigNumberColumns,
    sheetChartStorageKey,
    sheetCreativeStorageKey,
    sheetMetricOptions,
    sheetPurchasesMetricKey,
    sheetWeeklyStorageKey,
  ]);

  const metaCampaignOptions = useMemo(() => {
    if (project?.source_type !== 'meta_ads') return [];

    const campaigns = (metaCampaignsQuery.data || []) as Array<{ id: string; name: string; effective_status?: string }>;
    if (campaigns.length === 0) {
      // Fallback: campaigns seen in insights for the selected period.
      const fromInsights = (metaCampaignTotalsQuery.data || []) as any[];
      const map = new Map<string, string>();
      for (const row of fromInsights) {
        if (row?.campaign_id && row?.campaign_name) {
          map.set(String(row.campaign_id), String(row.campaign_name));
        }
      }
      return Array.from(map.entries())
        .map(([id, name]) => ({ id, name }))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    }
    const activeFirst = [...campaigns].sort((a, b) => {
      const aActive = String(a.effective_status || '').toUpperCase() === 'ACTIVE' ? 0 : 1;
      const bActive = String(b.effective_status || '').toUpperCase() === 'ACTIVE' ? 0 : 1;
      if (aActive !== bActive) return aActive - bActive;
      return a.name.localeCompare(b.name, 'pt-BR');
    });

    return activeFirst.map((c) => ({ id: String(c.id), name: String(c.name), effective_status: c.effective_status }));
  }, [metaCampaignTotalsQuery.data, metaCampaignsQuery.data, project?.source_type]);

  const sheetCampaignOptionRows = useMemo(() => {
    if (project?.source_type === 'meta_ads') return [] as Array<Record<string, unknown>>;
    return [...(sourceRows as Array<Record<string, unknown>>), ...(discoverySourceRows as Array<Record<string, unknown>>), ...(considerationSourceRows as Array<Record<string, unknown>>)];
  }, [considerationSourceRows, discoverySourceRows, project?.source_type, sourceRows]);

  const sheetCampaignOptionColumnKey = useMemo(
    () =>
      findColumnKey(sheetCampaignOptionRows, [
        'campaign name',
        'campaign',
        'nome da campanha',
        'campanha',
      ]),
    [sheetCampaignOptionRows],
  );
  const sheetAdsetOptionColumnKey = useMemo(
    () =>
      findColumnKey(sheetCampaignOptionRows, [
        'adset name',
        'adset',
        'nome do conjunto',
        'conjunto',
      ]),
    [sheetCampaignOptionRows],
  );

  const sheetCampaignOptions = useMemo(() => {
    if (project?.source_type === 'meta_ads') return [];
    const values = new Set<string>();
    if (sheetCampaignOptionColumnKey) {
      for (const row of sheetCampaignOptionRows) {
        const value = String(row?.[sheetCampaignOptionColumnKey] ?? '').trim();
        if (value) values.add(value);
      }
    }
    if (sheetAdsetOptionColumnKey) {
      for (const row of sheetCampaignOptionRows) {
        const value = String(row?.[sheetAdsetOptionColumnKey] ?? '').trim();
        if (value) values.add(value);
      }
    }
    return Array.from(values)
      .map((name) => ({ id: name, name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [project?.source_type, sheetAdsetOptionColumnKey, sheetCampaignOptionColumnKey, sheetCampaignOptionRows]);

  const googleCampaignOptions = useMemo(() => {
    if (!isGoogleSheetView) return [];

    const campaigns = (googleAdsCampaignOverviewQuery.data?.campaigns || [])
      .filter((campaign) => Number(campaign.spend || 0) > 0)
      .map((campaign) => ({
        id: String(campaign.id),
        name: String(campaign.name || ''),
        effective_status: Number(campaign.spend || 0) > 0 ? 'ACTIVE' : undefined,
      }))
      .filter((campaign) => campaign.id && campaign.name);

    return campaigns.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [googleAdsCampaignOverviewQuery.data, isGoogleSheetView]);

  const campaignOptions =
    project?.source_type === 'meta_ads'
      ? metaCampaignOptions
      : (isGoogleSheetView ? googleCampaignOptions : sheetCampaignOptions);

  const metaWeeklyMetricOptions = useMemo(() => {
    const allowedKeys = [
      'impressions',
      'result',
      'reach',
      'messages',
      'purchases',
      'checkout_views',
      'roi',
      'hook_rate',
      'hold_rate',
      'profile_visits',
      'inline_link_clicks',
      'landing_views',
      'frequency',
      'thruplay',
      'cpc',
      'cpm',
      'ctr',
      'cost_per_profile_visit',
      'cost_per_message',
      'cost_per_lead',
      'cost_per_purchase',
      'cost_per_result',
      'connect_rate',
    ];

    return allowedKeys.map((key) => ({
      key,
      label: getMetaMetricLabel(key),
      format: getMetaMetricFormat(key),
    }));
  }, []);

  // Colunas efetivas: com o link travado vale o retrato salvo, senão a escolha atual
  const metaWeeklyColumns = useMemo(
    () => applyLocked(lockedSelection?.weekly, metaWeeklyMetricOptions, weeklyColumnsState),
    [lockedSelection, metaWeeklyMetricOptions, weeklyColumnsState],
  );
  const metaCreativeColumns = useMemo(
    () => applyLocked(lockedSelection?.creative, metaWeeklyMetricOptions, creativeColumnsState),
    [lockedSelection, metaWeeklyMetricOptions, creativeColumnsState],
  );
  const sheetWeeklyColumns = useMemo(
    () => applyLocked(lockedSelection?.weekly, sheetMetricOptions, sheetWeeklyColumnsState),
    [lockedSelection, sheetMetricOptions, sheetWeeklyColumnsState],
  );
  const sheetCreativeColumns = useMemo(
    () => applyLocked(lockedSelection?.creative, sheetCreativeMetricOptions, sheetCreativeColumnsState),
    [lockedSelection, sheetCreativeMetricOptions, sheetCreativeColumnsState],
  );
  const sheetBigNumberColumns = useMemo(
    () => applyLocked(lockedSelection?.bigNumbers, sheetMetricOptions, sheetBigNumbersState),
    [lockedSelection, sheetMetricOptions, sheetBigNumbersState],
  );
  const weeklyMetricColumns = project?.source_type === 'meta_ads' ? metaWeeklyColumns : sheetWeeklyColumns;
  const creativeMetricColumns = project?.source_type === 'meta_ads' ? metaCreativeColumns : sheetCreativeColumns;

  const rowsAfterCampaignFilter = useMemo(() => {
    if (project?.source_type !== 'meta_ads') {
      if (selectedCampaignIds.length === 0) return sourceRows;
      const selectedSet = new Set(selectedCampaignIds.map((id) => String(id)));
      return sourceRows.filter((row) => {
        const campaign = sheetCampaignColumnKey ? String(row?.[sheetCampaignColumnKey] ?? '').trim() : '';
        const adset = sheetAdsetFilterColumnKey ? String(row?.[sheetAdsetFilterColumnKey] ?? '').trim() : '';
        return (campaign && selectedSet.has(campaign)) || (adset && selectedSet.has(adset));
      });
    }
    if (selectedCampaignIds.length === 0) return metaAccountRows;
    const selectedSet = new Set(selectedCampaignIds.map((id) => String(id)));
    return sourceRows.filter((r) => selectedSet.has(String(r?.campaign_id || '')));
  }, [metaAccountRows, project?.source_type, selectedCampaignIds, sheetAdsetFilterColumnKey, sheetCampaignColumnKey, sourceRows]);

  const aggregatedMetaRows = useMemo(() => {
    if (project?.source_type !== 'meta_ads') return rowsAfterCampaignFilter;

    // If no campaign selected, we already queried account-level rows (no aggregation needed).
    if (selectedCampaignIds.length === 0) {
      return [...rowsAfterCampaignFilter].sort((a, b) =>
        String(a?.date || a?.date_start || '').localeCompare(String(b?.date || b?.date_start || ''))
      );
    }

    const byDate = new Map<string, any>();
    for (const row of rowsAfterCampaignFilter) {
      const date = String(row?.date || row?.date_start || '');
      if (!date) continue;
      const current = byDate.get(date) || {
        date,
        impressions: 0,
        reach: 0,
        clicks: 0,
        inline_link_clicks: 0,
        spend: 0,
        leads: 0,
        messages: 0,
        profile_visits: 0,
        instagram_follows: 0,
        purchases: 0,
        purchase_value: 0,
        landing_views: 0,
        checkout_views: 0,
        video3s: 0,
        video15s: 0,
        thruplay: 0,
        actions_map: {} as Record<string, number>,
        action_values_map: {} as Record<string, number>,
      };
      current.impressions += Number(row?.impressions || 0);
      current.reach = Math.max(current.reach, Number(row?.reach || 0));
      current.clicks += Number(row?.clicks || 0);
      current.inline_link_clicks += Number(row?.inline_link_clicks || 0);
      current.spend += Number(row?.spend || 0);
      current.leads += Number(row?.leads || 0);
      current.messages += Number(row?.messages || 0);
      current.profile_visits += Number(row?.profile_visits || 0);
      current.instagram_follows += Number(row?.instagram_follows || 0);
      current.purchases += Number(row?.purchases || 0);
      current.purchase_value += Number(row?.purchase_value || 0);
      current.landing_views += Number(row?.landing_views || 0);
      current.checkout_views += Number(row?.checkout_views || 0);
      current.video3s += Number(row?.video3s || 0);
      current.video15s += Number(row?.video15s || 0);
      current.thruplay += Number(row?.thruplay || 0);
      const actionsMap = (row?.actions_map || {}) as Record<string, number>;
      for (const [actionType, value] of Object.entries(actionsMap)) {
        current.actions_map[actionType] = Number(current.actions_map[actionType] || 0) + Number(value || 0);
      }
      const actionValuesMap = (row?.action_values_map || {}) as Record<string, number>;
      for (const [actionType, value] of Object.entries(actionValuesMap)) {
        current.action_values_map[actionType] = Number(current.action_values_map[actionType] || 0) + Number(value || 0);
      }
      byDate.set(date, current);
    }

    return Array.from(byDate.values())
      .map((r) => {
        const impressions = Number(r?.impressions || 0);
        const reach = Number(r?.reach || 0);
        const clicks = Number(r?.clicks || 0);
        const spend = Number(r?.spend || 0);
        const leads = Number(r?.leads || 0);
        const purchases = Number(r?.purchases || 0);
        const purchaseValue = Number(r?.purchase_value || 0);
        const video3s = Number(r?.video3s || 0);
        const video15s = Number(r?.video15s || 0);
        const thruplay = Number(r?.thruplay || 0);

        return {
          ...r,
          frequency: reach > 0 ? impressions / reach : 0,
          roas: spend > 0 ? purchaseValue / spend : 0,
          // Recompute derived metrics for aggregated rows
          ctr: impressions > 0 ? (clicks / impressions) * 100 : 0,
          cpc: clicks > 0 ? spend / clicks : 0,
          cpm: impressions > 0 ? (spend / impressions) * 1000 : 0,
          cpl: leads > 0 ? spend / leads : 0,
          cpa: purchases > 0 ? spend / purchases : 0,
          hook_rate: impressions > 0 ? video3s / impressions : 0,
          hold_rate: impressions > 0 ? (video15s || thruplay) / impressions : 0,
          actions_map: r.actions_map || {},
          action_values_map: r.action_values_map || {},
        };
      })
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  }, [project?.source_type, rowsAfterCampaignFilter, selectedCampaignIds]);

  // 4. Apply Filters
  const filteredRows = useMemo(() => {
    if (!aggregatedMetaRows.length) return [];

    return aggregatedMetaRows.filter(row => {
      // Date Filter
      if (dateRange?.from) {
        const dateKey =
          project?.source_type === 'meta_ads'
            ? (Object.keys(row).find((k) => k.toLowerCase().includes('data') || k.toLowerCase().includes('date') || k === 'date' || k === 'date_start') || null)
            : (sheetDateColumnKey || Object.keys(row).find((k) => k.toLowerCase().includes('data') || k.toLowerCase().includes('date')) || null);
        if (!dateKey || !row[dateKey]) return false;
        const rowDate = parseSheetDateValue(row[dateKey]);
        if (!rowDate) return false;
        const from = new Date(dateRange.from!);
        from.setHours(0, 0, 0, 0);
        const to = dateRange.to ? new Date(dateRange.to) : new Date();
        to.setHours(23, 59, 59, 999);
        if (rowDate < from) return false;
        if (rowDate > to) return false;
      }

      // Creative Filter
      if (selectedCreative) {
        const hasSheetCreativeColumn =
          project?.source_type !== 'meta_ads' &&
          Boolean(sheetAdNameColumnKey || sheetPermalinkColumnKey || sheetAdsetNameColumnKey);
        if (hasSheetCreativeColumn) {
          if (getSheetCreativeName(row) !== selectedCreative) return false;
        } else {
          const creativeKey = Object.keys(row).find(k =>
            k.toLowerCase().includes('criativo') || k.toLowerCase().includes('creative') || k.toLowerCase().includes('adset')
          );
          if (creativeKey && row[creativeKey] !== selectedCreative) return false;
        }
      }

      return true;
    });
  }, [aggregatedMetaRows, dateRange, project?.source_type, selectedCreative, getSheetCreativeName, sheetAdNameColumnKey, sheetAdsetNameColumnKey, sheetPermalinkColumnKey, sheetDateColumnKey]);

  const filteredCreativeRows = useMemo(() => {
    if (project?.source_type === 'meta_ads') return [];
    if (!creativeSourceRows.length) return [];

    return (creativeSourceRows as Array<Record<string, unknown>>).filter((row) => {
      if (dateRange?.from) {
        const dateKey =
          sheetCreativeDateColumnKey ||
          Object.keys(row).find((k) => k.toLowerCase().includes('data') || k.toLowerCase().includes('date')) ||
          null;
        // Abas de criativos "resumo" (uma linha por anúncio) não têm coluna de data.
        // Nesse caso não há como filtrar por período, então mantemos a linha em vez de descartá-la.
        if (dateKey && row[dateKey]) {
          const rowDate = parseSheetDateValue(row[dateKey]);
          if (rowDate) {
            const from = new Date(dateRange.from);
            from.setHours(0, 0, 0, 0);
            const to = dateRange.to ? new Date(dateRange.to) : new Date();
            to.setHours(23, 59, 59, 999);
            if (rowDate < from) return false;
            if (rowDate > to) return false;
          }
        }
      }

      if (selectedCreative) {
        const hasCreativeColumn = Boolean(sheetAdNameColumnKey || sheetPermalinkColumnKey || sheetAdsetNameColumnKey);
        if (hasCreativeColumn && getSheetCreativeName(row) !== selectedCreative) {
          return false;
        }
      }

      return true;
    });
  }, [
    creativeSourceRows,
    dateRange,
    project?.source_type,
    selectedCreative,
    getSheetCreativeName,
    sheetAdNameColumnKey,
    sheetAdsetNameColumnKey,
    sheetPermalinkColumnKey,
    sheetCreativeDateColumnKey,
  ]);

  // 5. Process Data
  const effectiveMappings = useMemo(() => {
    if (project?.source_type !== 'meta_ads') return resolvedMappings || [];

    // For Meta Ads we can render meaningful KPIs even if the user didn't configure mappings yet.
    return [
      {
        id: 'meta_spend',
        project_id: projectId,
        source_column: 'spend',
        mapped_to: 'big_number',
        mapped_to_key: null,
        display_name: 'Gasto',
        data_type: 'number',
        is_big_number: true,
        is_funnel_step: false,
        funnel_order: null,
        format_options: { format_type: 'currency' },
        created_at: new Date().toISOString(),
      },
      {
        id: 'meta_impressions',
        project_id: projectId,
        source_column: 'impressions',
        mapped_to: 'big_number',
        mapped_to_key: null,
        display_name: 'Impressões',
        data_type: 'number',
        is_big_number: true,
        is_funnel_step: false,
        funnel_order: null,
        format_options: { format_type: 'number' },
        created_at: new Date().toISOString(),
      },
      {
        id: 'meta_clicks',
        project_id: projectId,
        source_column: 'clicks',
        mapped_to: 'big_number',
        mapped_to_key: null,
        display_name: 'Cliques',
        data_type: 'number',
        is_big_number: true,
        is_funnel_step: false,
        funnel_order: null,
        format_options: { format_type: 'number' },
        created_at: new Date().toISOString(),
      },
      {
        id: 'meta_ctr',
        project_id: projectId,
        source_column: 'ctr',
        mapped_to: 'big_number',
        mapped_to_key: null,
        display_name: 'CTR',
        data_type: 'number',
        is_big_number: true,
        is_funnel_step: false,
        funnel_order: null,
        format_options: { format_type: 'percent' },
        created_at: new Date().toISOString(),
      },
      {
        id: 'meta_cpc',
        project_id: projectId,
        source_column: 'cpc',
        mapped_to: 'big_number',
        mapped_to_key: null,
        display_name: 'CPC',
        data_type: 'number',
        is_big_number: true,
        is_funnel_step: false,
        funnel_order: null,
        format_options: { format_type: 'currency' },
        created_at: new Date().toISOString(),
      },
      {
        id: 'meta_cpl',
        project_id: projectId,
        source_column: 'cpl',
        mapped_to: 'big_number',
        mapped_to_key: null,
        display_name: 'CPL',
        data_type: 'number',
        is_big_number: true,
        is_funnel_step: false,
        funnel_order: null,
        format_options: { format_type: 'currency' },
        created_at: new Date().toISOString(),
      },
      {
        id: 'meta_leads_funnel',
        project_id: projectId,
        source_column: 'leads',
        mapped_to: 'funnel',
        mapped_to_key: null,
        display_name: 'Leads',
        data_type: 'number',
        is_big_number: false,
        is_funnel_step: true,
        funnel_order: 1,
        format_options: { format_type: 'number' },
        created_at: new Date().toISOString(),
      },
    ] as any[];
  }, [resolvedMappings, adAccountId, project?.source_type, projectId]);

  const processedData = useMemo(() => {
    return processDashboardData(filteredRows, effectiveMappings as any);
  }, [filteredRows, effectiveMappings]);

  const filteredDistributionRows = useMemo(() => {
    if (project?.source_type === 'meta_ads') return [];
    const selectedSet = selectedCampaignIds.length > 0 ? new Set(selectedCampaignIds.map((id) => String(id))) : null;
    return (distributionSourceRows as Array<Record<string, unknown>>).filter((row) => {
      if (selectedSet) {
        const campaign = distributionCampaignColumnKey ? String(row?.[distributionCampaignColumnKey] ?? '').trim() : '';
        const adset = distributionAdsetFilterColumnKey ? String(row?.[distributionAdsetFilterColumnKey] ?? '').trim() : '';
        if (!(campaign && selectedSet.has(campaign)) && !(adset && selectedSet.has(adset))) return false;
      }

      if (distributionPhase !== 'all' && project?.source_type === 'meta_ads') {
        const campaign = distributionCampaignColumnKey ? String(row?.[distributionCampaignColumnKey] ?? '').toLowerCase() : '';
        const adset = distributionAdsetFilterColumnKey ? String(row?.[distributionAdsetFilterColumnKey] ?? '').toLowerCase() : '';
        const haystack = `${campaign} ${adset}`;
        if (!haystack.includes(distributionPhase)) return false;
      }

      if (dateRange?.from) {
        const key = distributionDateColumnKey || Object.keys(row).find((k) => k.toLowerCase().includes('data') || k.toLowerCase().includes('date'));
        if (!key || !row[key]) return false;
        const rowDate = parseSheetDateValue(row[key]);
        if (!rowDate) return false;
        const from = new Date(dateRange.from);
        from.setHours(0, 0, 0, 0);
        const to = dateRange.to ? new Date(dateRange.to) : new Date();
        to.setHours(23, 59, 59, 999);
        if (rowDate < from || rowDate > to) return false;
      }

      return true;
    });
  }, [
    dateRange,
    distributionPhase,
    distributionAdsetFilterColumnKey,
    distributionCampaignColumnKey,
    distributionDateColumnKey,
    distributionSourceRows,
    project?.source_type,
    selectedCampaignIds,
  ]);

  const sheetDistributionData = useMemo(() => {
    if (project?.source_type === 'meta_ads') return null;

    const byPlatform = new Map<string, { reach: number; engagement: number; count: number }>();
    let totalReach = 0;
    let totalImpressions = 0;
    let totalVideoViews3s = 0;
    let totalThruplayViews = 0;
    let totalFollowers = 0;
    let totalEngagement = 0;
    let engagementCount = 0;
    let totalSpend = 0;
    let totalProfileVisits = 0;
    let totalLinkClicks = 0;
    let totalFrequencyFromField = 0;
    let frequencyFieldCount = 0;
    let totalCpcFromField = 0;
    let cpcFieldCount = 0;
    let totalCtrFromField = 0;
    let ctrFieldCount = 0;
    let permalinkCount = 0;
    let totalCheckouts = 0;
    let totalPurchases = 0;
    let totalRoas = 0;
    let roasCount = 0;
    let totalRevenueFromField = 0;
    let totalCpaFromField = 0;
    let cpaFieldCount = 0;
    let totalCpm = 0;
    let cpmCount = 0;
    let totalLandingPageViews = 0;
    let totalLeads = 0;
    let totalCostPerLeadFromField = 0;
    let costPerLeadFieldCount = 0;
    const byCreative = new Map<string, { spend: number; revenue: number; reach: number; impressions: number; clicks: number; video3s: number; thruplay: number; followers: number; profileVisits: number; purchases: number; checkouts: number; metrics: Record<string, number>; metricCounts: Record<string, number>; link?: string; thumbnail?: string }>();
    const averageMetricKeys = new Set(
      distributionSheetMetricOptions
        .filter((metric) => metric.format === 'percentage' || metric.format === 'decimal')
        .map((metric) => metric.key),
    );
    let totalRevenue = 0;

    for (const row of filteredDistributionRows as Array<Record<string, unknown>>) {
      const reach = parseSheetNumber(distributionReachColumnKey ? row?.[distributionReachColumnKey] : 0);
      const impressions = parseSheetNumber(distributionImpressionsColumnKey ? row?.[distributionImpressionsColumnKey] : 0);
      const engagement = parseSheetNumber(distributionEngagementColumnKey ? row?.[distributionEngagementColumnKey] : 0);
      const frequencyFromField = parseSheetNumber(distributionFrequencyColumnKey ? row?.[distributionFrequencyColumnKey] : 0);
      const cpcFromField = parseSheetNumber(distributionCpcColumnKey ? row?.[distributionCpcColumnKey] : 0);
      const ctrFromField = parseSheetNumber(distributionCtrColumnKey ? row?.[distributionCtrColumnKey] : 0);
      const video3s = parseSheetNumber(distributionVideo3sColumnKey ? row?.[distributionVideo3sColumnKey] : 0);
      const thruplay = parseSheetNumber(distributionThruplayColumnKey ? row?.[distributionThruplayColumnKey] : 0);
      const videoViews = video3s > 0 ? video3s : parseSheetNumber(distributionVideoViewsColumnKey ? row?.[distributionVideoViewsColumnKey] : 0);
      const followers = parseSheetNumber(distributionFollowersColumnKey ? row?.[distributionFollowersColumnKey] : 0);
      const spend = parseSheetNumber(distributionSpendColumnKey ? row?.[distributionSpendColumnKey] : 0);
      const profileVisits = parseSheetNumber(distributionProfileVisitsColumnKey ? row?.[distributionProfileVisitsColumnKey] : 0);
      const checkouts = parseSheetNumber(distributionCheckoutColumnKey ? row?.[distributionCheckoutColumnKey] : 0);
      const purchases = parseSheetNumber(distributionPurchasesColumnKey ? row?.[distributionPurchasesColumnKey] : 0);
      const roas = parseSheetNumber(distributionRoasColumnKey ? row?.[distributionRoasColumnKey] : 0);
      const revenueFromField = parseSheetNumber(distributionRevenueColumnKey ? row?.[distributionRevenueColumnKey] : 0);
      const cpaFromField = parseSheetNumber(distributionCpaColumnKey ? row?.[distributionCpaColumnKey] : 0);
      const revenueFromRow = roas > 0 ? roas * spend : 0;
      const cpm = parseSheetNumber(distributionCpmColumnKey ? row?.[distributionCpmColumnKey] : 0);
      const clicks = parseSheetNumber(distributionLinkClicksColumnKey ? row?.[distributionLinkClicksColumnKey] : 0);
      const landingPageViews = parseSheetNumber(distributionLandingPageViewColumnKey ? row?.[distributionLandingPageViewColumnKey] : 0);
      const leads = parseSheetNumber(distributionLeadsColumnKey ? row?.[distributionLeadsColumnKey] : 0);
      const costPerLeadFromField = parseSheetNumber(distributionCostPerLeadColumnKey ? row?.[distributionCostPerLeadColumnKey] : 0);
      const creativeName = String(distributionAdNameColumnKey ? row?.[distributionAdNameColumnKey] : '').trim();
      const creativeLink = String(distributionPermalinkColumnKey ? row?.[distributionPermalinkColumnKey] ?? '' : '').trim();
      const creativeThumbnail = String(distributionThumbnailColumnKey ? row?.[distributionThumbnailColumnKey] ?? '' : '').trim();
      const platformRaw = distributionPlatformColumnKey ? row?.[distributionPlatformColumnKey] : null;
      const platform = String(platformRaw ?? 'Outros').trim() || 'Outros';

      totalReach += reach;
      totalImpressions += impressions;
      totalVideoViews3s += videoViews;
      totalThruplayViews += thruplay;
      totalFollowers += followers;
      totalSpend += spend;
      totalProfileVisits += profileVisits;
      totalLinkClicks += clicks;
      totalLandingPageViews += landingPageViews;
      totalLeads += leads;
      if (costPerLeadFromField > 0) {
        totalCostPerLeadFromField += costPerLeadFromField;
        costPerLeadFieldCount += 1;
      }
      if (frequencyFromField > 0) {
        totalFrequencyFromField += frequencyFromField;
        frequencyFieldCount += 1;
      }
      if (cpcFromField > 0) {
        totalCpcFromField += cpcFromField;
        cpcFieldCount += 1;
      }
      if (ctrFromField > 0) {
        totalCtrFromField += ctrFromField;
        ctrFieldCount += 1;
      }
      if (creativeLink) permalinkCount += 1;
      totalCheckouts += checkouts;
      totalPurchases += purchases;
      if (revenueFromField > 0) {
        totalRevenueFromField += revenueFromField;
      }
      if (cpaFromField > 0) {
        totalCpaFromField += cpaFromField;
        cpaFieldCount += 1;
      }
      totalRevenue += revenueFromRow;
      if (roas > 0) {
        totalRoas += roas;
        roasCount += 1;
      }
      if (cpm > 0) {
        totalCpm += cpm;
        cpmCount += 1;
      }

      if (engagement > 0) {
        totalEngagement += engagement;
        engagementCount += 1;
      }

      const current = byPlatform.get(platform) || { reach: 0, engagement: 0, count: 0 };
      current.reach += reach;
      current.engagement += engagement;
      if (engagement > 0) current.count += 1;
      byPlatform.set(platform, current);

      if (creativeName) {
        const currentCreative = byCreative.get(creativeName) || { spend: 0, revenue: 0, reach: 0, impressions: 0, clicks: 0, video3s: 0, thruplay: 0, followers: 0, profileVisits: 0, purchases: 0, checkouts: 0, metrics: {}, metricCounts: {}, link: undefined, thumbnail: undefined };
        currentCreative.spend += spend;
        currentCreative.revenue += revenueFromRow;
        currentCreative.reach += reach;
        currentCreative.impressions += impressions;
        currentCreative.clicks += clicks;
        currentCreative.video3s += videoViews;
        currentCreative.thruplay += thruplay;
        currentCreative.followers += followers;
        currentCreative.profileVisits += profileVisits;
        currentCreative.purchases += purchases;
        currentCreative.checkouts += checkouts;
        for (const metric of distributionSheetMetricOptions) {
          const rawMetric = row?.[metric.key];
          const hasValue = String(rawMetric ?? '').trim().length > 0;
          if (!hasValue) continue;
          const metricValue = parseSheetNumber(rawMetric);
          currentCreative.metrics[metric.key] = Number(currentCreative.metrics[metric.key] || 0) + metricValue;
          if (averageMetricKeys.has(metric.key)) {
            currentCreative.metricCounts[metric.key] = Number(currentCreative.metricCounts[metric.key] || 0) + 1;
          }
        }
        if (creativeLink && !currentCreative.link) currentCreative.link = creativeLink;
        if (creativeThumbnail && !currentCreative.thumbnail) currentCreative.thumbnail = creativeThumbnail;
        byCreative.set(creativeName, currentCreative);
      }
    }

    const platformBreakdown = Array.from(byPlatform.entries()).map(([platform, stats]) => ({
      platform,
      reach: stats.reach,
      engagement: stats.count > 0 ? stats.engagement / stats.count : 0,
    }));

    return {
      totalReach,
      totalImpressions,
      frequency: totalReach > 0 ? totalImpressions / totalReach : (frequencyFieldCount > 0 ? totalFrequencyFromField / frequencyFieldCount : 0),
      totalLinkClicks,
      cpc: totalLinkClicks > 0 ? totalSpend / totalLinkClicks : (cpcFieldCount > 0 ? totalCpcFromField / cpcFieldCount : 0),
      ctr: ctrFieldCount > 0 ? totalCtrFromField / ctrFieldCount : (totalImpressions > 0 ? (totalLinkClicks / totalImpressions) * 100 : 0),
      avgEngagement: engagementCount > 0 ? totalEngagement / engagementCount : 0,
      videoViews: totalVideoViews3s,
      videoViews3s: totalVideoViews3s,
      thruplayViews: totalThruplayViews,
      followersGained: totalFollowers,
      permalinkCount,
      spend: totalSpend,
      revenue: totalRevenueFromField > 0 ? totalRevenueFromField : totalRevenue,
      profileVisits: totalProfileVisits,
      checkouts: totalCheckouts,
      purchases: totalPurchases,
      landingPageViews: totalLandingPageViews,
      leads: totalLeads,
      costPerLead:
        totalLeads > 0
          ? totalSpend / totalLeads
          : (costPerLeadFieldCount > 0 ? totalCostPerLeadFromField / costPerLeadFieldCount : 0),
      roas:
        totalSpend > 0
          ? ((totalRevenueFromField > 0 ? totalRevenueFromField : totalRevenue) / totalSpend)
          : (roasCount > 0 ? totalRoas / roasCount : 0),
      cpa:
        totalPurchases > 0
          ? totalSpend / totalPurchases
          : (cpaFieldCount > 0 ? totalCpaFromField / cpaFieldCount : 0),
      cpm: cpmCount > 0 ? totalCpm / cpmCount : (totalImpressions > 0 ? (totalSpend / totalImpressions) * 1000 : 0),
      costPerProfileVisit: totalProfileVisits > 0 ? totalSpend / totalProfileVisits : 0,
      costPerEngagement: totalEngagement > 0 ? totalSpend / totalEngagement : 0,
      costPerFollower: totalFollowers > 0 ? totalSpend / totalFollowers : 0,
      activeCreatives: byCreative.size,
      topCreatives: Array.from(byCreative.entries())
        .map(([name, stats]) => {
          const dynamicMetrics = { ...stats.metrics };
          for (const metric of distributionSheetMetricOptions) {
            if (!averageMetricKeys.has(metric.key)) continue;
            const count = Number(stats.metricCounts[metric.key] || 0);
            if (count > 0) {
              dynamicMetrics[metric.key] = Number(stats.metrics[metric.key] || 0) / count;
            }
          }
          const ctrFromField =
            distributionCtrColumnKey && Number(dynamicMetrics[distributionCtrColumnKey] || 0) > 0
              ? Number(dynamicMetrics[distributionCtrColumnKey] || 0)
              : 0;
          return {
          name,
          spend: stats.spend,
          revenue: stats.revenue,
          reach: stats.reach,
          impressions: stats.impressions,
          clicks: stats.clicks,
          video3s: stats.video3s,
          thruplay: stats.thruplay,
          followers: stats.followers,
          profileVisits: stats.profileVisits,
          purchases: stats.purchases,
          checkouts: stats.checkouts,
          frequency: stats.reach > 0 ? stats.impressions / stats.reach : 0,
          ctr: ctrFromField > 0 ? ctrFromField : (stats.impressions > 0 ? (stats.clicks / stats.impressions) * 100 : 0),
          cpc: stats.clicks > 0 ? stats.spend / stats.clicks : 0,
          cpm: stats.impressions > 0 ? (stats.spend / stats.impressions) * 1000 : 0,
          roas: stats.spend > 0 ? stats.revenue / stats.spend : 0,
          cpa: stats.purchases > 0 ? stats.spend / stats.purchases : 0,
          costPerFollower: stats.followers > 0 ? stats.spend / stats.followers : 0,
          metrics: dynamicMetrics,
          link: stats.link,
          thumbnail: stats.thumbnail,
          };
        })
        .sort((a, b) => {
          const scoreA = Number(a.profileVisits || a.clicks || a.thruplay || a.impressions || 0);
          const scoreB = Number(b.profileVisits || b.clicks || b.thruplay || b.impressions || 0);
          return scoreB - scoreA;
        })
        .slice(0, 8),
      platformBreakdown,
    };
  }, [
    distributionAdNameColumnKey,
    distributionCheckoutColumnKey,
    distributionCpcColumnKey,
    distributionCpaColumnKey,
    distributionCpmColumnKey,
    distributionCtrColumnKey,
    distributionEngagementColumnKey,
    distributionFollowersColumnKey,
    distributionFrequencyColumnKey,
    distributionImpressionsColumnKey,
    distributionLinkClicksColumnKey,
    distributionLandingPageViewColumnKey,
    distributionLeadsColumnKey,
    distributionCostPerLeadColumnKey,
    distributionProfileVisitsColumnKey,
    distributionPlatformColumnKey,
    distributionPermalinkColumnKey,
    distributionPurchasesColumnKey,
    distributionReachColumnKey,
    distributionRevenueColumnKey,
    distributionRoasColumnKey,
    distributionSheetMetricOptions,
    distributionSpendColumnKey,
    distributionThruplayColumnKey,
    distributionThumbnailColumnKey,
    distributionVideo3sColumnKey,
    distributionVideoViewsColumnKey,
    filteredDistributionRows,
    project?.source_type,
  ]);

  const sheetWeeklyData = useMemo(() => {
    if (project?.source_type === 'meta_ads') return [];
    if (!sheetDateColumnKey) return [];

    const byBucket = new Map<string, Record<string, unknown>>();
    for (const row of filteredRows as Array<Record<string, unknown>>) {
      const rawDate = row?.[sheetDateColumnKey];
      if (!rawDate) continue;
      const parsedDate = parseSheetDateValue(rawDate);
      if (!parsedDate) continue;

      let bucketKey = '';
      if (viewMode === 'day') {
        bucketKey = format(parsedDate, 'yyyy-MM-dd');
      } else if (viewMode === 'month') {
        bucketKey = format(startOfMonth(parsedDate), 'yyyy-MM');
      } else {
        bucketKey = format(startOfWeek(parsedDate, { weekStartsOn: 0 }), 'yyyy-MM-dd');
      }

      const current = byBucket.get(bucketKey) || { periodKey: bucketKey };
      current.__row_count = parseSheetNumber(current.__row_count) + 1;
      const canRecomputeRoas = Boolean(sheetRoasMetricKey && sheetInvestmentMetricKey && sheetRevenueMetricKey);
      for (const metric of sheetMetricOptions) {
        if (canRecomputeRoas && sheetRoasMetricKey && metric.key === sheetRoasMetricKey) continue;
        const currentValue = parseSheetNumber(current[metric.key]);
        const nextValue =
          metric.key === SHEET_DERIVED_REVENUE_KEY
            ? (() => {
                const spend = sheetInvestmentMetricKey ? parseSheetNumber(row?.[sheetInvestmentMetricKey]) : 0;
                const rowRoas = sheetRoasMetricKey ? parseSheetNumber(row?.[sheetRoasMetricKey]) : 0;
                return spend > 0 && rowRoas > 0 ? spend * rowRoas : 0;
              })()
            : parseSheetNumber(row?.[metric.key]);
        current[metric.key] = currentValue + nextValue;
      }
      if (canRecomputeRoas && sheetRoasMetricKey && sheetInvestmentMetricKey && sheetRevenueMetricKey) {
        const invest = parseSheetNumber(current[sheetInvestmentMetricKey]);
        const revenue = parseSheetNumber(current[sheetRevenueMetricKey]);
        current[sheetRoasMetricKey] = invest > 0 ? revenue / invest : 0;
      }
      byBucket.set(bucketKey, current);
    }

    const ctrMetricKeys = sheetMetricOptions
      .filter((metric) => isCtrLikeMetric(metric.key, metric.label))
      .map((metric) => metric.key);

    for (const values of byBucket.values()) {
      const rowCount = parseSheetNumber(values.__row_count);
      if (sheetFrequencyMetricKey) {
        if (sheetImpressionsMetricKey && sheetReachMetricKey) {
          const impressions = parseSheetNumber(values[sheetImpressionsMetricKey]);
          const reach = parseSheetNumber(values[sheetReachMetricKey]);
          values[sheetFrequencyMetricKey] = reach > 0 ? impressions / reach : 0;
        } else if (rowCount > 0) {
          values[sheetFrequencyMetricKey] = parseSheetNumber(values[sheetFrequencyMetricKey]) / rowCount;
        }
      }
      if (sheetCpcMetricKey) {
        if (sheetInvestmentMetricKey && sheetClicksMetricKey) {
          const spend = parseSheetNumber(values[sheetInvestmentMetricKey]);
          const clicks = parseSheetNumber(values[sheetClicksMetricKey]);
          values[sheetCpcMetricKey] = clicks > 0 ? spend / clicks : 0;
        } else if (rowCount > 0) {
          values[sheetCpcMetricKey] = parseSheetNumber(values[sheetCpcMetricKey]) / rowCount;
        }
      }
      if (sheetCpaMetricKey) {
        if (sheetInvestmentMetricKey && sheetPurchasesMetricKey) {
          const spend = parseSheetNumber(values[sheetInvestmentMetricKey]);
          const purchases = parseSheetNumber(values[sheetPurchasesMetricKey]);
          values[sheetCpaMetricKey] = purchases > 0 ? spend / purchases : 0;
        } else if (rowCount > 0) {
          values[sheetCpaMetricKey] = parseSheetNumber(values[sheetCpaMetricKey]) / rowCount;
        }
      }
      if (sheetCpaLastClickMetricKey) {
        if (sheetInvestmentMetricKey && sheetPurchasesLastClickMetricKey) {
          const spend = parseSheetNumber(values[sheetInvestmentMetricKey]);
          const purchasesLastClick = parseSheetNumber(values[sheetPurchasesLastClickMetricKey]);
          values[sheetCpaLastClickMetricKey] = purchasesLastClick > 0 ? spend / purchasesLastClick : 0;
        } else if (rowCount > 0) {
          values[sheetCpaLastClickMetricKey] = parseSheetNumber(values[sheetCpaLastClickMetricKey]) / rowCount;
        }
      }
      if (ctrMetricKeys.length > 0) {
        for (const ctrKey of ctrMetricKeys) {
          values[ctrKey] = rowCount > 0 ? parseSheetNumber(values[ctrKey]) / rowCount : 0;
        }
      } else if (sheetCtrMetricKey) {
        if (rowCount > 0) {
          values[sheetCtrMetricKey] = parseSheetNumber(values[sheetCtrMetricKey]) / rowCount;
        } else if (sheetClicksMetricKey && sheetImpressionsMetricKey) {
          const clicks = parseSheetNumber(values[sheetClicksMetricKey]);
          const impressions = parseSheetNumber(values[sheetImpressionsMetricKey]);
          values[sheetCtrMetricKey] = impressions > 0 ? (clicks / impressions) * 100 : 0;
        }
      }
      if (sheetRoasMetricKey && (!sheetInvestmentMetricKey || !sheetRevenueMetricKey) && rowCount > 0) {
        values[sheetRoasMetricKey] = parseSheetNumber(values[sheetRoasMetricKey]) / rowCount;
      }
    }

    const periodKeysFromFilter = getPeriodKeysFromDateRange(dateRange, viewMode);
    const orderedPeriodKeys =
      periodKeysFromFilter.length > 0 ? periodKeysFromFilter : Array.from(byBucket.keys()).sort((a, b) => a.localeCompare(b));

    return orderedPeriodKeys.map((periodKey, index) => {
      const values = byBucket.get(periodKey) || { periodKey };
        const cleanValues = { ...(values as Record<string, unknown>) };
        delete cleanValues.__row_count;
        const periodDate =
          viewMode === 'month'
            ? new Date(`${periodKey}-01T00:00:00`)
            : new Date(`${periodKey}T00:00:00`);
        const label =
          viewMode === 'day'
            ? format(periodDate, 'dd/MM')
            : viewMode === 'month'
              ? format(periodDate, 'MMM/yy', { locale: ptBR })
              : `Sem ${index + 1}`;
        return {
          week: label,
          periodKey,
          periodSort: periodDate.getTime(),
          ...cleanValues,
        };
      });
  }, [
    dateRange,
    filteredRows,
    project?.source_type,
    sheetCpaMetricKey,
    sheetCpaLastClickMetricKey,
    sheetCpcMetricKey,
    sheetClicksMetricKey,
    sheetCtrMetricKey,
    sheetDateColumnKey,
    sheetFrequencyMetricKey,
    sheetImpressionsMetricKey,
    sheetInvestmentMetricKey,
    sheetMetricOptions,
    sheetPurchasesMetricKey,
    sheetReachMetricKey,
    sheetRevenueMetricKey,
    sheetRoasMetricKey,
    viewMode,
  ]);

  const sheetCreativeData = useMemo(() => {
    if (project?.source_type === 'meta_ads') return [];
    if (!sheetAdNameColumnKey && !sheetPermalinkColumnKey && !sheetAdsetNameColumnKey) return [];
    const byCreative = new Map<string, Record<string, unknown>>();
    for (const row of filteredCreativeRows as Array<Record<string, unknown>>) {
      const creativeName = getSheetCreativeName(row);
      if (!creativeName) continue;
      const current = byCreative.get(creativeName) || {
        id: creativeName,
        name: creativeName,
        link: undefined,
        thumbnail: undefined,
      };
      current.__row_count = parseSheetNumber(current.__row_count) + 1;
      const creativeLink = sheetPermalinkColumnKey ? String(row?.[sheetPermalinkColumnKey] ?? '').trim() : '';
      const creativeThumb = sheetThumbnailColumnKey ? String(row?.[sheetThumbnailColumnKey] ?? '').trim() : '';
      if (creativeLink && !current.link) current.link = creativeLink;
      if (sheetPermalinkColumnKey && creativeLink) current[sheetPermalinkColumnKey] = creativeLink;
      if (creativeThumb && !current.thumbnail) current.thumbnail = creativeThumb;
      const canRecomputeRoas = Boolean(creativeRoasMetricKey && creativeInvestmentMetricKey && creativeRevenueMetricKey);
      for (const metric of sheetCreativeMetricOptions) {
        if (canRecomputeRoas && creativeRoasMetricKey && metric.key === creativeRoasMetricKey) continue;
        const currentValue = parseSheetNumber(current[metric.key]);
        const nextValue =
          metric.key === SHEET_DERIVED_REVENUE_KEY
            ? (() => {
                const spend = creativeInvestmentMetricKey ? parseSheetNumber(row?.[creativeInvestmentMetricKey]) : 0;
                const rowRoas = creativeRoasMetricKey ? parseSheetNumber(row?.[creativeRoasMetricKey]) : 0;
                return spend > 0 && rowRoas > 0 ? spend * rowRoas : 0;
              })()
            : metric.key === SHEET_DERIVED_PURCHASES_KEY
            ? (() => {
                if (creativePurchasesMetricKey && creativePurchasesMetricKey !== SHEET_DERIVED_PURCHASES_KEY) {
                  return parseSheetNumber(row?.[creativePurchasesMetricKey]);
                }
                return 0;
              })()
            : metric.key === SHEET_DERIVED_CPA_KEY
            ? 0
            : parseSheetNumber(row?.[metric.key]);
        current[metric.key] = currentValue + nextValue;
      }
      if (canRecomputeRoas && creativeRoasMetricKey && creativeInvestmentMetricKey && creativeRevenueMetricKey) {
        const invest = parseSheetNumber(current[creativeInvestmentMetricKey]);
        const revenue = parseSheetNumber(current[creativeRevenueMetricKey]);
        current[creativeRoasMetricKey] = invest > 0 ? revenue / invest : 0;
      }
      byCreative.set(creativeName, current);
    }

    const ctrMetricKeys = sheetCreativeMetricOptions
      .filter((metric) => isCtrLikeMetric(metric.key, metric.label))
      .map((metric) => metric.key);

    for (const values of byCreative.values()) {
      const rowCount = parseSheetNumber(values.__row_count);
      if (creativeFrequencyMetricKey) {
        if (creativeImpressionsMetricKey && creativeReachMetricKey) {
          const impressions = parseSheetNumber(values[creativeImpressionsMetricKey]);
          const reach = parseSheetNumber(values[creativeReachMetricKey]);
          values[creativeFrequencyMetricKey] = reach > 0 ? impressions / reach : 0;
        } else if (rowCount > 0) {
          values[creativeFrequencyMetricKey] = parseSheetNumber(values[creativeFrequencyMetricKey]) / rowCount;
        }
      }
      if (creativeCpcMetricKey) {
        if (creativeInvestmentMetricKey && creativeClicksMetricKey) {
          const spend = parseSheetNumber(values[creativeInvestmentMetricKey]);
          const clicks = parseSheetNumber(values[creativeClicksMetricKey]);
          values[creativeCpcMetricKey] = clicks > 0 ? spend / clicks : 0;
        } else if (rowCount > 0) {
          values[creativeCpcMetricKey] = parseSheetNumber(values[creativeCpcMetricKey]) / rowCount;
        }
      }
      if (creativeCpaMetricKey) {
        if (creativeInvestmentMetricKey && creativePurchasesMetricKey) {
          const spend = parseSheetNumber(values[creativeInvestmentMetricKey]);
          const purchases = parseSheetNumber(values[creativePurchasesMetricKey]);
          values[creativeCpaMetricKey] = purchases > 0 ? spend / purchases : 0;
        } else if (rowCount > 0) {
          values[creativeCpaMetricKey] = parseSheetNumber(values[creativeCpaMetricKey]) / rowCount;
        }
      }
      if (ctrMetricKeys.length > 0) {
        for (const ctrKey of ctrMetricKeys) {
          values[ctrKey] = rowCount > 0 ? parseSheetNumber(values[ctrKey]) / rowCount : 0;
        }
      } else if (creativeCtrMetricKey) {
        if (rowCount > 0) {
          values[creativeCtrMetricKey] = parseSheetNumber(values[creativeCtrMetricKey]) / rowCount;
        } else if (creativeClicksMetricKey && creativeImpressionsMetricKey) {
          const clicks = parseSheetNumber(values[creativeClicksMetricKey]);
          const impressions = parseSheetNumber(values[creativeImpressionsMetricKey]);
          values[creativeCtrMetricKey] = impressions > 0 ? (clicks / impressions) * 100 : 0;
        }
      }
      if (creativeRoasMetricKey && (!creativeInvestmentMetricKey || !creativeRevenueMetricKey) && rowCount > 0) {
        values[creativeRoasMetricKey] = parseSheetNumber(values[creativeRoasMetricKey]) / rowCount;
      }
    }

    return Array.from(byCreative.values())
      .map((item) => {
        const cleanItem = { ...item };
        delete cleanItem.__row_count;
        return cleanItem;
      })
      .slice(0, 200);
  }, [
    filteredCreativeRows,
    creativeCpaMetricKey,
    creativeCpcMetricKey,
    creativeClicksMetricKey,
    creativeCtrMetricKey,
    creativeFrequencyMetricKey,
    creativeImpressionsMetricKey,
    creativeInvestmentMetricKey,
    creativePurchasesMetricKey,
    creativeReachMetricKey,
    creativeRevenueMetricKey,
    creativeRoasMetricKey,
    project?.source_type,
    getSheetCreativeName,
    sheetAdNameColumnKey,
    sheetAdsetNameColumnKey,
    sheetPermalinkColumnKey,
    sheetCreativeMetricOptions,
    sheetThumbnailColumnKey,
  ]);

  const sheetBigNumbers = useMemo(() => {
    if (project?.source_type === 'meta_ads') return [];
    const metricMap = new Map(sheetMetricOptions.map((metric) => [metric.key, metric]));
    const rows = filteredRows as Array<Record<string, unknown>>;
    const getAverageMetricValue = (metricKey: string) => {
      const { sum, count } = rows.reduce<{ sum: number; count: number }>(
        (acc, row) => {
          const raw = row?.[metricKey];
          const hasValue = String(raw ?? '').trim().length > 0;
          if (!hasValue) return acc;
          return {
            sum: acc.sum + parseSheetNumber(raw),
            count: acc.count + 1,
          };
        },
        { sum: 0, count: 0 },
      );
      return count > 0 ? sum / count : 0;
    };

    return sheetBigNumberColumns.slice(0, 8).map((metricKey, index) => {
      const metricMeta = metricMap.get(metricKey);
      const normalizedMetricKey = normalizeMetricName(metricKey);
      const isCpaMetric =
        (sheetCpaMetricKey && metricKey === sheetCpaMetricKey) ||
        (/\b(cpa|cost per purchase|custo por compra|custo por venda)\b/.test(normalizedMetricKey) &&
          !/\blast click\b/.test(normalizedMetricKey));
      const isCpaLastClickMetric =
        (sheetCpaLastClickMetricKey && metricKey === sheetCpaLastClickMetricKey) ||
        /\b(cpa|custo por compra|custo por venda)\s+last\s+click\b|\bcpa_last_click\b|\blastclick\s+cpa\b/.test(normalizedMetricKey);
      const isPurchasesMetric =
        (sheetPurchasesMetricKey && metricKey === sheetPurchasesMetricKey) ||
        (((/\b(action omni purchase|omni purchase|website purchases?|purchase|purchases|vendas|compras)\b/.test(normalizedMetricKey) ||
          isCustomPurchaseActionMetric(metricKey)) &&
          !/\blast click\b/.test(normalizedMetricKey)));
      const isInvestmentMetric =
        (sheetInvestmentMetricKey && metricKey === sheetInvestmentMetricKey) ||
        /\b(amount spent|spend|investment|investimento|gasto)\b/.test(normalizedMetricKey);
      const isReachMetric =
        (sheetReachMetricKey && metricKey === sheetReachMetricKey) ||
        /\b(reach|alcance)\b/.test(normalizedMetricKey);
      const isImpressionsMetric =
        (sheetImpressionsMetricKey && metricKey === sheetImpressionsMetricKey) ||
        /\b(impressions|impressoes)\b/.test(normalizedMetricKey);
      const isClicksMetric =
        (sheetClicksMetricKey && metricKey === sheetClicksMetricKey) ||
        /\b(action link clicks|inline link clicks|link clicks|clicks|cliques)\b/.test(normalizedMetricKey);
      const isLandingViewsMetric =
        /\b(landing page views?|action landing page view|lp views?|visualizacoes da pagina)\b/.test(normalizedMetricKey);
      const isCheckoutMetric =
        (sheetCheckoutMetricKey && metricKey === sheetCheckoutMetricKey) ||
        /\b(action omni initiated checkout|initiate checkout|checkout|inicio de checkout)\b/.test(normalizedMetricKey);
      const isRevenueMetric =
        (sheetRevenueMetricKey && metricKey === sheetRevenueMetricKey) ||
        /\b(revenue|faturamento|purchase value|valor de compra|valor de compras|valor vendido)\b/.test(normalizedMetricKey);
      const isRevenueLastClickMetric =
        (sheetRevenueLastClickMetricKey && metricKey === sheetRevenueLastClickMetricKey) ||
        /\b(revenue|faturamento|purchase value|valor de compra|valor de compras|sales value|valor vendido)\s+last\s+click\b|\b(revenue|faturamento|purchase value|valor de compra|valor de compras|sales value|valor vendido)_last_click\b|\blast\s+click\s+(revenue|faturamento|purchase value|valor de compra|valor de compras|sales value|valor vendido)\b/.test(normalizedMetricKey);
      const isPurchasesLastClickMetric =
        (sheetPurchasesLastClickMetricKey && metricKey === sheetPurchasesLastClickMetricKey) ||
        /\b(compras?|vendas?|purchases?|sales)\s+last\s+click\b|\b(compras?|vendas?|purchases?|sales)_last_click\b|\blast\s+click\s+(purchases?|sales|vendas?|compras?)\b/.test(normalizedMetricKey);

      const shouldSumMetric =
        isInvestmentMetric ||
        isReachMetric ||
        isImpressionsMetric ||
        isClicksMetric ||
        isLandingViewsMetric ||
        isCheckoutMetric ||
        isPurchasesMetric ||
        isRevenueMetric ||
        isRevenueLastClickMetric ||
        isPurchasesLastClickMetric;
      const forceAverageMetric = isCtrLikeMetric(metricKey, metricMeta?.label);

      const total = forceAverageMetric
        ? getAverageMetricValue(metricKey)
        : isCpaMetric && sheetInvestmentMetricKey && sheetPurchasesMetricKey
        ? (() => {
            const spend = rows.reduce((sum, row) => sum + parseSheetNumber(row?.[sheetInvestmentMetricKey]), 0);
            const purchases = rows.reduce((sum, row) => sum + parseSheetNumber(row?.[sheetPurchasesMetricKey]), 0);
            return purchases > 0 ? spend / purchases : 0;
          })()
        : isCpaLastClickMetric && sheetInvestmentMetricKey && sheetPurchasesLastClickMetricKey
        ? (() => {
            const spend = rows.reduce((sum, row) => sum + parseSheetNumber(row?.[sheetInvestmentMetricKey]), 0);
            const purchasesLastClick = rows.reduce((sum, row) => sum + parseSheetNumber(row?.[sheetPurchasesLastClickMetricKey]), 0);
            return purchasesLastClick > 0 ? spend / purchasesLastClick : 0;
          })()
        : shouldSumMetric
        ? (() => {
            if (metricKey === SHEET_DERIVED_REVENUE_KEY && sheetInvestmentMetricKey && sheetRoasMetricKey) {
              return rows.reduce((sum, row) => {
                const spend = parseSheetNumber(row?.[sheetInvestmentMetricKey]);
                const rowRoas = parseSheetNumber(row?.[sheetRoasMetricKey]);
                return sum + (spend > 0 && rowRoas > 0 ? spend * rowRoas : 0);
              }, 0);
            }
            return rows.reduce((sum, row) => sum + parseSheetNumber(row?.[metricKey]), 0);
          })()
        : getAverageMetricValue(metricKey);
      return {
        key: metricKey || `metric_${index}`,
        label: metricMeta?.label || `Métrica ${index + 1}`,
        value: total,
        format: (metricMeta?.format || 'number') as 'number' | 'currency' | 'percentage' | 'decimal',
      };
    });
  }, [
    filteredRows,
    project?.source_type,
    sheetBigNumberColumns,
    sheetCpaMetricKey,
    sheetCpaLastClickMetricKey,
    sheetCpcMetricKey,
    sheetClicksMetricKey,
    sheetCtrMetricKey,
    sheetCpaLastClickMetricKey,
    sheetFrequencyMetricKey,
    sheetImpressionsMetricKey,
    sheetInvestmentMetricKey,
    sheetMetricOptions,
    sheetPurchasesLastClickMetricKey,
    sheetPurchasesMetricKey,
    sheetPurchasesLastClickMetricKey,
    sheetReachMetricKey,
    sheetRevenueLastClickMetricKey,
    sheetRevenueMetricKey,
    sheetRoasLastClickMetricKey,
    sheetRoasMetricKey,
  ]);

  const metaWeeklyData = useMemo(() => {
    if (project?.source_type !== 'meta_ads') return [];

    const byBucket = new Map<
      string,
      {
        bucket: string;
        spend: number;
        clicks: number;
        leads: number;
        purchases: number;
        purchase_value: number;
        impressions: number;
        reach: number;
        messages: number;
        profile_visits: number;
        instagram_follows: number;
        landing_views: number;
        checkout_views: number;
        video_views: number;
        actions_agg_map: Record<string, number>;
        action_values_agg_map: Record<string, number>;
      }
    >();

    for (const row of filteredRows as any[]) {
      const dateStr = String(row?.date || row?.date_start || '');
      const date = dateStr ? new Date(dateStr) : null;
      if (!date || isNaN(date.getTime())) continue;

      let key = '';
      if (viewMode === 'day') {
        const day = new Date(date);
        day.setHours(0, 0, 0, 0);
        key = format(day, 'yyyy-MM-dd');
      } else if (viewMode === 'month') {
        const month = startOfMonth(date);
        key = format(month, 'yyyy-MM');
      } else {
        const weekStart = startOfWeek(date, { weekStartsOn: 0 });
        key = format(weekStart, 'yyyy-MM-dd');
      }

      const current = byBucket.get(key) || {
        bucket: key,
        spend: 0,
        clicks: 0,
        leads: 0,
        purchases: 0,
        purchase_value: 0,
        impressions: 0,
        reach: 0,
        messages: 0,
        profile_visits: 0,
        instagram_follows: 0,
        landing_views: 0,
        checkout_views: 0,
        video_views: 0,
        actions_agg_map: {},
        action_values_agg_map: {},
      };
      current.spend += Number(row?.spend || 0);
      current.clicks += Number(row?.clicks || 0);
      current.leads += Number(row?.leads || 0);
      current.purchases += Number(row?.purchases || 0);
      current.purchase_value += Number(row?.purchase_value || 0);
      current.impressions += Number(row?.impressions || 0);
      current.reach += Number(row?.reach || 0);
      current.messages += Number(row?.messages || 0);
      current.profile_visits += Number(row?.profile_visits || 0);
      current.instagram_follows += Number(row?.instagram_follows || 0);
      current.landing_views += Number(row?.landing_views || 0);
      current.checkout_views += Number(row?.checkout_views || 0);
      current.video_views += Number(row?.thruplay || row?.video3s || 0);
      const actionsMap = (row?.actions_map || {}) as Record<string, number>;
      for (const [actionType, value] of Object.entries(actionsMap)) {
        current.actions_agg_map[actionType] = Number(current.actions_agg_map[actionType] || 0) + Number(value || 0);
      }
      const actionValuesMap = (row?.action_values_map || {}) as Record<string, number>;
      for (const [actionType, value] of Object.entries(actionValuesMap)) {
        current.action_values_agg_map[actionType] = Number(current.action_values_agg_map[actionType] || 0) + Number(value || 0);
      }
      byBucket.set(key, current);
    }

    const periodKeysFromFilter = getPeriodKeysFromDateRange(dateRange, viewMode);
    const orderedPeriodKeys =
      periodKeysFromFilter.length > 0 ? periodKeysFromFilter : Array.from(byBucket.keys()).sort((a, b) => a.localeCompare(b));

    const buckets = orderedPeriodKeys.map((bucketKey) => {
      const bucket = byBucket.get(bucketKey);
      if (bucket) return bucket;
      return {
        bucket: bucketKey,
        spend: 0,
        clicks: 0,
        leads: 0,
        purchases: 0,
        purchase_value: 0,
        impressions: 0,
        reach: 0,
        messages: 0,
        profile_visits: 0,
        instagram_follows: 0,
        landing_views: 0,
        checkout_views: 0,
        video_views: 0,
        actions_agg_map: {},
        action_values_agg_map: {},
      };
    });

    return buckets.map((b, i) => {
      const sales = b.purchases > 0 ? b.purchases : b.leads;
      const investment = b.spend;
      const revenue = b.purchase_value;
      const roas = investment > 0 ? revenue / investment : 0;
      const conversion = b.clicks > 0 ? (sales / b.clicks) * 100 : 0;
      const ctr = b.impressions > 0 ? (b.clicks / b.impressions) * 100 : 0;
      const cpc = b.clicks > 0 ? b.spend / b.clicks : 0;
      const cpm = b.impressions > 0 ? (b.spend / b.impressions) * 1000 : 0;
      const frequency = b.reach > 0 ? b.impressions / b.reach : 0;
      const periodDate =
        viewMode === 'month'
          ? new Date(`${b.bucket}-01T00:00:00`)
          : new Date(`${b.bucket}T00:00:00`);

      const label =
        viewMode === 'day'
          ? format(periodDate, "dd/MM")
          : viewMode === 'month'
            ? format(periodDate, "MMM/yy", { locale: ptBR })
            : `Sem ${i + 1}`;

      return {
        week: label,
        periodKey: b.bucket,
        periodSort: periodDate.getTime(),
        sales,
        investment,
        revenue,
        roas,
        conversion,
        impressions: b.impressions,
        reach: b.reach,
        clicks: b.clicks,
        leads: b.leads,
        messages: b.messages,
        profile_visits: b.profile_visits,
        instagram_follows: b.instagram_follows,
        purchases: b.purchases,
        ctr,
        cpc,
        cpm,
        frequency,
        landing_views: b.landing_views,
        checkout_views: b.checkout_views,
        video_views: b.video_views,
        actions_agg_map: b.actions_agg_map,
        action_values_agg_map: b.action_values_agg_map,
      };
    });
  }, [dateRange, filteredRows, project?.source_type, viewMode]);

  const paymentByAdId = useMemo(() => {
    const ads = (paymentAttributionSummaryQuery.data as any)?.ads || [];
    const map = new Map<string, { orders: number; netRevenue: number }>();
    for (const row of ads) {
      const id = String(row?.id || '').trim();
      if (!id) continue;
      map.set(id, {
        orders: Number(row?.orders || 0),
        netRevenue: Number(row?.netRevenue || 0),
      });
    }
    return map;
  }, [paymentAttributionSummaryQuery.data]);

  const metaCreativeData = useMemo(() => {
    if (project?.source_type !== 'meta_ads') return [];
    const rows = metaAdsQuery.data || [];
    if (!rows.length) return [];

    const byAd = new Map<string, any>();
    for (const row of rows as any[]) {
      if (selectedCampaignIds.length > 0 && !selectedCampaignIds.includes(String(row?.campaign_id || ''))) continue;
      const id = String(row?.ad_id || row?.ad_name || '');
      if (!id) continue;
      const current = byAd.get(id) || {
        id,
        name: String(row?.ad_name || 'Anuncio'),
        spend: 0,
        impressions: 0,
        reach: 0,
        clicks: 0,
        inline_link_clicks: 0,
        ctr: 0,
        landingViews: 0,
        checkoutViews: 0,
        landing_views: 0,
        checkout_views: 0,
        messages: 0,
        profile_visits: 0,
        instagram_follows: 0,
        purchases: 0,
        purchase_value: 0,
        video3s: 0,
        video15s: 0,
        thruplay: 0,
        roas: 0,
        cpc: 0,
        cpm: 0,
        frequency: 0,
        cpl: 0,
        cpa: 0,
        hook_rate: 0,
        hold_rate: 0,
        actions_map: {} as Record<string, number>,
        action_values_map: {} as Record<string, number>,
        sales: 0,
      };
      current.spend += Number(row?.spend || 0);
      current.impressions += Number(row?.impressions || 0);
      current.reach = Math.max(current.reach, Number(row?.reach || 0));
      current.clicks += Number(row?.clicks || 0);
      current.inline_link_clicks += Number(row?.inline_link_clicks || 0);
      current.landingViews += Number(row?.landing_views || 0);
      current.checkoutViews += Number(row?.checkout_views || 0);
      current.landing_views += Number(row?.landing_views || 0);
      current.checkout_views += Number(row?.checkout_views || 0);
      current.messages += Number(row?.messages || 0);
      current.profile_visits += Number(row?.profile_visits || 0);
      current.instagram_follows += Number(row?.instagram_follows || 0);
      current.purchases += Number(row?.purchases || 0);
      current.purchase_value += Number(row?.purchase_value || 0);
      current.video3s += Number(row?.video3s || 0);
      current.video15s += Number(row?.video15s || 0);
      current.thruplay += Number(row?.thruplay || 0);
      const actionsMap = (row?.actions_map || {}) as Record<string, number>;
      for (const [actionType, value] of Object.entries(actionsMap)) {
        current.actions_map[actionType] = Number(current.actions_map[actionType] || 0) + Number(value || 0);
      }
      const actionValuesMap = (row?.action_values_map || {}) as Record<string, number>;
      for (const [actionType, value] of Object.entries(actionValuesMap)) {
        current.action_values_map[actionType] = Number(current.action_values_map[actionType] || 0) + Number(value || 0);
      }
      current.sales += Number((row?.purchases && Number(row.purchases) > 0 ? row.purchases : row?.leads) || 0);
      byAd.set(id, current);
    }

    return Array.from(byAd.values())
      .map((a) => {
        const impressions = Number(a?.impressions || 0);
        const clicks = Number(a?.clicks || 0);
        const spend = Number(a?.spend || 0);
        const reach = Number(a?.reach || 0);
        const fallbackSales = Number(a?.sales || 0);
        const fallbackPurchases = Number(a?.purchases || 0);
        const fallbackPurchaseValue = Number(a?.purchase_value || 0);
        const paymentAgg = paymentByAdId.get(String(a?.id || ''));
        const purchases = paymentAgg && paymentAgg.orders > 0 ? paymentAgg.orders : fallbackPurchases;
        const purchaseValue = paymentAgg && paymentAgg.netRevenue > 0 ? paymentAgg.netRevenue : fallbackPurchaseValue;
        const sales = purchases > 0 ? purchases : fallbackSales;
        const video3s = Number(a?.video3s || 0);
        const video15s = Number(a?.video15s || 0);
        const thruplay = Number(a?.thruplay || 0);
        return {
          ...a,
          investment: spend,
          revenue: purchaseValue,
          ctr: impressions > 0 ? (clicks / impressions) * 100 : 0,
          cpc: clicks > 0 ? spend / clicks : 0,
          cpm: impressions > 0 ? (spend / impressions) * 1000 : 0,
          frequency: reach > 0 ? impressions / reach : 0,
          roas: spend > 0 ? purchaseValue / spend : 0,
          cpl: sales > 0 ? spend / sales : 0,
          cpa: purchases > 0 ? spend / purchases : 0,
          hook_rate: impressions > 0 ? video3s / impressions : 0,
          hold_rate: impressions > 0 ? (video15s || thruplay) / impressions : 0,
        };
      })
      .sort((a, b) => b.sales - a.sales)
      .slice(0, 50);
  }, [metaAdsQuery.data, paymentByAdId, project?.source_type, selectedCampaignIds]);

  const chartMetricOptions = useMemo(() => {
    if (project?.source_type === 'meta_ads') {
      return metaWeeklyMetricOptions.filter((option) => option.format !== 'link');
    }
    return sheetMetricOptions.filter((option) => option.format !== 'link');
  }, [metaWeeklyMetricOptions, project?.source_type, sheetMetricOptions]);

  const chartMetricColumns = applyLocked(
    lockedSelection?.chart,
    chartMetricOptions,
    project?.source_type === 'meta_ads' ? metaChartColumnsState : sheetChartColumnsState,
  );
  const setChartMetricColumns =
    project?.source_type === 'meta_ads' ? setMetaChartMetricColumns : setSheetChartMetricColumns;

  const chartSeriesColumns = useMemo(() => {
    const available = chartMetricOptions.map((option) => option.key);
    if (available.length === 0) return [];
    const preferredDefaults =
      project?.source_type === 'meta_ads'
        ? ['investment', 'impressions', 'clicks', 'result']
        : available.slice(0, 4);
    const source = chartMetricColumns.length > 0 ? chartMetricColumns : preferredDefaults;
    const normalized = source
      .map((key, index) => (available.includes(key) ? key : preferredDefaults[index] || available[index] || available[0]))
      .filter(Boolean)
      .slice(0, 4);
    while (normalized.length < Math.min(4, available.length)) {
      normalized.push(available[normalized.length]);
    }
    return normalized;
  }, [chartMetricColumns.join('|'), chartMetricOptions, project?.source_type]);

  React.useEffect(() => {
    if (chartSeriesColumns.length === 0) return;
    setChartMetricColumns((prev) => {
      if (prev.join('|') === chartSeriesColumns.join('|')) return prev;
      return chartSeriesColumns;
    });
  }, [chartSeriesColumns, setChartMetricColumns]);

  const trendRows = useMemo(() => {
    const baseRows = (project?.source_type === 'meta_ads' ? metaWeeklyData : sheetWeeklyData) as Array<Record<string, unknown>>;
    if (!baseRows.length || chartSeriesColumns.length === 0) return [];
    return baseRows.map((row) => {
      const seriesValues = chartSeriesColumns.reduce<Record<string, number>>((acc, metricKey) => {
        acc[metricKey] = getMetaMetricValue(row, metricKey);
        return acc;
      }, {});
      return {
        period: String(row.week ?? row.periodKey ?? ''),
        ...seriesValues,
      };
    });
  }, [chartSeriesColumns, metaWeeklyData, project?.source_type, sheetWeeklyData]);

  const trendChartConfig = useMemo(() => {
    return chartSeriesColumns.reduce<Record<string, { label: string; color: string }>>((acc, metricKey, index) => {
      const option = chartMetricOptions.find((metric) => metric.key === metricKey);
      acc[metricKey] = {
        label: option?.label || metricKey,
        color: `hsl(var(--chart-${(index % 5) + 1}))`,
      };
      return acc;
    }, {});
  }, [chartMetricOptions, chartSeriesColumns]);

  const creativeAdIds = useMemo(() => {
    if (project?.source_type !== 'meta_ads') return [];
    return (metaCreativeData || []).map((c: any) => String(c?.id || '')).filter(Boolean);
  }, [metaCreativeData, project?.source_type]);

  const metaAdThumbnailsQuery = useQuery({
    queryKey: ['meta-ad-thumbnails', adAccountId, creativeAdIds],
    queryFn: async () => {
      if (!creativeAdIds.length) return {};
      const data = await invokeMeta('meta-api?action=ad-thumbnails', { adIds: creativeAdIds });
      return (data?.thumbnails || {}) as Record<string, { thumbnail: string | null; image: string | null }>;
    },
    enabled: project?.source_type === 'meta_ads' && !!adAccountId && creativeAdIds.length > 0,
  });

  const metaCreativeDataWithThumbs = useMemo(() => {
    if (project?.source_type !== 'meta_ads') return [];
    const thumbs = metaAdThumbnailsQuery.data || {};
    return (metaCreativeData || []).map((row: any) => {
      const id = String(row?.id || '');
      const t = thumbs[id];
      const thumbUrl = t?.thumbnail || t?.image || undefined;
      return {
        ...row,
        thumbnail: thumbUrl,
        link: thumbUrl,
      };
    });
  }, [metaAdThumbnailsQuery.data, metaCreativeData, project?.source_type]);

  const distributionTopCreatives = useMemo(() => {
    if (project?.source_type === 'meta_ads') {
      return (metaCreativeDataWithThumbs || [])
        .slice(0, 8)
        .map((row: any) => ({
          ...row,
          name: String(row?.name || 'Criativo'),
          spend: getMetaMetricValue(row, 'investment'),
          impressions: getMetaMetricValue(row, 'impressions'),
          clicks: getMetaMetricValue(row, 'clicks'),
          profileVisits: getMetaMetricValue(row, 'profile_visits'),
          purchases: getMetaMetricValue(row, 'purchases'),
          checkouts: getMetaMetricValue(row, 'checkout_views'),
          ctr: getMetaMetricValue(row, 'ctr'),
          cpc: getMetaMetricValue(row, 'cpc'),
          cpm: getMetaMetricValue(row, 'cpm'),
          roas: getMetaMetricValue(row, 'roas'),
          link: String(row?.link || ''),
          thumbnail: String(row?.thumbnail || ''),
        }));
    }
    return (sheetDistributionData?.topCreatives || []) as Array<{
      name: string;
      spend: number;
      revenue?: number;
      reach?: number;
      impressions: number;
      clicks: number;
      video3s?: number;
      thruplay?: number;
      profileVisits: number;
      purchases: number;
      checkouts: number;
      frequency?: number;
      ctr: number;
      cpc?: number;
      cpm?: number;
      roas?: number;
      cpa?: number;
      metrics?: Record<string, number>;
      link?: string;
      thumbnail?: string;
    }>;
  }, [metaCreativeDataWithThumbs, project?.source_type, sheetDistributionData?.topCreatives]);

  const distributionCreativeMetricOptions = useMemo(() => {
    if (project?.source_type === 'meta_ads') {
      return metaWeeklyMetricOptions.filter((option) => option.format !== 'link');
    }
    if (isGoogleSheetView) {
      const computed = [
        { key: 'investment', label: 'Custo', format: 'currency' as const },
        { key: 'reach', label: 'Usuarios exclusivos', format: 'number' as const },
        { key: 'impressions', label: 'Impressoes', format: 'number' as const },
        { key: 'frequency', label: 'Freq. media impr. / usuario', format: 'decimal' as const },
        { key: 'clicks', label: 'Cliques', format: 'number' as const },
        { key: 'cpc', label: 'CPC medio', format: 'currency' as const },
        { key: 'google_cpv', label: 'CPV medio do TrueView', format: 'currency' as const },
        { key: 'google_trueview_views', label: 'Visualizacao do TrueView', format: 'number' as const },
      ];
      const optionalGoogleMetrics = [
        distributionGoogleVideo25ColumnKey
          ? { key: distributionGoogleVideo25ColumnKey, label: 'Video assistido ate 25%', format: 'number' as const }
          : null,
        distributionGoogleVideo50ColumnKey
          ? { key: distributionGoogleVideo50ColumnKey, label: 'Video assistido ate 50%', format: 'number' as const }
          : null,
        distributionGoogleVideo75ColumnKey
          ? { key: distributionGoogleVideo75ColumnKey, label: 'Video assistido ate 75%', format: 'number' as const }
          : null,
        distributionGoogleVideo100ColumnKey
          ? { key: distributionGoogleVideo100ColumnKey, label: 'Video assistido ate 100%', format: 'number' as const }
          : null,
        distributionGoogleConversionsColumnKey
          ? { key: distributionGoogleConversionsColumnKey, label: 'Conversoes', format: 'number' as const }
          : null,
        distributionCpaColumnKey
          ? { key: distributionCpaColumnKey, label: 'Custo / Conv.', format: 'currency' as const }
          : null,
      ].filter(Boolean);
      const excluded = new Set(
        [
          distributionReachColumnKey,
          distributionImpressionsColumnKey,
          distributionFrequencyColumnKey,
          distributionLinkClicksColumnKey,
          distributionCpcColumnKey,
          distributionGoogleCpvColumnKey,
          distributionGoogleTrueviewColumnKey,
          distributionGoogleVideo25ColumnKey,
          distributionGoogleVideo50ColumnKey,
          distributionGoogleVideo75ColumnKey,
          distributionGoogleVideo100ColumnKey,
          distributionGoogleConversionsColumnKey,
          distributionCpaColumnKey,
          distributionSpendColumnKey,
        ]
          .filter(Boolean)
          .map(String),
      );
      const dynamic = distributionSheetMetricOptions.filter((metric) => !excluded.has(metric.key));
      return [...computed, ...(optionalGoogleMetrics as Array<{ key: string; label: string; format: SheetMetricFormat }>), ...dynamic];
    }
    const computed = [
      { key: 'investment', label: 'Investimento', format: 'currency' as const },
      { key: 'reach', label: 'Alcance', format: 'number' as const },
      { key: 'impressions', label: 'Impressoes', format: 'number' as const },
      { key: 'frequency', label: 'Frequencia', format: 'percentage' as const },
      { key: 'clicks', label: 'Cliques', format: 'number' as const },
      { key: 'video3s', label: 'Visualizacoes 3s', format: 'number' as const },
      { key: 'thruplay', label: 'Thruplay', format: 'number' as const },
      { key: 'profile_visits', label: 'Visitas Perfil', format: 'number' as const },
      { key: 'ctr', label: 'CTR', format: 'percentage' as const },
      { key: 'cpc', label: 'CPC', format: 'currency' as const },
      { key: 'revenue', label: 'Faturamento', format: 'currency' as const },
      { key: 'cpa', label: 'Custo por Venda', format: 'currency' as const },
      { key: 'roas', label: 'ROAS', format: 'decimal' as const },
    ];
    const dynamic = distributionSheetMetricOptions.filter((metric) => {
      const normalized = normalizeMetricName(metric.key);
      if (!normalized) return false;
      if (/\b(roas real|website purchase roas|purchase roas|roas)\b/.test(normalized)) return false;
      if (/\b(cpa|cost per purchase|custo por compra|custo por venda)\b/.test(normalized)) return false;
      if (/\b(revenue|faturamento|purchase value|valor de compra|valor de compras)\b/.test(normalized)) return false;
      if (/\b(cpc|cost per click|custo por clique)\b/.test(normalized)) return false;
      if (/\b(ctr|click through rate|clickthrough rate|taxa de clique)\b/.test(normalized)) return false;
      if (/\b(frequency|frequencia)\b/.test(normalized)) return false;
      if (/\b(spend|amount spent|investimento|investment|cost)\b/.test(normalized)) return false;
      if (/\b(reach|alcance)\b/.test(normalized)) return false;
      if (/\b(impressions|impressoes)\b/.test(normalized)) return false;
      if (/\b(action link clicks|inline link clicks|link clicks|clicks|cliques)\b/.test(normalized)) return false;
      return true;
    });
    return [...computed, ...dynamic];
  }, [
    distributionCpaColumnKey,
    distributionCpcColumnKey,
    distributionFrequencyColumnKey,
    distributionGoogleConversionsColumnKey,
    distributionGoogleCpvColumnKey,
    distributionGoogleTrueviewColumnKey,
    distributionGoogleVideo100ColumnKey,
    distributionGoogleVideo25ColumnKey,
    distributionGoogleVideo50ColumnKey,
    distributionGoogleVideo75ColumnKey,
    distributionImpressionsColumnKey,
    distributionLinkClicksColumnKey,
    distributionReachColumnKey,
    distributionSheetMetricOptions,
    distributionSpendColumnKey,
    isGoogleSheetView,
    metaWeeklyMetricOptions,
    project?.source_type,
  ]);

  const distributionCreativeColumns = useMemo(() => {
    const available = new Set(distributionCreativeMetricOptions.map((option) => option.key));
    const normalized = (lockedSelection?.distributionCreative.length ? lockedSelection.distributionCreative : distributionColumnsState)
      .map((key) => String(key))
      .filter((key) => available.has(key))
      .slice(0, 5);
    const defaults = (
      isGoogleSheetView
        ? ['investment', 'impressions', 'clicks', 'google_trueview_views', 'google_cpv']
        : ['investment', 'impressions', 'clicks', 'ctr', 'cpc']
    ).filter((key) => available.has(key));
    const merged = [...normalized];
    for (const fallbackKey of defaults) {
      if (merged.length >= 5) break;
      merged.push(fallbackKey);
    }
    return merged.slice(0, 5);
  }, [distributionColumnsState, distributionCreativeMetricOptions, isGoogleSheetView, lockedSelection]);

  const setDistributionCreativeColumnAtIndex = (index: number, value: string) => {
    setDistributionCreativeMetricColumns((prev) => {
      const defaults = isGoogleSheetView
        ? ['investment', 'impressions', 'clicks', 'google_trueview_views', 'google_cpv']
        : ['investment', 'impressions', 'clicks', 'ctr', 'cpc'];
      const next = [...prev];
      while (next.length < 5) {
        next.push(defaults[next.length] || defaults[0]);
      }
      next[index] = value;
      return next.slice(0, 5);
    });
  };

  const formatDistributionMetricValue = (value: number, formatType: 'number' | 'currency' | 'percentage' | 'decimal') => {
    switch (formatType) {
      case 'currency':
        return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
      case 'percentage':
        return `${value.toFixed(1)}%`;
      case 'decimal':
        return value.toFixed(2);
      default:
        return Math.round(value).toLocaleString('pt-BR');
    }
  };

  const metaFunnelData = useMemo(() => {
    if (project?.source_type !== 'meta_ads') return [];
    const totals = (filteredRows as any[]).reduce(
      (acc, r) => {
        acc.impressions += Number(r?.impressions || 0);
        acc.clicks += Number(r?.clicks || 0);
        acc.leads += Number(r?.leads || 0);
        acc.purchases += Number(r?.purchases || 0);
        acc.landingViews += Number(r?.landing_views || 0);
        acc.checkoutViews += Number(r?.checkout_views || 0);
        return acc;
      },
      { impressions: 0, clicks: 0, leads: 0, purchases: 0, landingViews: 0, checkoutViews: 0 }
    );

    const steps: { label: string; value: number }[] = [
      { label: 'Impressões', value: totals.impressions },
      { label: 'Cliques', value: totals.clicks },
    ];
    if (totals.landingViews > 0) steps.push({ label: 'LP Views', value: totals.landingViews });
    if (totals.checkoutViews > 0) steps.push({ label: 'Checkout', value: totals.checkoutViews });
    if (totals.leads > 0) steps.push({ label: 'Leads', value: totals.leads });
    if (totals.purchases > 0) steps.push({ label: 'Vendas', value: totals.purchases });
    return steps;
  }, [filteredRows, project?.source_type]);

  const metaTotalsRow = useMemo(() => {
    if (project?.source_type !== 'meta_ads') return null;

    const aggregateMetaTotals = (
      rows: any[],
      extra: Record<string, unknown> = {},
      paymentSummary?: { orders?: number; netRevenue?: number },
    ) => {
      const totals = rows.reduce(
        (acc, r) => {
          acc.spend += Number(r?.spend || 0);
          acc.impressions += Number(r?.impressions || 0);
          acc.clicks += Number(r?.clicks || 0);
          acc.inline_link_clicks += Number(r?.inline_link_clicks || 0);
          acc.leads += Number(r?.leads || 0);
          acc.messages += Number(r?.messages || 0);
          acc.purchases += Number(r?.purchases || 0);
          acc.purchase_value += Number(r?.purchase_value || 0);
          acc.landing_views += Number(r?.landing_views || 0);
          acc.checkout_views += Number(r?.checkout_views || 0);
          acc.video3s += Number(r?.video3s || 0);
          acc.video15s += Number(r?.video15s || 0);
          acc.thruplay += Number(r?.thruplay || 0);
          acc.reach = Math.max(acc.reach, Number(r?.reach || 0));
          return acc;
        },
        {
          spend: 0,
          impressions: 0,
          reach: 0,
          clicks: 0,
          inline_link_clicks: 0,
          leads: 0,
          messages: 0,
          profile_visits: 0,
          instagram_follows: 0,
          purchases: 0,
          purchase_value: 0,
          landing_views: 0,
          checkout_views: 0,
          video3s: 0,
          video15s: 0,
          thruplay: 0,
        }
      );

      const spend = totals.spend;
      const impressions = totals.impressions;
      const reach = totals.reach;
      const clicks = totals.clicks;
      const leads = totals.leads;
      const purchases = totals.purchases;
      const purchaseValue = totals.purchase_value;
      const video3s = totals.video3s;
      const video15s = totals.video15s;
      const thruplay = totals.thruplay;
      const paymentOrders = Number(paymentSummary?.orders || 0);
      const paymentRevenue = Number(paymentSummary?.netRevenue || 0);
      const effectivePurchases = paymentOrders > 0 ? paymentOrders : purchases;
      const effectivePurchaseValue = paymentRevenue > 0 ? paymentRevenue : purchaseValue;

      return {
        ...totals,
        purchases: effectivePurchases,
        purchase_value: effectivePurchaseValue,
        frequency: reach > 0 ? impressions / reach : 0,
        ctr: impressions > 0 ? (clicks / impressions) * 100 : 0,
        cpc: clicks > 0 ? spend / clicks : 0,
        cpm: impressions > 0 ? (spend / impressions) * 1000 : 0,
        cpl: leads > 0 ? spend / leads : 0,
        cpa: effectivePurchases > 0 ? spend / effectivePurchases : 0,
        roas: spend > 0 ? effectivePurchaseValue / spend : 0,
        hook_rate: impressions > 0 ? video3s / impressions : 0,
        hold_rate: impressions > 0 ? (video15s || thruplay) / impressions : 0,
        ...extra,
      };
    };

    const paymentSummary = (paymentAttributionSummaryQuery.data as any)?.summary || undefined;

    if (selectedCampaignIds.length > 0) {
      const campaignTotals = (metaCampaignTotalsQuery.data || []) as any[];
      const selectedSet = new Set(selectedCampaignIds.map((id) => String(id)));
      const filtered = campaignTotals.filter((r) => selectedSet.has(String(r?.campaign_id || '')));
      const selectedNames = (metaCampaignsQuery.data || [])
        .filter((c: any) => selectedSet.has(String(c?.id || '')))
        .map((c: any) => String(c?.name || ''))
        .filter(Boolean);
      const campaignName = selectedNames.length === 1
        ? selectedNames[0]
        : `${selectedNames.length} campanhas`;
      if (!filtered.length) return null;
      return aggregateMetaTotals(
        filtered,
        { campaign_id: selectedCampaignIds.join(','), campaign_name: campaignName },
        paymentSummary,
      );
    }

    const accountTotals = (metaAccountTotalsQuery.data || []) as any[];
    if (!accountTotals.length) return null;
    return aggregateMetaTotals(accountTotals, {}, paymentSummary);
  }, [
    metaAccountTotalsQuery.data,
    metaCampaignTotalsQuery.data,
    metaCampaignsQuery.data,
    paymentAttributionSummaryQuery.data,
    project?.source_type,
    selectedCampaignIds,
  ]);

  const metaFunnelSteps = useMemo(() => {
    if (project?.source_type !== 'meta_ads') return [];
    const r: any = metaTotalsRow;
    if (!r) return [];

    const impressions = Number(r?.impressions || 0);
    const reach = Number(r?.reach || 0) || (Number(r?.frequency || 0) > 0 ? Math.round(impressions / Number(r.frequency)) : 0);
    const clicks = Number(r?.clicks || 0);
    const lp = Number(r?.landing_views || 0);
    const leads = Number(r?.leads || 0);
    const rawMessages = Number(r?.messages || 0);
    // Backwards-compatible fallback: older deployments might count messaging inside "leads".
    const messages = rawMessages > 0 ? rawMessages : (leads > 0 ? leads : 0);
    const checkout = Number(r?.checkout_views || 0);
    const purchases = Number(r?.purchases || 0);
    const revenue = Number(r?.purchase_value || 0);
    const spend = Number(r?.spend || 0);

    const rate = (num: number, den: number) => (den > 0 ? num / den : 0);

    if (funnelType === 'mensagem') {
      return [
        { label: 'Impressões', value: impressions },
        { label: 'Alcance', value: reach, badges: [{ label: 'Reach rate', kind: 'percentage', value: rate(reach, impressions) }] },
        { label: 'Cliques', value: clicks, badges: [{ label: 'CTR', kind: 'percentage', value: rate(clicks, impressions) }] },
        { label: 'Mensagens', value: messages, badges: [{ label: 'Taxa de mensagem', kind: 'percentage', value: rate(messages, clicks) }] },
      ];
    }

    if (funnelType === 'conversao') {
      return [
        { label: 'Impressões', value: impressions },
        { label: 'Alcance', value: reach, badges: [{ label: 'Reach rate', kind: 'percentage', value: rate(reach, impressions) }] },
        { label: 'Cliques', value: clicks, badges: [{ label: 'CTR', kind: 'percentage', value: rate(clicks, impressions) }] },
        { label: 'Visualizações da página', value: lp, badges: [{ label: 'Connect rate', kind: 'percentage', value: rate(lp, clicks) }] },
        { label: 'Início de checkout', value: checkout, badges: [{ label: 'Checkout rate', kind: 'percentage', value: rate(checkout, lp) }] },
        { label: 'Vendas', value: purchases, badges: [{ label: 'Taxa de compra', kind: 'percentage', value: rate(purchases, checkout) }] },
        {
          label: 'Total vendido',
          value: revenue,
          format: 'currency',
          barValue: purchases > 0 ? purchases : 1,
          badges: [
            { label: 'ROAS', kind: 'decimal', value: spend > 0 ? revenue / spend : 0 },
            { label: 'ROI', kind: 'percentage', value: spend > 0 ? (revenue - spend) / spend : 0 },
          ],
        },
      ];
    }

    // captação (default)
    const leadsWithFallback = leads > 0 ? leads : rawMessages;
    return [
      { label: 'Impressões', value: impressions },
      { label: 'Alcance', value: reach, badges: [{ label: 'Reach rate', kind: 'percentage', value: rate(reach, impressions) }] },
      { label: 'Cliques', value: clicks, badges: [{ label: 'CTR', kind: 'percentage', value: rate(clicks, impressions) }] },
      { label: 'Visualizações da página', value: lp, badges: [{ label: 'Connect rate', kind: 'percentage', value: rate(lp, clicks) }] },
      { label: 'Leads', value: leadsWithFallback, badges: [{ label: 'Taxa de conversão', kind: 'percentage', value: rate(leadsWithFallback, lp) }] },
    ];
  }, [funnelType, metaTotalsRow, project?.source_type]);

  const metaDistributionData = useMemo(() => {
    if (project?.source_type !== 'meta_ads') return null;
    const r: any = metaTotalsRow;

    const reachFromField = Number(r?.reach || 0);
    const freq = Number(r?.frequency || 0);
    const imps = Number(r?.impressions || 0);
    const totalReach =
      reachFromField > 0
        ? reachFromField
        : (freq > 0 && imps > 0 ? Math.round(imps / freq) : 0);
    const totalImpressions = Number(r?.impressions || 0);
    const avgEngagement = Number(r?.ctr || 0); // using CTR as engagement proxy for ads
    const clicks = Number(r?.clicks || 0);
    const ctr = totalImpressions > 0 ? (clicks / totalImpressions) * 100 : Number(r?.ctr || 0);

    const videoViewsRaw = Number(r?.thruplay || 0) || Number(r?.video3s || 0);
    const videoViews = Number.isFinite(videoViewsRaw) ? videoViewsRaw : 0;
    const video3s = Number(r?.video3s || 0);
    const thruplay = Number(r?.thruplay || 0);

    const followersGained = Number(r?.instagram_follows || 0);
    const spend = Number(r?.spend || 0);
    const purchases = Number(r?.purchases || 0);
    const checkouts = Number(r?.checkout_views || 0);
    const purchaseValue = Number(r?.purchase_value || 0);
    const roas = spend > 0 ? purchaseValue / spend : Number(r?.roas || 0);
    const roi = spend > 0 ? (purchaseValue - spend) / spend : 0;
    const frequency = totalReach > 0 ? totalImpressions / totalReach : Number(r?.frequency || 0);
    const cpc = clicks > 0 ? spend / clicks : Number(r?.cpc || 0);
    const profileVisits = Number(r?.profile_visits || 0);

    const platformRows = (metaPlatformBreakdownQuery.data || []) as any[];
    const byPlatform = new Map<string, { reach: number; impressions: number; clicks: number }>();
    for (const row of platformRows) {
      const platform = String(row?.publisher_platform || 'Outros');
      const current = byPlatform.get(platform) || { reach: 0, impressions: 0, clicks: 0 };
      const rowImps = Number(row?.impressions || 0);
      const rowFreq = Number(row?.frequency || 0);
      const rowReachField = Number(row?.reach || 0);
      const rowReach = rowReachField > 0 ? rowReachField : (rowFreq > 0 && rowImps > 0 ? Math.round(rowImps / rowFreq) : 0);
      current.reach += rowReach;
      current.impressions += rowImps;
      current.clicks += Number(row?.clicks || 0);
      byPlatform.set(platform, current);
    }

    const platformBreakdown = Array.from(byPlatform.entries())
      .map(([platform, v]) => ({
        platform,
        reach: v.reach,
        engagement: v.impressions > 0 ? v.clicks / v.impressions : 0,
      }))
      .sort((a, b) => b.reach - a.reach);

    return {
      totalReach,
      totalImpressions,
      avgEngagement,
      clicks,
      ctr,
      cpc,
      frequency,
      videoViews,
      video3s,
      thruplay,
      followersGained,
      spend,
      revenue: purchaseValue,
      roas,
      cpa: purchases > 0 ? spend / purchases : 0,
      checkouts,
      purchases,
      profileVisits,
      costPerProfileVisit: profileVisits > 0 ? spend / profileVisits : 0,
      followers: followersGained,
      costPerFollower: followersGained > 0 ? spend / followersGained : 0,
      platformBreakdown,
    };
  }, [metaPlatformBreakdownQuery.data, metaTotalsRow, project?.source_type]);

  const metaBigNumbers = useMemo(() => {
    if (project?.source_type !== 'meta_ads') return [];
    const r: any = metaTotalsRow;
    if (!r) return [];

    const metaSpend = Number(r?.spend || 0);
    const metaImpressions = Number(r?.impressions || 0);
    const metaClicks = Number(r?.clicks || 0);
    const metaLeads = Number(r?.leads || 0);
    const metaPurchases = Number(r?.purchases || 0);
    const metaPurchaseValue = Number(r?.purchase_value || 0);
    const metaResults = metaPurchases > 0 ? metaPurchases : metaLeads;

    const gTotals = googleAdsInsightsQuery.data;
    const hasGoogle = gTotals != null;

    // Fallback: Meta-only (sem Google Ads conectado)
    if (!hasGoogle) {
      const resultsLabel = metaPurchases > 0 ? 'Vendas' : 'Leads';
      const costPerResult = metaResults > 0 ? metaSpend / metaResults : 0;
      const roas = metaSpend > 0 ? metaPurchaseValue / metaSpend : Number(r?.roas || 0);
      const roi = metaSpend > 0 ? (metaPurchaseValue - metaSpend) / metaSpend : 0;
      return [
        { label: 'Investimento', value: metaSpend, format: 'currency' as const },
        { label: 'Impressões', value: metaImpressions, format: 'number' as const },
        { label: 'Cliques', value: metaClicks, format: 'number' as const },
        { label: resultsLabel, value: metaResults, format: 'number' as const },
        { label: metaPurchases > 0 ? 'CPA' : 'CPL', value: costPerResult, format: 'currency' as const },
        { label: 'ROAS', value: roas, format: 'decimal' as const },
        { label: 'ROI', value: roi, format: 'percentage' as const },
      ];
    }

    // Painel consolidado Meta + Google
    const googleSpend = Number(gTotals.spend || 0);
    const googleImpressions = Number(gTotals.impressions || 0);
    const googleClicks = Number(gTotals.clicks || 0);
    const googleConversions = Number(gTotals.conversions || 0);

    const totalSpend = metaSpend + googleSpend;
    const totalImpressions = metaImpressions + googleImpressions;
    const totalClicks = metaClicks + googleClicks;
    const totalResults = metaResults + googleConversions;
    const totalCPR = totalResults > 0 ? totalSpend / totalResults : 0;

    const fmt = (n: number) => Math.round(n).toLocaleString('pt-BR');
    const resultsSubtitle = `Meta ${fmt(metaResults)} + Google ${fmt(googleConversions)}`;

    const monthlyBudget = Number(sourceConfig?.monthly_budget || 0);
    const dateRangeDays = dateRange?.from && dateRange?.to
      ? Math.max(1, Math.round((new Date(dateRange.to).getTime() - new Date(dateRange.from).getTime()) / (1000 * 60 * 60 * 24)) + 1)
      : 30;
    const proratedBudget = monthlyBudget > 0 ? monthlyBudget * (dateRangeDays / 30) : 0;

    const cards: any[] = [
      { label: 'Investimento Total', value: totalSpend, format: 'currency' as const, subtitle: 'Meta + Google' },
      { label: 'Impressões Totais', value: totalImpressions, format: 'number' as const, subtitle: 'Meta + Google' },
      { label: 'Cliques Totais', value: totalClicks, format: 'number' as const, subtitle: 'Meta + Google' },
      { label: 'Resultados Totais', value: totalResults, format: 'number' as const, subtitle: resultsSubtitle },
      { label: 'Custo por Resultado', value: totalCPR, format: 'currency' as const, subtitle: 'Meta + Google' },
    ];

    if (monthlyBudget > 0 && proratedBudget > 0) {
      const fmt2 = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
      cards.push({
        label: 'Meta de Investimento',
        value: proratedBudget,
        format: 'currency' as const,
        subtitle: `Base mensal ${fmt2.format(monthlyBudget)} · ${dateRangeDays} dias proporcionais`,
        budgetProgress: totalSpend / proratedBudget,
        budgetSpend: totalSpend,
        budgetTarget: proratedBudget,
      });
    }

    return cards;
  }, [metaTotalsRow, project?.source_type, googleAdsInsightsQuery.data, sourceConfig, dateRange]);

  const googleAdsBigNumbers = useMemo(() => {
    if (project?.source_type !== 'meta_ads') return [];
    const totals = googleAdsInsightsQuery.data;
    if (!totals) return [];

    const spend = Number(totals.spend || 0);
    const impressions = Number(totals.impressions || 0);
    const clicks = Number(totals.clicks || 0);
    const conversions = Number(totals.conversions || 0);

    return [
      { label: 'Google Investimento', value: spend, format: 'currency' as const },
      { label: 'Google Impressoes', value: impressions, format: 'number' as const },
      { label: 'Google Cliques', value: clicks, format: 'number' as const },
      { label: 'Google Conversoes', value: conversions, format: 'number' as const },
      { label: 'Google CPC', value: clicks > 0 ? spend / clicks : 0, format: 'currency' as const },
      { label: 'Google CPA', value: conversions > 0 ? spend / conversions : 0, format: 'currency' as const },
    ];
  }, [googleAdsInsightsQuery.data, project?.source_type]);

  const bigNumbersToRender =
    project?.source_type === 'meta_ads'
      ? metaBigNumbers
      : (sheetBigNumbers.length > 0 ? sheetBigNumbers : processedData.bigNumbers);

  const googleAdsConnectedCampaigns = useMemo(
    () =>
      (googleAdsCampaignOverviewQuery.data?.campaigns || [])
        .filter((campaign) => Number(campaign.spend || 0) > 0)
        .filter((campaign) => selectedCampaignIds.length === 0 || selectedCampaignIds.includes(String(campaign.id)))
        .filter((campaign) => (activeTab === 'consideracao' ? String(campaign.campaignType || '').toUpperCase() !== 'SEARCH' : true)),
    [activeTab, googleAdsCampaignOverviewQuery.data, selectedCampaignIds],
  );

  const googleAdsConnectedMetricColumns = useMemo(() => {
    const baseColumns: Array<{ key: keyof GoogleAdsCampaignMetricRow; label: string; format: 'number' | 'currency' | 'decimal' | 'percentage' }> = [
      { key: 'spend', label: 'Custo', format: 'currency' },
      { key: 'uniqueUsers', label: 'Usuarios exclusivos', format: 'number' },
      { key: 'impressions', label: 'Impressoes', format: 'number' },
      { key: 'averageFrequency', label: 'Freq. media impr. / usuario', format: 'decimal' },
      { key: 'averageCpv', label: 'CPV TrueView', format: 'currency' },
      { key: 'videoViews', label: 'Views TrueView', format: 'number' },
    ];

    if (activeTab === 'descoberta') {
      return [
        ...baseColumns,
        { key: 'clicks' as const, label: 'Cliques', format: 'number' as const },
        { key: 'averageCpc' as const, label: 'CPC medio', format: 'currency' as const },
        { key: 'conversions' as const, label: 'Conversoes', format: 'number' as const },
        { key: 'costPerConversion' as const, label: 'Custo / Conv.', format: 'currency' as const },
      ];
    }

    return [
      ...baseColumns,
      { key: 'videoQuartile25' as const, label: 'Views 25%', format: 'percentage' as const },
      { key: 'videoQuartile50' as const, label: 'Views 50%', format: 'percentage' as const },
      { key: 'videoQuartile75' as const, label: 'Views 75%', format: 'percentage' as const },
      { key: 'videoQuartile100' as const, label: 'Views 100%', format: 'percentage' as const },
    ];
  }, [activeTab]);

  const googleAdsConnectedSummaryCards = useMemo(() => {
    if (!isGoogleSheetView || googleAdsConnectedCampaigns.length === 0) return [];

    const totals = googleAdsConnectedCampaigns.reduce(
      (acc, campaign) => {
        acc.spend += Number(campaign.spend || 0);
        acc.impressions += Number(campaign.impressions || 0);
        acc.clicks += Number(campaign.clicks || 0);
        acc.conversions += Number(campaign.conversions || 0);
        acc.uniqueUsers += Number(campaign.uniqueUsers || 0);
        acc.videoViews += Number(campaign.videoViews || 0);
        acc.videoQuartile25 += Number(campaign.videoQuartile25 || 0);
        acc.videoQuartile50 += Number(campaign.videoQuartile50 || 0);
        acc.videoQuartile75 += Number(campaign.videoQuartile75 || 0);
        acc.videoQuartile100 += Number(campaign.videoQuartile100 || 0);
        return acc;
      },
      {
        spend: 0,
        impressions: 0,
        clicks: 0,
        conversions: 0,
        uniqueUsers: 0,
        videoViews: 0,
        videoQuartile25: 0,
        videoQuartile50: 0,
        videoQuartile75: 0,
        videoQuartile100: 0,
      },
    );

    const weightedRate = (key: 'videoQuartile25' | 'videoQuartile50' | 'videoQuartile75' | 'videoQuartile100') => {
      const rows = googleAdsConnectedCampaigns
        .map((campaign) => ({
          value: Number(campaign[key] || 0),
          weight: Number(campaign.videoViews || 0) || Number(campaign.impressions || 0) || Number(campaign.spend || 0),
        }))
        .filter((row) => row.value > 0 && row.weight > 0);
      const weightTotal = rows.reduce((sum, row) => sum + row.weight, 0);
      return weightTotal > 0 ? rows.reduce((sum, row) => sum + (row.value * row.weight), 0) / weightTotal : 0;
    };
    totals.videoQuartile25 = weightedRate('videoQuartile25');
    totals.videoQuartile50 = weightedRate('videoQuartile50');
    totals.videoQuartile75 = weightedRate('videoQuartile75');
    totals.videoQuartile100 = weightedRate('videoQuartile100');

    const baseCards = [
      { label: 'Custo', value: totals.spend, format: 'currency' as const },
      { label: 'Usuarios exclusivos', value: totals.uniqueUsers, format: 'number' as const },
      { label: 'Impressoes', value: totals.impressions, format: 'number' as const },
      {
        label: 'Freq. media impr. / usuario',
        value: totals.uniqueUsers > 0 ? totals.impressions / totals.uniqueUsers : 0,
        format: 'decimal' as const,
      },
    ];

    if (activeTab === 'descoberta') {
      return [
        ...baseCards,
        { label: 'Cliques', value: totals.clicks, format: 'number' as const },
        { label: 'CPC medio', value: totals.clicks > 0 ? totals.spend / totals.clicks : 0, format: 'currency' as const },
        { label: 'Conversoes', value: totals.conversions, format: 'number' as const },
        {
          label: 'Custo / Conv.',
          value: totals.conversions > 0 ? totals.spend / totals.conversions : 0,
          format: 'currency' as const,
        },
      ];
    }

    return [
      ...baseCards,
      { label: 'Views TrueView', value: totals.videoViews, format: 'number' as const },
      { label: 'CPV TrueView', value: totals.videoViews > 0 ? totals.spend / totals.videoViews : 0, format: 'currency' as const },
      { label: 'Views 25%', value: totals.videoQuartile25, format: 'percentage' as const },
      { label: 'Views 50%', value: totals.videoQuartile50, format: 'percentage' as const },
      { label: 'Views 75%', value: totals.videoQuartile75, format: 'percentage' as const },
      { label: 'Views 100%', value: totals.videoQuartile100, format: 'percentage' as const },
    ];
  }, [activeTab, googleAdsConnectedCampaigns, isGoogleSheetView]);

  const googleAdsConnectedCampaignGroups = useMemo(() => {
    if (!isGoogleSheetView || googleAdsConnectedCampaigns.length === 0) return [];

    const grouped = new Map<string, GoogleAdsCampaignMetricRow[]>();
    for (const campaign of googleAdsConnectedCampaigns) {
      const key = String(campaign.campaignType || '').trim().toUpperCase() || 'UNKNOWN';
      const current = grouped.get(key) || [];
      current.push(campaign);
      grouped.set(key, current);
    }

    return Array.from(grouped.entries())
      .map(([typeKey, campaigns]) => {
        const totals = campaigns.reduce(
          (acc, campaign) => {
            acc.spend += Number(campaign.spend || 0);
            acc.impressions += Number(campaign.impressions || 0);
            acc.clicks += Number(campaign.clicks || 0);
            acc.conversions += Number(campaign.conversions || 0);
            acc.uniqueUsers += Number(campaign.uniqueUsers || 0);
            acc.videoViews += Number(campaign.videoViews || 0);
            acc.videoQuartile25 += Number(campaign.videoQuartile25 || 0);
            acc.videoQuartile50 += Number(campaign.videoQuartile50 || 0);
            acc.videoQuartile75 += Number(campaign.videoQuartile75 || 0);
            acc.videoQuartile100 += Number(campaign.videoQuartile100 || 0);
            return acc;
          },
          {
            spend: 0,
            impressions: 0,
            clicks: 0,
            conversions: 0,
            uniqueUsers: 0,
            videoViews: 0,
            videoQuartile25: 0,
            videoQuartile50: 0,
            videoQuartile75: 0,
            videoQuartile100: 0,
          },
        );

        const weightedRate = (key: 'videoQuartile25' | 'videoQuartile50' | 'videoQuartile75' | 'videoQuartile100') => {
          const rows = campaigns
            .map((campaign) => ({
              value: Number(campaign[key] || 0),
              weight: Number(campaign.videoViews || 0) || Number(campaign.impressions || 0) || Number(campaign.spend || 0),
            }))
            .filter((row) => row.value > 0 && row.weight > 0);
          const weightTotal = rows.reduce((sum, row) => sum + row.weight, 0);
          return weightTotal > 0 ? rows.reduce((sum, row) => sum + (row.value * row.weight), 0) / weightTotal : 0;
        };
        totals.videoQuartile25 = weightedRate('videoQuartile25');
        totals.videoQuartile50 = weightedRate('videoQuartile50');
        totals.videoQuartile75 = weightedRate('videoQuartile75');
        totals.videoQuartile100 = weightedRate('videoQuartile100');

        const summaryCards =
          activeTab === 'descoberta'
            ? [
                { label: 'Custo', value: totals.spend, format: 'currency' as const },
                { label: 'Impressoes', value: totals.impressions, format: 'number' as const },
                { label: 'Cliques', value: totals.clicks, format: 'number' as const },
                { label: 'CPC medio', value: totals.clicks > 0 ? totals.spend / totals.clicks : 0, format: 'currency' as const },
                { label: 'Conversoes', value: totals.conversions, format: 'number' as const },
                {
                  label: 'Custo / Conv.',
                  value: totals.conversions > 0 ? totals.spend / totals.conversions : 0,
                  format: 'currency' as const,
                },
              ]
            : [
                { label: 'Custo', value: totals.spend, format: 'currency' as const },
                { label: 'Views TrueView', value: totals.videoViews, format: 'number' as const },
                { label: 'CPV TrueView', value: totals.videoViews > 0 ? totals.spend / totals.videoViews : 0, format: 'currency' as const },
                { label: 'Views 25%', value: totals.videoQuartile25, format: 'percentage' as const },
                { label: 'Views 50%', value: totals.videoQuartile50, format: 'percentage' as const },
                { label: 'Views 75%', value: totals.videoQuartile75, format: 'percentage' as const },
                { label: 'Views 100%', value: totals.videoQuartile100, format: 'percentage' as const },
              ];

        return {
          typeKey,
          typeLabel: getGoogleAdsCampaignTypeLabel(typeKey),
          campaigns: campaigns.slice().sort((a, b) => b.spend - a.spend),
          summaryCards,
          spend: totals.spend,
        };
      })
      .sort((a, b) => b.spend - a.spend);
  }, [activeTab, googleAdsConnectedCampaigns, isGoogleSheetView]);

  const googleAdsConnectedVideoMetricColumns = useMemo(
    () => [
      { key: 'spend', label: 'Custo', format: 'currency' as const },
      { key: 'uniqueUsers', label: 'Usuarios', format: 'number' as const },
      { key: 'impressions', label: 'Impressoes', format: 'number' as const },
      { key: 'averageFrequency', label: 'Freq.', format: 'decimal' as const },
      { key: 'averageCpv', label: 'CPV', format: 'currency' as const },
      { key: 'videoViews', label: 'Views', format: 'number' as const },
      { key: 'videoQuartile25', label: '25%', format: 'percentage' as const },
      { key: 'videoQuartile50', label: '50%', format: 'percentage' as const },
      { key: 'videoQuartile75', label: '75%', format: 'percentage' as const },
      { key: 'videoQuartile100', label: '100%', format: 'percentage' as const },
    ],
    [],
  );

  const googleAdsConnectedAdMetricColumns = useMemo(
    () => [
      { key: 'spend', label: 'Custo', format: 'currency' as const },
      { key: 'impressions', label: 'Impressoes', format: 'number' as const },
      { key: 'clicks', label: 'Cliques', format: 'number' as const },
      { key: 'averageCpc', label: 'CPC', format: 'currency' as const },
      { key: 'conversions', label: 'Conv.', format: 'number' as const },
    ],
    [],
  );

  const isLoading =
    loadingProject ||
    (loadingMappings && !(shareToken && initialMappings)) ||
    allSheetsQuery.isLoading ||
    metaInsightsQuery.isLoading ||
    metaAccountInsightsQuery.isLoading ||
    metaAccountTotalsQuery.isLoading ||
    metaCampaignTotalsQuery.isLoading ||
    metaPlatformBreakdownQuery.isLoading ||
    metaAdsQuery.isLoading ||
    paymentAttributionSummaryQuery.isLoading;

  if (isLoading) {
    return (
      <div className="flex h-[60vh] flex-col items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary mb-4" />
        <p className="text-muted-foreground">Carregando dados do dashboard...</p>
      </div>
    );
  }

  const handleReconnectGoogle = async () => {
    setIsReconnecting(true);
    try {
      window.localStorage.setItem('auth_return_to', window.location.href);
      await signInWithGoogle();
    } catch (err) {
      console.error('Reconnect failed:', err);
      setIsReconnecting(false);
    }
  };

  // Show reconnect prompt if Google token expired
  if (googleReconnectRequired && !shareToken) {
    return (
      <div className="container py-12">
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>Reconexão Necessária</AlertTitle>
          <AlertDescription className="mt-2">
            <p className="mb-4">
              Sua conexão com o Google expirou. Reconecte sua conta para acessar os dados das planilhas.
            </p>
            <Button onClick={handleReconnectGoogle} disabled={isReconnecting}>
              {isReconnecting ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="mr-2 h-4 w-4" />
              )}
              Reconectar Conta Google
            </Button>
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  if (allSheetsQuery.error) {
    return (
      <div className="container py-12">
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>Erro ao carregar dados</AlertTitle>
          <AlertDescription>
            Não foi possível acessar as planilhas do Google. Verifique as permissões.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  const setupWarnings = (() => {
    const warnings: { title: string; description: string }[] = [];

    if (!project) {
      warnings.push({
        title: 'Projeto não carregado',
        description: 'Não foi possível carregar as informações do projeto.',
      });
      return warnings;
    }

    if (project.source_type === 'meta_ads') {
      if (!adAccountId) {
        warnings.push({
          title: 'Meta Ads não configurado',
          description: 'Conecte a Meta e selecione uma conta de anúncios para começar a puxar dados.',
        });
      } else if (
        !metaCampaignsQuery.isLoading &&
        metaCampaignsQuery.error &&
        !String((metaCampaignsQuery.error as any)?.message || '').toLowerCase().includes('invalid action')
      ) {
        warnings.push({
          title: 'Falha ao carregar campanhas',
          description: 'Não foi possível listar campanhas dessa conta. Confirme se a Edge Function `meta-api` foi redeployada e tente novamente.',
        });
      } else if (!shareToken && !metaAccountInsightsQuery.isLoading && (metaAccountInsightsQuery.data || []).length === 0) {
        warnings.push({
          title: 'Sem dados da Meta no período',
          description: 'Tente ampliar o período ou verifique se a conta tem campanhas/entregas.',
        });
      }
      return warnings;
    }

    if (!project.spreadsheet_id) {
      warnings.push({
        title: 'Planilha não configurada',
        description: 'Selecione uma planilha do Google para começar a puxar dados.',
      });
    } else if (sheetNames.length === 0) {
      warnings.push({
        title: 'Abas não selecionadas',
        description: 'Selecione ao menos uma aba da planilha para ler os dados.',
      });
    }
    if (project.spreadsheet_id && sheetNames.length > 0 && sourceRows.length === 0 && !allSheetsQuery.isLoading) {
      warnings.push({
        title: 'Nenhum dado encontrado',
        description: `As abas selecionadas (${sheetNames.join(', ')}) estão vazias, inacessíveis ou em um formato não esperado.`,
      });
    }

    return warnings;
  })();

  const renderGoogleAdsConnectedCampaignSection = () => {
    if (!isGoogleSheetView) return null;

    const selectedGoogleAccountName = String(sourceConfig?.google_ads_customer_name || '').trim();
    const selectedGoogleAccountId = String(sourceConfig?.google_ads_customer_id || '').trim();

    return (
      <section>
        <div className="mb-4 flex flex-col gap-1">
          <h3 className="text-lg font-semibold">Google Ads direto da conexao</h3>
          <p className="text-sm text-muted-foreground">
            Campanhas com gasto no periodo selecionado, usando apenas a conta escolhida no projeto.
          </p>
          {(selectedGoogleAccountName || selectedGoogleAccountId) && (
            <p className="text-xs text-muted-foreground">
              Conta vinculada: {selectedGoogleAccountName || selectedGoogleAccountId}
              {selectedGoogleAccountName && selectedGoogleAccountId ? ` (${selectedGoogleAccountId})` : ''}
            </p>
          )}
        </div>

        {googleAdsCampaignOverviewQuery.isLoading ? (
          <div className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
            Carregando campanhas da conexao Google Ads...
          </div>
        ) : googleAdsCampaignOverviewQuery.data?.errorMessage ? (
          <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-6 text-sm text-destructive">
            {googleAdsCampaignOverviewQuery.data.errorMessage}
          </div>
        ) : googleAdsConnectedCampaigns.length === 0 ? (
          <div className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
            Nenhuma campanha com gasto foi encontrada na conta Google Ads para o periodo selecionado.
          </div>
        ) : (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
              {googleAdsConnectedSummaryCards.map((card, index) => (
                <BigNumberCard
                  key={`google-ads-connected-summary-${card.label}`}
                  label={card.label}
                  value={card.value}
                  format={card.format}
                  delay={index * 0.04}
                />
              ))}
            </div>

            <div className="space-y-6">
              {googleAdsConnectedCampaignGroups.map((group, groupIndex) => (
                <div key={group.typeKey} className="rounded-md border bg-card text-card-foreground shadow-sm">
                  <div className="border-b px-4 py-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-base font-semibold">{group.typeLabel}</h4>
                      <Badge variant="secondary">{group.campaigns.length} campanhas</Badge>
                    </div>
                    <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                      {group.summaryCards.map((card, index) => (
                        <BigNumberCard
                          key={`${group.typeKey}-${card.label}`}
                          label={card.label}
                          value={card.value}
                          format={card.format}
                          delay={(groupIndex * 0.04) + (index * 0.02)}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="space-y-4 p-4">
                    {group.campaigns.map((campaign) => {
                      const detailItems = ((campaign.ads || []).length > 0 ? (campaign.ads || []) : (campaign.videos || []))
                        .filter((item) => Number(item.spend || 0) > 0);
                      const detailMetrics = (campaign.ads || []).length > 0
                        ? googleAdsConnectedAdMetricColumns
                        : googleAdsConnectedVideoMetricColumns;

                      return (
                        <div key={campaign.id} className="rounded-md border bg-background/40">
                          <div className="border-b px-4 py-3">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div className="min-w-0">
                                <h5 className="break-words text-sm font-semibold leading-snug">{campaign.name}</h5>
                                {activeTab === 'consideracao' && detailItems.length > 0 && (
                                  <div className="mt-1 text-xs text-muted-foreground">
                                    {detailItems.length} {detailItems.length === 1 ? 'anuncio com gasto' : 'anuncios com gasto'}
                                  </div>
                                )}
                              </div>
                              <Badge variant="secondary">{getGoogleAdsCampaignTypeLabel(campaign.campaignType)}</Badge>
                            </div>
                            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
                              {googleAdsConnectedMetricColumns.map((metric) => (
                                <div key={`${campaign.id}-${String(metric.key)}`} className="rounded bg-muted/45 px-3 py-2">
                                  <div className="text-[10px] uppercase tracking-wide text-muted-foreground whitespace-normal break-words leading-snug">
                                    {metric.label}
                                  </div>
                                  <div className="mt-1 text-sm font-semibold leading-snug">
                                    {formatDistributionMetricValue(Number(campaign[metric.key] || 0), metric.format)}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>

                          {activeTab === 'consideracao' && detailItems.length > 0 && (
                            <div className="space-y-3 p-3">
                              {detailItems.map((item) => {
                                const directVideoUrl = ('youtubeUrl' in item && item.youtubeUrl) || item.link || '';
                                const thumbnailCandidates = getGoogleVideoThumbnailCandidates({
                                  thumbnailUrl: item.thumbnailUrl,
                                  youtubeVideoId: 'youtubeVideoId' in item ? item.youtubeVideoId : undefined,
                                });
                                return (
                                  <div key={item.id} className="rounded-md border bg-card/70 p-3">
                                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                                      <div className="aspect-video w-full shrink-0 overflow-hidden rounded border bg-muted sm:w-40">
                                        {thumbnailCandidates.length > 0 ? (
                                          <img
                                            src={thumbnailCandidates[0]}
                                            alt={item.title}
                                            className="h-full w-full object-cover"
                                            loading="lazy"
                                            data-thumb-index="0"
                                            onError={(event) => {
                                              const img = event.currentTarget;
                                              const currentIndex = Number(img.dataset.thumbIndex || '0');
                                              const nextIndex = currentIndex + 1;
                                              const nextSrc = thumbnailCandidates[nextIndex];
                                              if (nextSrc) {
                                                img.dataset.thumbIndex = String(nextIndex);
                                                img.src = nextSrc;
                                                return;
                                              }
                                              img.style.display = 'none';
                                              img.parentElement?.querySelector('[data-thumb-fallback]')?.classList.remove('hidden');
                                            }}
                                          />
                                        ) : (
                                          <div className="flex h-full w-full items-center justify-center text-muted-foreground" data-thumb-fallback>
                                            <ImageIcon className="h-4 w-4" />
                                          </div>
                                        )}
                                        {thumbnailCandidates.length > 0 && (
                                          <div className="hidden h-full w-full items-center justify-center text-muted-foreground" data-thumb-fallback>
                                            <ImageIcon className="h-4 w-4" />
                                          </div>
                                        )}
                                      </div>
                                      <div className="min-w-0 flex-1">
                                        <div className="flex items-start justify-between gap-2">
                                          <div className="min-w-0">
                                            <div className="break-words text-sm font-medium leading-snug">{item.title}</div>
                                            {item.adType && (
                                              <div className="mt-1 text-xs text-muted-foreground">{item.adType}</div>
                                            )}
                                          </div>
                                          {directVideoUrl && (
                                            <a
                                              href={directVideoUrl}
                                              target="_blank"
                                              rel="noreferrer"
                                              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded border hover:bg-muted"
                                              title="Abrir video do anuncio"
                                            >
                                              <ExternalLink className="h-4 w-4" />
                                            </a>
                                          )}
                                        </div>
                                      </div>
                                    </div>
                                    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
                                      {detailMetrics.map((metric) => (
                                        <div key={`${item.id}-${metric.key}`} className="rounded bg-muted/50 px-3 py-2">
                                          <div className="text-[10px] uppercase tracking-wide text-muted-foreground whitespace-normal break-words leading-snug">
                                            {metric.label}
                                          </div>
                                          <div className="mt-1 text-sm font-semibold leading-snug">
                                            {formatDistributionMetricValue(Number(item[metric.key] || 0), metric.format)}
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    );
  };

  // Totais agregados pra aba própria "Criativos" (não existem em outro lugar do componente).
  const creativosTotalInvestimento = creativeInvestmentMetricKey
    ? sheetCreativeData.reduce((sum, item) => sum + Number((item as Record<string, unknown>)[creativeInvestmentMetricKey] ?? 0), 0)
    : 0;
  const creativosTotalVendas = creativePurchasesMetricKey
    ? sheetCreativeData.reduce((sum, item) => sum + Number((item as Record<string, unknown>)[creativePurchasesMetricKey] ?? 0), 0)
    : 0;
  const creativosTotalImpressoes = creativeImpressionsMetricKey
    ? sheetCreativeData.reduce((sum, item) => sum + Number((item as Record<string, unknown>)[creativeImpressionsMetricKey] ?? 0), 0)
    : 0;
  const creativosCpaMedio = creativosTotalVendas > 0 ? creativosTotalInvestimento / creativosTotalVendas : 0;

  const creativosSummarySection =
    project?.source_type !== 'meta_ads' && sheetCreativeData.length > 0 ? (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <BigNumberCard label="Investimento Total" value={creativosTotalInvestimento} format="currency" />
        <BigNumberCard label="Vendas" value={creativosTotalVendas} format="number" />
        <BigNumberCard label="Impressões" value={creativosTotalImpressoes} format="number" />
        <BigNumberCard label="CPA Médio" value={creativosCpaMedio} format="currency" />
      </div>
    ) : null;

  // Seção de criativos reaproveitada tanto dentro da aba principal quanto na aba própria "Criativos".
  const creativosSection = (
    (project?.source_type === 'meta_ads' ? metaCreativeDataWithThumbs.length > 0 : sheetCreativeData.length > 0) && (
      <section>
        <h3 className="mb-4 text-lg font-semibold">Performance por Criativo</h3>
        <CreativePerformanceTable
          data={project?.source_type === 'meta_ads' ? (metaCreativeDataWithThumbs as any) : (sheetCreativeData as any)}
          selectedCreative={selectedCreative}
          onCreativeSelect={setSelectedCreative}
          isMeta
          locked={isLocked}
          metricOptions={project?.source_type === 'meta_ads' ? (metaWeeklyMetricOptions as any) : (sheetCreativeMetricOptions as any)}
          defaultMetricColumns={project?.source_type === 'meta_ads' ? ['post_engagement', 'hook_rate', 'hold_rate', 'cpc', 'cost_per_result'] : sheetDefaultCreativeColumns}
          metricColumns={creativeMetricColumns}
          onMetricColumnsChange={project?.source_type === 'meta_ads' ? setCreativeMetricColumns : setSheetCreativeMetricColumns}
        />
      </section>
    )
  );

  // Conteúdo compartilhado entre as abas "Sono e Rotina" e "Perpétuo SOS":
  // ambas usam os mesmos widgets, só mudam os dados por trás (sourceRows já
  // troca de planilha conforme activeTab).
  const perpetuoTabContent = (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      transition={{ duration: 0.2 }}
      className="space-y-8"
    >
      {/* Big Numbers */}
      {bigNumbersToRender.length > 0 && (
        <section>
          <div className="mb-4">
            <h3 className="text-lg font-semibold">Indicadores Principais</h3>
            {project?.source_type === 'meta_ads' && googleAdsInsightsQuery.data != null && (
              <p className="mt-0.5 text-sm text-muted-foreground">Painel consolidado de mídia paga · visão combinada do período selecionado</p>
            )}
          </div>
          {project?.source_type !== 'meta_ads' && sheetMetricOptions.length > 0 ? (
            <div className="space-y-3">
              {[0, 4].map((offset) => (
                <React.Fragment key={`big-number-row-${offset}`}>
                  {!isLocked && <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    {sheetBigNumberColumns.slice(offset, offset + 4).map((metricKey, localIndex) => {
                      const index = offset + localIndex;
                      return (
                        <Select
                          key={`sheet-big-number-${index}`}
                          value={metricKey}
                          onValueChange={(value) =>
                            setSheetBigNumberColumns((prev) => {
                              const next = [...prev];
                              next[index] = value;
                              return next;
                            })
                          }
                        >
                          <SelectTrigger className="h-8 text-xs">
                            <SelectValue placeholder={`Métrica ${index + 1}`} />
                          </SelectTrigger>
                          <SelectContent>
                            {sheetMetricOptions.map((option) => (
                              <SelectItem key={option.key} value={option.key}>
                                {option.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      );
                    })}
                  </div>}
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    {bigNumbersToRender.slice(offset, offset + 4).map((kpi, localIndex) => {
                      const index = offset + localIndex;
                      const { label, value, format } = kpi;
                      const previousValue = 'previousValue' in kpi ? (kpi as any).previousValue : undefined;
                      return (
                        <BigNumberCard
                          key={`${label}-${index}`}
                          label={label}
                          value={value}
                          previousValue={previousValue}
                          format={format}
                          delay={index * 0.1}
                        />
                      );
                    })}
                  </div>
                </React.Fragment>
              ))}
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {bigNumbersToRender.map((kpi, index) => {
                const { label, value, format } = kpi;
                const previousValue = 'previousValue' in kpi ? (kpi as any).previousValue : undefined;
                const subtitle = 'subtitle' in kpi ? (kpi as any).subtitle as string | undefined : undefined;
                const budgetProgress = 'budgetProgress' in kpi ? (kpi as any).budgetProgress as number | undefined : undefined;
                const budgetSpend = 'budgetSpend' in kpi ? (kpi as any).budgetSpend as number | undefined : undefined;
                const budgetTarget = 'budgetTarget' in kpi ? (kpi as any).budgetTarget as number | undefined : undefined;
                return (
                  <BigNumberCard
                    key={label}
                    label={label}
                    value={value}
                    previousValue={previousValue}
                    format={format}
                    delay={index * 0.1}
                    subtitle={subtitle}
                    budgetProgress={budgetProgress}
                    budgetSpend={budgetSpend}
                    budgetTarget={budgetTarget}
                  />
                );
              })}
            </div>
          )}
        </section>
      )}

      {project?.source_type === 'meta_ads' && googleAdsBigNumbers.length > 0 && (
        <section>
          <div className="mb-4">
            <h3 className="text-lg font-semibold">Google Ads</h3>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Metricas vindas da conexao Google Ads deste projeto.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            {googleAdsBigNumbers.map((kpi, index) => (
              <BigNumberCard
                key={kpi.label}
                label={kpi.label}
                value={kpi.value}
                format={kpi.format}
                delay={index * 0.08}
              />
            ))}
          </div>
        </section>
      )}

      {trendRows.length > 0 && chartMetricOptions.length > 0 && (
        <section>
          <h3 className="mb-4 text-lg font-semibold">Gráficos de Tendência</h3>
          {!isLocked && <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {chartSeriesColumns.slice(0, 4).map((metricKey, index) => (
              <Select
                key={`chart-metric-${index}`}
                value={metricKey}
                onValueChange={(value) =>
                  setChartMetricColumns((prev) => {
                    const next = [...prev];
                    next[index] = value;
                    return next;
                  })
                }
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue placeholder={`Métrica ${index + 1}`} />
                </SelectTrigger>
                <SelectContent>
                  {chartMetricOptions.map((option) => (
                    <SelectItem key={option.key} value={option.key}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ))}
          </div>}
          <div className="h-[320px] rounded-lg border p-2">
            <ChartContainer config={trendChartConfig} className="h-full w-full">
              <LineChart data={trendRows} margin={{ left: 8, right: 8, top: 16, bottom: 8 }}>
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <XAxis dataKey="period" tickLine={false} axisLine={false} minTickGap={24} />
                {chartSeriesColumns.slice(0, 4).map((metricKey, index) => (
                  <YAxis
                    key={`y-${metricKey}`}
                    yAxisId={`y-${index}`}
                    tickLine={false}
                    axisLine={false}
                    width={index === 0 ? 80 : 0}
                    hide={index !== 0}
                    domain={['auto', 'auto']}
                  />
                ))}
                <ChartTooltip content={<ChartTooltipContent />} />
                {isLocked && <ChartLegend content={<ChartLegendContent />} />}
                {chartSeriesColumns.slice(0, 4).map((metricKey, index) => (
                  <Line
                    key={metricKey}
                    type="monotone"
                    dataKey={metricKey}
                    yAxisId={`y-${index}`}
                    stroke={`hsl(var(--chart-${(index % 5) + 1}))`}
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 4 }}
                  />
                ))}
              </LineChart>
            </ChartContainer>
          </div>
        </section>
      )}

      {/* Weekly Comparison */}
      {(project?.source_type === 'meta_ads' ? metaWeeklyData.length > 0 : sheetWeeklyData.length > 0) && (
        <section>
          <h3 className="mb-4 text-lg font-semibold">
            {viewMode === 'day' ? 'Visão Diária' : viewMode === 'month' ? 'Visão Mensal' : 'Visão Semanal'}
          </h3>
          <WeeklyComparisonTable
            data={project?.source_type === 'meta_ads' ? (metaWeeklyData as any) : (sheetWeeklyData as any)}
            isMeta
            locked={isLocked}
            viewMode={viewMode}
            onViewModeChange={(v) => setViewMode(v)}
            metricOptions={project?.source_type === 'meta_ads' ? (metaWeeklyMetricOptions as any) : (sheetMetricOptions as any)}
            defaultMetricColumns={project?.source_type === 'meta_ads' ? ['result', 'impressions', 'reach', 'cpc', 'ctr'] : sheetDefaultWeeklyColumns}
            metricColumns={weeklyMetricColumns}
            onMetricColumnsChange={project?.source_type === 'meta_ads' ? setWeeklyMetricColumns : setSheetWeeklyMetricColumns}
          />
        </section>
      )}

      {/* Creative Performance */}
      {creativosSection}

      {/* Funnel */}
      {(project?.source_type === 'meta_ads' ? metaFunnelSteps.length > 0 : processedData.funnelData.length > 0) && (
        <section>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-lg font-semibold">Funil de Conversao</h3>
            {project?.source_type === 'meta_ads' && !isLocked && (
              <Select value={funnelType} onValueChange={(v) => setFunnelType(v as any)}>
                <SelectTrigger className="w-[220px]">
                  <SelectValue placeholder="Tipo de funil" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="captacao">Captação</SelectItem>
                  <SelectItem value="mensagem">Mensagem</SelectItem>
                  <SelectItem value="conversao">Conversão</SelectItem>
                </SelectContent>
              </Select>
            )}
          </div>
          <FunnelVisualization data={project?.source_type === 'meta_ads' ? (metaFunnelSteps as any) : processedData.funnelData} />
        </section>
      )}

      {bigNumbersToRender.length === 0 && !allSheetsQuery.error && (
        <div className="rounded-lg border border-dashed p-12 text-center">
          <p className="text-muted-foreground mb-4">
            {filteredRows.length === 0
              ? 'Nenhum dado encontrado para os filtros selecionados.'
              : 'Nenhuma métrica configurada para esta aba.'}
          </p>
          {filteredRows.length === 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setDateRange(undefined);
                setSelectedCreative(null);
              }}
            >
              Limpar Filtros
            </Button>
          )}
        </div>
      )}
    </motion.div>
  );

  return (
    <div className="container py-6">
      {setupWarnings.length > 0 && (
        <div className="mb-6 space-y-3">
          {setupWarnings.map((w) => (
            <Alert key={w.title}>
              <AlertCircle className="h-4 w-4" />
              <AlertTitle>{w.title}</AlertTitle>
              <AlertDescription>{w.description}</AlertDescription>
            </Alert>
          ))}
        </div>
      )}
      {/* Filters */}
      <DashboardFilters
        selectedCreative={selectedCreative}
        onCreativeChange={setSelectedCreative}
        dateRange={dateRange}
        onDateRangeChange={setDateRange}
        campaigns={campaignOptions}
        campaignsLoading={
          project?.source_type === 'meta_ads'
            ? metaCampaignsQuery.isLoading
            : (isGoogleSheetView ? googleAdsCampaignOverviewQuery.isLoading : false)
        }
        selectedCampaignIds={selectedCampaignIds}
        onCampaignChange={(ids) => setSelectedCampaignIds(ids)}
        viewMode={viewMode}
        onViewModeChange={(v) => setViewMode(v)}
      />

      {project?.source_type === 'sheet' && (
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant={sheetDashboardSource === 'meta' ? 'default' : 'outline'}
            onClick={() => {
              setSheetDashboardSource('meta');
              setActiveTab('perpetua');
            }}
          >
            Meta
          </Button>
          <Button
            type="button"
            variant={sheetDashboardSource === 'google' ? 'default' : 'outline'}
            disabled={!hasGoogleSheetConfig}
            title={!hasGoogleSheetConfig ? 'Configure a conexão direta do Google Ads na etapa de Conexão' : undefined}
            onClick={() => {
              setSheetDashboardSource('google');
              setActiveTab((prev) => (prev === 'consideracao' ? 'consideracao' : 'descoberta'));
            }}
          >
            Google
          </Button>
          {!hasGoogleSheetConfig && !isPreview && !shareToken && (
            <span className="text-xs text-muted-foreground">
              Configure a conexão Google Ads na{' '}
              <a
                href={`/app/projects/${projectId}/config?step=2`}
                className="underline underline-offset-2 hover:text-foreground"
              >
                etapa de Conexão
              </a>
              {' '}para habilitar.
            </span>
          )}
        </div>
      )}

      {project?.source_type === 'sheet' && isGoogleSheetView && !hasGoogleSheetConfig && (
        <Alert className="mt-4">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>Conexao Google Ads nao configurada</AlertTitle>
          <AlertDescription>
            Va para a etapa 2 (Conexao) e vincule uma conta Google Ads para habilitar esta visualizacao.
          </AlertDescription>
        </Alert>
      )}

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="mt-6">
        <TabsList
          className="grid w-full"
          style={{
            maxWidth: `${Math.max(visibleTabCount, 2) * 10}rem`,
            gridTemplateColumns: `repeat(${Math.max(visibleTabCount, 1)}, minmax(0, 1fr))`,
          }}
        >
          {!isGoogleSheetView && !isTabHidden('perpetua') && <TabsTrigger value="perpetua">{sourceConfig?.label_perpetua || 'Perpétuo'}</TabsTrigger>}
          {!isGoogleSheetView && hasPerpetuoSosConfig && <TabsTrigger value="perpetuo_sos">{sourceConfig?.label_perpetuo_sos || 'Perpétuo SOS'}</TabsTrigger>}
          {!isTabHidden('descoberta') && <TabsTrigger value="descoberta">{sourceConfig?.label_distribuicao || 'Descoberta'}</TabsTrigger>}
          {!isTabHidden('consideracao') && <TabsTrigger value="consideracao">{sourceConfig?.label_consideracao || 'Consideracao'}</TabsTrigger>}
          {!isGoogleSheetView && !isTabHidden('criativos') && <TabsTrigger value="criativos">{sourceConfig?.label_criativos || 'Criativos'}</TabsTrigger>}
          {isGoogleSheetView && (
            <TabsTrigger value="seguidores" className="gap-1.5">
              <Youtube className="h-3.5 w-3.5 text-red-500" />
              Seguidores
            </TabsTrigger>
          )}
        </TabsList>

        <AnimatePresence mode="wait">
          {!isGoogleSheetView && <TabsContent value="perpetua" className="mt-6">
            {perpetuoTabContent}
          </TabsContent>}

          {!isGoogleSheetView && hasPerpetuoSosConfig && <TabsContent value="perpetuo_sos" className="mt-6">
            {perpetuoTabContent}
          </TabsContent>}

          <TabsContent value="descoberta" className="mt-6">
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.2 }}
              className="space-y-8"
            >
              {!isGoogleSheetView && (
                <section>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
                  <>
                    {(project?.source_type === 'meta_ads' || Boolean(distributionSpendColumnKey)) && (
                      <BigNumberCard
                        label="Investimento"
                        value={project?.source_type === 'meta_ads' ? (metaDistributionData?.spend || 0) : (sheetDistributionData?.spend || 0)}
                        format="currency"
                      />
                    )}
                    {(project?.source_type === 'meta_ads' || Boolean(distributionReachColumnKey)) && (
                      <BigNumberCard
                        label="Alcance"
                        value={project?.source_type === 'meta_ads' ? (metaDistributionData?.totalReach || 0) : (sheetDistributionData?.totalReach || 0)}
                        format="number"
                      />
                    )}
                    {(project?.source_type === 'meta_ads' || Boolean(distributionImpressionsColumnKey)) && (
                      <BigNumberCard
                        label="Impressoes"
                        value={project?.source_type === 'meta_ads' ? (metaDistributionData?.totalImpressions || 0) : (sheetDistributionData?.totalImpressions || 0)}
                        format="number"
                      />
                    )}
                    {(project?.source_type === 'meta_ads' || Boolean(distributionFrequencyColumnKey)) && (
                      <BigNumberCard
                        label="Frequencia"
                        value={project?.source_type === 'meta_ads' ? (metaDistributionData?.frequency || 0) : (sheetDistributionData?.frequency || 0)}
                        format="percentage"
                      />
                    )}
                    {(project?.source_type === 'meta_ads' || Boolean(distributionLinkClicksColumnKey)) && (
                      <BigNumberCard
                        label="Cliques no Link"
                        value={project?.source_type === 'meta_ads' ? (metaDistributionData?.clicks || 0) : (sheetDistributionData?.totalLinkClicks || 0)}
                        format="number"
                      />
                    )}
                    {(project?.source_type === 'meta_ads' || Boolean(distributionCpcColumnKey)) && (
                      <BigNumberCard
                        label="CPC"
                        value={project?.source_type === 'meta_ads' ? (metaDistributionData?.cpc || 0) : (sheetDistributionData?.cpc || 0)}
                        format="currency"
                      />
                    )}
                    {(project?.source_type === 'meta_ads' || Boolean(distributionCtrColumnKey)) && (
                      <BigNumberCard
                        label="CTR"
                        value={project?.source_type === 'meta_ads' ? (metaDistributionData?.ctr || 0) : (sheetDistributionData?.ctr || 0)}
                        format="percentage"
                      />
                    )}
                    {Boolean(distributionLandingPageViewColumnKey) && (
                      <BigNumberCard
                        label="Visualizações da Página"
                        value={sheetDistributionData?.landingPageViews || 0}
                        format="number"
                      />
                    )}
                    {Boolean(distributionCheckoutColumnKey) && (
                      <BigNumberCard
                        label="Início de Checkout"
                        value={sheetDistributionData?.checkouts || 0}
                        format="number"
                      />
                    )}
                    {Boolean(distributionPurchasesColumnKey) && (
                      <BigNumberCard
                        label="Vendas"
                        value={sheetDistributionData?.purchases || 0}
                        format="number"
                      />
                    )}
                    {Boolean(distributionLeadsColumnKey) && (
                      <BigNumberCard
                        label="Leads"
                        value={sheetDistributionData?.leads || 0}
                        format="number"
                      />
                    )}
                    {Boolean(distributionLeadsColumnKey) && (
                      <BigNumberCard
                        label="Custo por Lead"
                        value={sheetDistributionData?.costPerLead || 0}
                        format="currency"
                      />
                    )}
                    {(project?.source_type === 'meta_ads' || Boolean(distributionFollowersColumnKey)) && (
                      <BigNumberCard
                        label="Seguidores"
                        value={project?.source_type === 'meta_ads' ? (metaDistributionData?.followers || 0) : (sheetDistributionData?.followersGained || 0)}
                        format="number"
                      />
                    )}
                    {(project?.source_type === 'meta_ads' || Boolean(distributionFollowersColumnKey)) && (
                      <BigNumberCard
                        label="Custo por Seguidor"
                        value={project?.source_type === 'meta_ads' ? (metaDistributionData?.costPerFollower || 0) : (sheetDistributionData?.costPerFollower || 0)}
                        format="currency"
                      />
                    )}
                    {(project?.source_type === 'meta_ads' || Boolean(distributionProfileVisitsColumnKey)) && (
                      <BigNumberCard
                        label="Visitas ao Perfil"
                        value={project?.source_type === 'meta_ads' ? (metaDistributionData?.profileVisits || 0) : (sheetDistributionData?.profileVisits || 0)}
                        format="number"
                      />
                    )}
                  </>
                </div>
                </section>
              )}


              {!isGoogleSheetView && distributionTopCreatives.length > 0 && (
                <section>
                  <h3 className="mb-4 text-lg font-semibold">Melhores Criativos</h3>
                  <div className="rounded-md border bg-card text-card-foreground shadow-sm overflow-hidden">
                    <table className="w-full text-sm">
                      <thead className="bg-muted/50 border-b">
                        <tr>
                          <th className="px-4 py-3 text-left font-medium">Criativo</th>
                          <th className="px-4 py-3 text-left font-medium">Link / Prévia</th>
                          {distributionCreativeColumns.map((metricKey, index) => {
                            const option = distributionCreativeMetricOptions.find((item) => item.key === metricKey);
                            return (
                              <th key={`${metricKey}-${index}`} className="px-4 py-3 text-center font-medium">
                                {isLocked ? (
                                  <span>{option?.label || metricKey}</span>
                                ) : <Select
                                  value={metricKey}
                                  onValueChange={(value) => setDistributionCreativeColumnAtIndex(index, value)}
                                >
                                  <SelectTrigger className="h-8 w-[160px] text-xs mx-auto">
                                    <SelectValue placeholder={option?.label || 'Métrica'} />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {distributionCreativeMetricOptions.map((item) => (
                                      <SelectItem key={item.key} value={item.key}>
                                        {item.label}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>}
                              </th>
                            );
                          })}
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {distributionTopCreatives.map((item) => (
                          <tr key={item.name} className="hover:bg-muted/30">
                            <td className="px-4 py-3 font-medium">{item.name}</td>
                            <td className="px-4 py-3">
                              {item.link ? (
                                <div className="flex items-center gap-2">
                                  {item.thumbnail || getInstagramThumbnailFromLink(item.link) ? (
                                    <a href={item.link} target="_blank" rel="noopener noreferrer" className="shrink-0">
                                      <img
                                        src={item.thumbnail || getInstagramThumbnailFromLink(item.link)}
                                        alt={item.name}
                                        className="h-8 w-8 rounded object-cover border"
                                        loading="lazy"
                                        onError={(event) => {
                                          event.currentTarget.style.display = 'none';
                                          event.currentTarget.parentElement?.querySelector('.fallback-thumb')?.classList.remove('hidden');
                                        }}
                                      />
                                    </a>
                                  ) : (
                                    <div className="h-8 w-8 rounded bg-muted flex items-center justify-center border">
                                      <ImageIcon className="h-4 w-4 text-muted-foreground" />
                                    </div>
                                  )}
                                  <div className="fallback-thumb hidden h-8 w-8 rounded bg-muted items-center justify-center border">
                                    <ImageIcon className="h-4 w-4 text-muted-foreground" />
                                  </div>
                                  <a
                                    href={item.link}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-primary hover:underline"
                                  >
                                    <ExternalLink className="h-3 w-3" />
                                    Ver post
                                  </a>
                                </div>
                              ) : (
                                <span className="text-muted-foreground">Sem link</span>
                              )}
                            </td>
                            {distributionCreativeColumns.map((metricKey, metricIndex) => {
                              const option = distributionCreativeMetricOptions.find((entry) => entry.key === metricKey);
                              const raw = project?.source_type === 'meta_ads'
                                ? getMetaMetricValue(item as Record<string, unknown>, metricKey)
                                : (() => {
                                    if (isCostPerFollowerMetricKey(metricKey, option?.label)) {
                                      return Number(item.costPerFollower || 0);
                                    }
                                    if (isFollowerMetricKey(metricKey, option?.label)) {
                                      return Number(item.followers || 0);
                                    }
                                    switch (metricKey) {
                                      case 'investment':
                                        return Number(item.spend || 0);
                                      case 'reach':
                                        return Number(item.reach || 0);
                                      case 'impressions':
                                        return Number(item.impressions || 0);
                                      case 'frequency':
                                        return Number(item.frequency || 0);
                                      case 'clicks':
                                        return Number(item.clicks || 0);
                                      case 'google_trueview_views':
                                        return distributionGoogleTrueviewColumnKey
                                          ? Number((item.metrics && item.metrics[distributionGoogleTrueviewColumnKey]) || 0)
                                          : 0;
                                      case 'google_cpv': {
                                        const trueviewViews = distributionGoogleTrueviewColumnKey
                                          ? Number((item.metrics && item.metrics[distributionGoogleTrueviewColumnKey]) || 0)
                                          : 0;
                                        if (trueviewViews > 0) return Number(item.spend || 0) / trueviewViews;
                                        if (distributionGoogleCpvColumnKey) {
                                          return Number((item.metrics && item.metrics[distributionGoogleCpvColumnKey]) || 0);
                                        }
                                        return 0;
                                      }
                                      case 'video3s':
                                        return Number(item.video3s || 0);
                                      case 'thruplay':
                                        return Number(item.thruplay || 0);
                                      case 'profile_visits':
                                        return Number(item.profileVisits || 0);
                                      case 'checkout_views':
                                        return Number(item.checkouts || 0);
                                      case 'purchases':
                                        return Number(item.purchases || 0);
                                      case 'ctr':
                                        return Number(item.ctr || 0);
                                      case 'cpc':
                                        return Number(item.cpc || 0);
                                      case 'cpm':
                                        return Number(item.cpm || 0);
                                      case 'revenue':
                                        return Number(item.revenue || 0);
                                      case 'cpa':
                                        return Number(item.cpa || 0);
                                      case 'roas':
                                        return Number(item.roas || 0);
                                      case 'roi': {
                                        const spend = Number(item.spend || 0);
                                        const roas = Number(item.roas || 0);
                                        const revenue = roas > 0 ? roas * spend : 0;
                                        return spend > 0 ? ((revenue - spend) / spend) * 100 : 0;
                                      }
                                      default:
                                        return Number((item.metrics && item.metrics[metricKey]) || 0);
                                    }
                                  })();
                              return (
                                <td key={`${item.name}-${metricKey}-${metricIndex}`} className="px-4 py-3 text-center">
                                  {formatDistributionMetricValue(raw, (option?.format === 'link' ? 'number' : option?.format) || 'number')}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {renderGoogleAdsConnectedCampaignSection()}
            </motion.div>
          </TabsContent>

<TabsContent value="consideracao" className="mt-6">
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.2 }}
              className="space-y-8"
            >
              {!isGoogleSheetView && (
                <section>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
                  <>
                    {(project?.source_type === 'meta_ads' || Boolean(distributionSpendColumnKey)) && (
                      <BigNumberCard
                        label="Investimento"
                        value={project?.source_type === 'meta_ads' ? (metaDistributionData?.spend || 0) : (sheetDistributionData?.spend || 0)}
                        format="currency"
                      />
                    )}
                    {(project?.source_type === 'meta_ads' || Boolean(distributionReachColumnKey)) && (
                      <BigNumberCard
                        label="Alcance"
                        value={project?.source_type === 'meta_ads' ? (metaDistributionData?.totalReach || 0) : (sheetDistributionData?.totalReach || 0)}
                        format="number"
                      />
                    )}
                    {(project?.source_type === 'meta_ads' || Boolean(distributionImpressionsColumnKey)) && (
                      <BigNumberCard
                        label="Impressoes"
                        value={project?.source_type === 'meta_ads' ? (metaDistributionData?.totalImpressions || 0) : (sheetDistributionData?.totalImpressions || 0)}
                        format="number"
                      />
                    )}
                    {(project?.source_type === 'meta_ads' || Boolean(distributionFrequencyColumnKey)) && (
                      <BigNumberCard
                        label="Frequencia"
                        value={project?.source_type === 'meta_ads' ? (metaDistributionData?.frequency || 0) : (sheetDistributionData?.frequency || 0)}
                        format="percentage"
                      />
                    )}
                    {(project?.source_type === 'meta_ads' || Boolean(distributionLinkClicksColumnKey)) && (
                      <BigNumberCard
                        label="Cliques no Link"
                        value={project?.source_type === 'meta_ads' ? (metaDistributionData?.clicks || 0) : (sheetDistributionData?.totalLinkClicks || 0)}
                        format="number"
                      />
                    )}
                    {(project?.source_type === 'meta_ads' || Boolean(distributionCpcColumnKey)) && (
                      <BigNumberCard
                        label="CPC"
                        value={project?.source_type === 'meta_ads' ? (metaDistributionData?.cpc || 0) : (sheetDistributionData?.cpc || 0)}
                        format="currency"
                      />
                    )}
                    {(project?.source_type === 'meta_ads' || Boolean(distributionCtrColumnKey)) && (
                      <BigNumberCard
                        label="CTR"
                        value={project?.source_type === 'meta_ads' ? (metaDistributionData?.ctr || 0) : (sheetDistributionData?.ctr || 0)}
                        format="percentage"
                      />
                    )}
                    {Boolean(distributionLandingPageViewColumnKey) && (
                      <BigNumberCard
                        label="Visualizações da Página"
                        value={sheetDistributionData?.landingPageViews || 0}
                        format="number"
                      />
                    )}
                    {Boolean(distributionCheckoutColumnKey) && (
                      <BigNumberCard
                        label="Início de Checkout"
                        value={sheetDistributionData?.checkouts || 0}
                        format="number"
                      />
                    )}
                    {Boolean(distributionPurchasesColumnKey) && (
                      <BigNumberCard
                        label="Vendas"
                        value={sheetDistributionData?.purchases || 0}
                        format="number"
                      />
                    )}
                    {Boolean(distributionLeadsColumnKey) && (
                      <BigNumberCard
                        label="Leads"
                        value={sheetDistributionData?.leads || 0}
                        format="number"
                      />
                    )}
                    {Boolean(distributionLeadsColumnKey) && (
                      <BigNumberCard
                        label="Custo por Lead"
                        value={sheetDistributionData?.costPerLead || 0}
                        format="currency"
                      />
                    )}
                    {(project?.source_type === 'meta_ads' || Boolean(distributionFollowersColumnKey)) && (
                      <BigNumberCard
                        label="Seguidores"
                        value={project?.source_type === 'meta_ads' ? (metaDistributionData?.followers || 0) : (sheetDistributionData?.followersGained || 0)}
                        format="number"
                      />
                    )}
                    {(project?.source_type === 'meta_ads' || Boolean(distributionFollowersColumnKey)) && (
                      <BigNumberCard
                        label="Custo por Seguidor"
                        value={project?.source_type === 'meta_ads' ? (metaDistributionData?.costPerFollower || 0) : (sheetDistributionData?.costPerFollower || 0)}
                        format="currency"
                      />
                    )}
                    {(project?.source_type === 'meta_ads' || Boolean(distributionProfileVisitsColumnKey)) && (
                      <BigNumberCard
                        label="Visitas ao Perfil"
                        value={project?.source_type === 'meta_ads' ? (metaDistributionData?.profileVisits || 0) : (sheetDistributionData?.profileVisits || 0)}
                        format="number"
                      />
                    )}
                  </>
                </div>
                </section>
              )}


              {!isGoogleSheetView && distributionTopCreatives.length > 0 && (
                <section>
                  <h3 className="mb-4 text-lg font-semibold">Melhores Criativos</h3>
                  <div className="rounded-md border bg-card text-card-foreground shadow-sm overflow-hidden">
                    <table className="w-full text-sm">
                      <thead className="bg-muted/50 border-b">
                        <tr>
                          <th className="px-4 py-3 text-left font-medium">Criativo</th>
                          <th className="px-4 py-3 text-left font-medium">Link / Prévia</th>
                          {distributionCreativeColumns.map((metricKey, index) => {
                            const option = distributionCreativeMetricOptions.find((item) => item.key === metricKey);
                            return (
                              <th key={`${metricKey}-${index}`} className="px-4 py-3 text-center font-medium">
                                {isLocked ? (
                                  <span>{option?.label || metricKey}</span>
                                ) : <Select
                                  value={metricKey}
                                  onValueChange={(value) => setDistributionCreativeColumnAtIndex(index, value)}
                                >
                                  <SelectTrigger className="h-8 w-[160px] text-xs mx-auto">
                                    <SelectValue placeholder={option?.label || 'Métrica'} />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {distributionCreativeMetricOptions.map((item) => (
                                      <SelectItem key={item.key} value={item.key}>
                                        {item.label}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>}
                              </th>
                            );
                          })}
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {distributionTopCreatives.map((item) => (
                          <tr key={item.name} className="hover:bg-muted/30">
                            <td className="px-4 py-3 font-medium">{item.name}</td>
                            <td className="px-4 py-3">
                              {item.link ? (
                                <div className="flex items-center gap-2">
                                  {item.thumbnail || getInstagramThumbnailFromLink(item.link) ? (
                                    <a href={item.link} target="_blank" rel="noopener noreferrer" className="shrink-0">
                                      <img
                                        src={item.thumbnail || getInstagramThumbnailFromLink(item.link)}
                                        alt={item.name}
                                        className="h-8 w-8 rounded object-cover border"
                                        loading="lazy"
                                        onError={(event) => {
                                          event.currentTarget.style.display = 'none';
                                          event.currentTarget.parentElement?.querySelector('.fallback-thumb')?.classList.remove('hidden');
                                        }}
                                      />
                                    </a>
                                  ) : (
                                    <div className="h-8 w-8 rounded bg-muted flex items-center justify-center border">
                                      <ImageIcon className="h-4 w-4 text-muted-foreground" />
                                    </div>
                                  )}
                                  <div className="fallback-thumb hidden h-8 w-8 rounded bg-muted items-center justify-center border">
                                    <ImageIcon className="h-4 w-4 text-muted-foreground" />
                                  </div>
                                  <a
                                    href={item.link}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-primary hover:underline"
                                  >
                                    <ExternalLink className="h-3 w-3" />
                                    Ver post
                                  </a>
                                </div>
                              ) : (
                                <span className="text-muted-foreground">Sem link</span>
                              )}
                            </td>
                            {distributionCreativeColumns.map((metricKey, metricIndex) => {
                              const option = distributionCreativeMetricOptions.find((entry) => entry.key === metricKey);
                              const raw = project?.source_type === 'meta_ads'
                                ? getMetaMetricValue(item as Record<string, unknown>, metricKey)
                                : (() => {
                                    if (isCostPerFollowerMetricKey(metricKey, option?.label)) {
                                      return Number(item.costPerFollower || 0);
                                    }
                                    if (isFollowerMetricKey(metricKey, option?.label)) {
                                      return Number(item.followers || 0);
                                    }
                                    switch (metricKey) {
                                      case 'investment':
                                        return Number(item.spend || 0);
                                      case 'reach':
                                        return Number(item.reach || 0);
                                      case 'impressions':
                                        return Number(item.impressions || 0);
                                      case 'frequency':
                                        return Number(item.frequency || 0);
                                      case 'clicks':
                                        return Number(item.clicks || 0);
                                      case 'google_trueview_views':
                                        return distributionGoogleTrueviewColumnKey
                                          ? Number((item.metrics && item.metrics[distributionGoogleTrueviewColumnKey]) || 0)
                                          : 0;
                                      case 'google_cpv': {
                                        const trueviewViews = distributionGoogleTrueviewColumnKey
                                          ? Number((item.metrics && item.metrics[distributionGoogleTrueviewColumnKey]) || 0)
                                          : 0;
                                        if (trueviewViews > 0) return Number(item.spend || 0) / trueviewViews;
                                        if (distributionGoogleCpvColumnKey) {
                                          return Number((item.metrics && item.metrics[distributionGoogleCpvColumnKey]) || 0);
                                        }
                                        return 0;
                                      }
                                      case 'video3s':
                                        return Number(item.video3s || 0);
                                      case 'thruplay':
                                        return Number(item.thruplay || 0);
                                      case 'profile_visits':
                                        return Number(item.profileVisits || 0);
                                      case 'checkout_views':
                                        return Number(item.checkouts || 0);
                                      case 'purchases':
                                        return Number(item.purchases || 0);
                                      case 'ctr':
                                        return Number(item.ctr || 0);
                                      case 'cpc':
                                        return Number(item.cpc || 0);
                                      case 'cpm':
                                        return Number(item.cpm || 0);
                                      case 'revenue':
                                        return Number(item.revenue || 0);
                                      case 'cpa':
                                        return Number(item.cpa || 0);
                                      case 'roas':
                                        return Number(item.roas || 0);
                                      case 'roi': {
                                        const spend = Number(item.spend || 0);
                                        const roas = Number(item.roas || 0);
                                        const revenue = roas > 0 ? roas * spend : 0;
                                        return spend > 0 ? ((revenue - spend) / spend) * 100 : 0;
                                      }
                                      default:
                                        return Number((item.metrics && item.metrics[metricKey]) || 0);
                                    }
                                  })();
                              return (
                                <td key={`${item.name}-${metricKey}-${metricIndex}`} className="px-4 py-3 text-center">
                                  {formatDistributionMetricValue(raw, (option?.format === 'link' ? 'number' : option?.format) || 'number')}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {renderGoogleAdsConnectedCampaignSection()}
            </motion.div>
          </TabsContent>

          {/* Aba Criativos - reaproveita a mesma seção usada dentro da aba principal */}
          {!isGoogleSheetView && (
            <TabsContent value="criativos" className="mt-6">
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.2 }}
                className="space-y-8"
              >
                {project?.source_type !== 'meta_ads' && sheetCreativeData.length === 0 && (
                  <Alert>
                    <AlertCircle className="h-4 w-4" />
                    <AlertTitle>Nenhum dado de criativo encontrado</AlertTitle>
                    <AlertDescription className="space-y-1">
                      <p>
                        A aba <strong>{sheetCriativosName || 'de Criativos'}</strong> foi lida, mas não retornou linhas
                        de criativo utilizáveis. Causas mais comuns:
                      </p>
                      <ul className="list-disc pl-5">
                        <li>A aba só tem o cabeçalho e ainda não tem linhas de dados preenchidas abaixo dele.</li>
                        <li>Nenhuma coluna de nome do anúncio foi reconhecida (esperado algo como "Anúncio", "Ad Name" ou "Nome do Anúncio").</li>
                        <li>O período de datas selecionado no filtro do dashboard não cobre nenhuma linha dessa aba.</li>
                      </ul>
                    </AlertDescription>
                  </Alert>
                )}
                {creativosSummarySection}
                {creativosSection}
              </motion.div>
            </TabsContent>
          )}

          {/* Aba Seguidores - YouTube Analytics */}
          {isGoogleSheetView && (
            <TabsContent value="seguidores" className="mt-6">
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.2 }}
                className="space-y-6"
              >
                {youtubeAnalyticsQuery.isLoading && (
                  <div className="flex items-center justify-center py-16">
                    <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                    <span className="ml-2 text-muted-foreground">Carregando dados do YouTube...</span>
                  </div>
                )}

                {youtubeAnalyticsQuery.data?.youtubeApiNotEnabled && (
                  <Alert variant="destructive">
                    <AlertCircle className="h-4 w-4" />
                    <AlertTitle>YouTube API não habilitada</AlertTitle>
                    <AlertDescription className="space-y-2">
                      <p>A YouTube Data API v3 e/ou YouTube Analytics API não estão habilitadas no projeto do Google Cloud Console.</p>
                      <p className="text-xs">Acesse console.cloud.google.com → APIs e serviços → Biblioteca → habilite "YouTube Data API v3" e "YouTube Analytics API".</p>
                    </AlertDescription>
                  </Alert>
                )}

                {youtubeAnalyticsQuery.data?.requiresYoutubeScope && (
                  <div className="flex flex-col items-center justify-center gap-4 py-16 text-center">
                    <div className="rounded-full bg-red-100 p-4 dark:bg-red-900/20">
                      <Youtube className="h-10 w-10 text-red-600" />
                    </div>
                    <div>
                      <h3 className="text-lg font-semibold">Autorize o YouTube Analytics</h3>
                      <p className="mt-1 text-sm text-muted-foreground max-w-sm mx-auto">
                        Clique em reconectar para autorizar o acesso ao YouTube Analytics. Você voltará para esta página automaticamente.
                      </p>
                    </div>
                    <Button
                      onClick={() => {
                        window.localStorage.setItem('auth_return_to', window.location.href);
                        signInWithGoogle();
                      }}
                      variant="outline"
                      className="gap-2"
                    >
                      <RefreshCw className="h-4 w-4" />
                      Reconectar com YouTube
                    </Button>
                  </div>
                )}

                {youtubeAnalyticsQuery.isError && !youtubeAnalyticsQuery.data?.requiresYoutubeScope && (
                  <Alert variant="destructive">
                    <AlertCircle className="h-4 w-4" />
                    <AlertTitle>Erro ao carregar dados do YouTube</AlertTitle>
                    <AlertDescription>
                      Não foi possível carregar as estatísticas do canal. Tente reconectar sua conta Google.
                    </AlertDescription>
                  </Alert>
                )}

                {youtubeAnalyticsQuery.data && !youtubeAnalyticsQuery.data.requiresYoutubeScope && !youtubeAnalyticsQuery.data.youtubeApiNotEnabled && !youtubeAnalyticsQuery.isError && (() => {
                  const ytData = youtubeAnalyticsQuery.data;
                  const channel = ytData.channel || {};
                  const p28 = ytData.period28Days || {};
                  const topVideos: any[] = ytData.topVideos?.videos || [];
                  const youtubePeriodLabel =
                    dateRange?.from && dateRange?.to
                      ? `${format(dateRange.from, 'd MMM', { locale: ptBR })} - ${format(dateRange.to, 'd MMM yyyy', { locale: ptBR })}`
                      : 'Periodo selecionado';
                  return (
                    <>
                      {/* Hero inscritos */}
                      <div className="rounded-xl border bg-gradient-to-br from-red-50 to-orange-50 dark:from-red-950/20 dark:to-orange-950/20 p-6">
                        <div className="flex items-center gap-2 mb-3">
                          <Youtube className="h-5 w-5 text-red-600 shrink-0" />
                          <span className="text-sm font-medium text-muted-foreground truncate">
                            {channel.title || 'Canal YouTube'}
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground mb-1">Inscritos atuais</p>
                        <span className="text-4xl font-bold tracking-tight">
                          {channel.hiddenSubscriberCount
                            ? '—'
                            : channel.subscribers === null
                              ? '—'
                              : new Intl.NumberFormat('pt-BR').format(channel.subscribers ?? 0)}
                        </span>
                        {channel.hiddenSubscriberCount && (
                          <p className="text-xs text-muted-foreground mt-1">Contagem oculta nas configurações do canal</p>
                        )}
                        {(p28.netSubscribers || 0) !== 0 && (
                          <div className="mt-3 flex items-center gap-1.5">
                            <TrendingUp className={`h-4 w-4 ${p28.netSubscribers > 0 ? 'text-emerald-600' : 'text-red-500'}`} />
                            <span className={`text-sm font-medium ${p28.netSubscribers > 0 ? 'text-emerald-600' : 'text-red-500'}`}>
                              {p28.netSubscribers > 0 ? '+' : ''}{new Intl.NumberFormat('pt-BR').format(p28.netSubscribers)} nos últimos 28 dias
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Resumo do periodo selecionado */}
                      <section>
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-sm font-medium text-muted-foreground">Resumo · {youtubePeriodLabel}</h3>
                          {ytData.analyticsScopeMissing && (
                            <span className="text-xs text-muted-foreground">
                              Analytics do canal nao autorizado para este usuario
                            </span>
                          )}
                        </div>
                        <div className="grid gap-4 sm:grid-cols-2">
                          <BigNumberCard
                            label="Visualizações"
                            value={p28.views || 0}
                            format="number"
                            subtitle={youtubePeriodLabel}
                            delay={0.1}
                          />
                          <BigNumberCard
                            label="Tempo de Exibição (horas)"
                            value={p28.watchTimeHours || 0}
                            format="number"
                            subtitle={youtubePeriodLabel}
                            delay={0.2}
                          />
                        </div>
                      </section>

                      {/* Top vídeos */}
                      {topVideos.length > 0 && (
                        <section>
                          <h3 className="text-sm font-medium text-muted-foreground mb-3">
                            Conteúdo Principal · Últimos 7 dias · Visualizações
                          </h3>
                          <div className="rounded-lg border overflow-hidden">
                            <table className="w-full">
                              <tbody>
                                {topVideos.map((video, i) => (
                                  <tr
                                    key={video.videoId}
                                    className={`flex items-center gap-3 px-4 py-3 ${i % 2 !== 0 ? 'bg-muted/30' : ''}`}
                                  >
                                    <td className="shrink-0">
                                      <img
                                        src={video.thumbnailUrl}
                                        alt={video.title}
                                        className="h-12 w-20 rounded object-cover bg-muted"
                                        onError={(e) => {
                                          (e.target as HTMLImageElement).src = `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg`;
                                        }}
                                      />
                                    </td>
                                    <td className="flex-1 min-w-0">
                                      <p className="text-sm font-medium truncate">{video.title}</p>
                                      <p className="text-xs text-muted-foreground mt-0.5">youtube.com/watch?v={video.videoId}</p>
                                    </td>
                                    <td className="shrink-0 text-sm font-semibold tabular-nums text-right">
                                      {new Intl.NumberFormat('pt-BR', { notation: 'compact', compactDisplay: 'short' }).format(video.views)}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </section>
                      )}
                    </>
                  );
                })()}
              </motion.div>
            </TabsContent>
          )}
        </AnimatePresence>
      </Tabs>

      {/* Footer */}
      <footer className="mt-12 border-t pt-6">
        <p className="text-center text-sm text-muted-foreground">
          Última atualização: {new Date().toLocaleTimeString('pt-BR')} • Dados sincronizados com {project?.source_type === 'meta_ads' ? 'Meta Ads' : 'Google Sheets'}
        </p>
      </footer>
    </div>
  );
}

