import * as React from 'react';
import { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, ChevronRight, FileSpreadsheet, Share2, Eye, Database, Link2, Facebook, Webhook, EyeOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Header } from '@/components/layout/Header';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { SheetSelector } from '@/components/sheets/SheetSelector';
import { SheetTabSelector } from '@/components/sheets/SheetTabSelector';
import { ShareManager } from '@/components/config/ShareManager';
import { AccessLogsPanel } from '@/components/dashboard/AccessLogsPanel';
import { WebhookPanel } from '@/components/config/WebhookPanel';

interface Project {
  id: string;
  name: string;
  description: string | null;
  spreadsheet_id: string | null;
  spreadsheet_name: string | null;
  sheet_name: string | null;
  sheet_names: string[] | null;
  status: string;
  source_type: 'sheet' | 'meta_ads' | null;
  source_config: any;
}

type SourceType = 'sheet' | 'meta_ads' | null;

interface GoogleAdsCustomerOption {
  id: string;
  name: string;
  currencyCode?: string | null;
  timeZone?: string | null;
  loginCustomerId?: string | null;
}

const allSteps = [
  { id: 1, name: 'Fonte', icon: Database, description: 'Escolha a origem dos dados' },
  { id: 2, name: 'Conexão', icon: Link2, description: 'Conecte sua conta ou planilha' },
  { id: 5, name: 'Integrações', icon: Webhook, description: 'Webhooks e integrações de pagamento' },
  { id: 4, name: 'Publicar', icon: Share2, description: 'Compartilhe seu dashboard' },
];

const getStepsBySource = (sourceType: SourceType) => {
  if (sourceType === 'meta_ads') return allSteps.filter((step) => [1, 2, 5, 4].includes(step.id));
  if (sourceType === 'sheet') return allSteps.filter((step) => [1, 2, 4].includes(step.id));
  return allSteps.filter((step) => step.id === 1);
};

export default function ProjectConfig() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { toast } = useToast();
  const [project, setProject] = useState<Project | null>(null);
  const [loading, setLoading] = useState(true);
  const [currentStep, setCurrentStep] = useState(1);
  const [sheetSelectorOpen, setSheetSelectorOpen] = useState(false);
  const [adAccounts, setAdAccounts] = useState<any[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(false);
  const [metaConnected, setMetaConnected] = useState<boolean | null>(null);
  const [adAccountSearch, setAdAccountSearch] = useState('');
  const [metaCheckStartedAt, setMetaCheckStartedAt] = useState<number | null>(null);
  const [googleAdsConnected, setGoogleAdsConnected] = useState(false);
  const [googleAdsConnecting, setGoogleAdsConnecting] = useState(false);
  const [googleAdsValidating, setGoogleAdsValidating] = useState(false);
  const [googleAdsListing, setGoogleAdsListing] = useState(false);
  const [googleAdsCustomers, setGoogleAdsCustomers] = useState<GoogleAdsCustomerOption[]>([]);
  const [googleAdsValidation, setGoogleAdsValidation] = useState<GoogleAdsCustomerOption | null>(null);

  const flowSteps = useMemo(() => getStepsBySource(project?.source_type ?? null), [project?.source_type]);
  const currentStepMeta = useMemo(
    () => flowSteps.find((step) => step.id === currentStep) || flowSteps[0] || allSteps[0],
    [flowSteps, currentStep]
  );

  const fetchAdAccounts = async ({ silent }: { silent?: boolean } = {}) => {
    setLoadingAccounts(true);
    setMetaCheckStartedAt(Date.now());
    try {
      const { data, error } = await supabase.functions.invoke('meta-api?action=ad-accounts');
      if (error) throw error;
      setMetaConnected(true);
      setAdAccounts(data?.accounts || []);
      setAdAccountSearch('');
    } catch (e: any) {
      const message = e?.message || 'Erro ao listar contas de anúncios';
      setMetaConnected(false);
      setAdAccounts([]);
      if (!silent && !message.toLowerCase().includes('meta account not connected')) {
        toast({ title: 'Erro ao listar contas', description: message, variant: 'destructive' });
      }
    } finally {
      setLoadingAccounts(false);
    }
  };

  useEffect(() => {
    if (id) {
      fetchProject();
    }
  }, [id]);

  useEffect(() => {
    if (!project) return;
    const requestedStep = Number(searchParams.get('step'));
    if (!Number.isFinite(requestedStep)) return;
    if (!flowSteps.some((step) => step.id === requestedStep)) return;
    if (requestedStep !== currentStep) {
      setCurrentStep(requestedStep);
    }
  }, [project, searchParams, flowSteps, currentStep]);

  useEffect(() => {
    if (currentStep === 2 && project?.source_type === 'meta_ads' && !project.source_config?.ad_account_id) {
      setMetaConnected(null);
      fetchAdAccounts({ silent: true });
    }
  }, [currentStep, project?.source_type, project?.source_config?.ad_account_id]);

  const loadGoogleAdsConnection = async () => {
    if (!project?.id) return;

    const { data, error } = await supabase
      .from('project_google_ads_connections')
      .select('customer_id, login_customer_id, customer_name, currency_code, time_zone, last_validated_at')
      .eq('project_id', project.id)
      .maybeSingle();

    if (error) {
      toast({
        title: 'Erro ao carregar Google Ads',
        description: error.message,
        variant: 'destructive',
      });
      return;
    }

    if (!data) {
      setGoogleAdsConnected(false);
      setGoogleAdsValidation(null);
      setGoogleAdsCustomers([]);
      return;
    }

    setGoogleAdsConnected(true);
    setGoogleAdsValidation(
      data.customer_id
        ? {
            id: data.customer_id,
            name: data.customer_name || data.customer_id,
            currencyCode: data.currency_code,
            timeZone: data.time_zone,
            loginCustomerId: data.login_customer_id,
          }
        : null,
    );
  };

  useEffect(() => {
    void loadGoogleAdsConnection();
  }, [project?.id, project?.source_type, toast]);

  const renderGoogleAdsConnectionCard = (description: string) => (
    <Card>
      <CardHeader>
        <CardTitle>Google Ads</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void connectGoogleAds()} disabled={googleAdsConnecting || googleAdsValidating || googleAdsListing}>
            {googleAdsConnecting ? 'Conectando...' : googleAdsConnected ? 'Reconectar Google Ads' : 'Conectar Google Ads'}
          </Button>
          <Button onClick={() => void validateGoogleAdsConnection()} disabled={!googleAdsConnected || googleAdsValidating || googleAdsListing}>
            {googleAdsValidating ? 'Validando...' : 'Validar conexao'}
          </Button>
          <Button variant="outline" onClick={() => void listGoogleAdsCustomers()} disabled={!googleAdsConnected || googleAdsValidating || googleAdsListing}>
            {googleAdsListing ? 'Listando...' : 'Listar contas acessiveis'}
          </Button>
        </div>

        {googleAdsConnected ? (
          <div className="rounded-lg border bg-muted/40 p-4">
            <p className="font-medium">Conexao Google Ads ativa</p>
            <p className="text-sm text-muted-foreground">
              Liste as contas acessiveis e selecione qual cliente Google Ads alimenta este dashboard.
            </p>
          </div>
        ) : (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
            <p className="font-medium text-amber-800">Google Ads nao conectado</p>
            <p className="text-sm text-amber-700">
              Clique em conectar para autorizar a conta Google que tem acesso ao Google Ads.
            </p>
          </div>
        )}

        {googleAdsValidation && (
          <div className="rounded-lg border border-green-200 bg-green-50 p-4">
            <p className="font-medium text-green-800">{googleAdsValidation.name}</p>
            <p className="text-sm text-green-700">
              ID: {googleAdsValidation.id}
              {googleAdsValidation.currencyCode ? ` • ${googleAdsValidation.currencyCode}` : ''}
              {googleAdsValidation.timeZone ? ` • ${googleAdsValidation.timeZone}` : ''}
            </p>
          </div>
        )}

        {googleAdsCustomers.length > 0 && (
          <div className="space-y-3">
            <div>
              <h4 className="font-medium">Contas acessiveis</h4>
              <p className="text-sm text-muted-foreground">
                Clique em uma conta para vincular o customer_id ao projeto.
              </p>
            </div>
            <div className="grid gap-3">
              {googleAdsCustomers.map((customer) => {
                const isSelected = googleAdsValidation?.id === customer.id;
                return (
                  <Card
                    key={customer.id}
                    className={`cursor-pointer transition-colors hover:border-primary ${isSelected ? 'border-primary bg-primary/5' : ''}`}
                    onClick={() => void saveGoogleAdsCustomerSelection(customer)}
                  >
                    <CardContent className="p-4 flex justify-between items-center">
                      <div>
                        <p className="font-medium">{customer.name}</p>
                        <p className="text-xs text-muted-foreground">
                          ID: {customer.id}
                          {customer.currencyCode ? ` • ${customer.currencyCode}` : ''}
                          {customer.timeZone ? ` • ${customer.timeZone}` : ''}
                        </p>
                      </div>
                      <ChevronRight className="h-4 w-4 text-muted-foreground" />
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );

  useEffect(() => {
    if (metaConnected !== null) return;
    if (!metaCheckStartedAt) return;

    const id = window.setTimeout(() => {
      // If we are still "checking" after a while, surface a retry path instead of hanging forever.
      setMetaConnected(false);
    }, 15000);

    return () => window.clearTimeout(id);
  }, [metaConnected, metaCheckStartedAt]);

  const getInitialStepForProject = (projectData: Project) => {
    const forcedStep = Number(searchParams.get('step'));
    const availableSteps = getStepsBySource(projectData.source_type ?? null);
    const availableIds = availableSteps.map((step) => step.id);

    if (Number.isFinite(forcedStep) && availableIds.includes(forcedStep)) {
      return forcedStep;
    }

    if (!projectData.source_type) return 1;
    return 2;
  };

  const fetchProject = async () => {
    try {
      const { data, error } = await supabase
        .from('projects')
        .select('*')
        .eq('id', id)
        .single();

      if (error) throw error;

      // Parse sheet_names from JSONB and ensure all fields are present
      const projectData: Project = {
        id: data.id,
        name: data.name,
        description: data.description,
        spreadsheet_id: data.spreadsheet_id,
        spreadsheet_name: data.spreadsheet_name,
        sheet_name: data.sheet_name,
        sheet_names: Array.isArray(data.sheet_names) ? data.sheet_names as string[] : [],
        status: data.status || 'draft',
        source_type: (data.source_type as 'sheet' | 'meta_ads' | null) || null,
        source_config: data.source_config || {},
      };
      setProject(projectData);

      setCurrentStep(getInitialStepForProject(projectData));
    } catch (error: any) {
      toast({
        title: 'Erro ao carregar projeto',
        description: error.message,
        variant: 'destructive',
      });
      navigate('/app/projects');
    } finally {
      setLoading(false);
    }
  };

  const handleSpreadsheetSelect = async (spreadsheet: { id: string; name: string }) => {
    if (!project) return;

    try {
      const { error } = await supabase
        .from('projects')
        .update({
          spreadsheet_id: spreadsheet.id,
          spreadsheet_name: spreadsheet.name,
          sheet_name: null,
          sheet_names: [],
          source_config: {
            ...(project.source_config || {}),
            sheet_perpetua: null,
            sheet_distribuicao: null,
            sheet_consideracao: null,
            sheet_criativos: null,
            sheet_perpetuo_sos: null,
          },
        })
        .eq('id', project.id);

      if (error) throw error;

      setProject({
        ...project,
        spreadsheet_id: spreadsheet.id,
        spreadsheet_name: spreadsheet.name,
        sheet_name: null,
        sheet_names: [],
        source_config: {
          ...(project.source_config || {}),
          sheet_perpetua: null,
          sheet_distribuicao: null,
          sheet_consideracao: null,
          sheet_criativos: null,
          sheet_perpetuo_sos: null,
        },
      });
      setSheetSelectorOpen(false);
      setCurrentStep(2);

      toast({
        title: 'Planilha conectada!',
        description: `${spreadsheet.name} foi vinculada ao projeto.`,
      });
    } catch (error: any) {
      toast({
        title: 'Erro ao salvar planilha',
        description: error.message,
        variant: 'destructive',
      });
    }
  };

  const handleSourceSelect = async (type: 'sheet' | 'meta_ads') => {
    if (!project) return;
    try {
      const { error } = await supabase
        .from('projects')
        .update({ source_type: type })
        .eq('id', project.id);

      if (error) throw error;

      setProject({ ...project, source_type: type });
      setCurrentStep(2);
    } catch (error: any) {
      toast({
        title: 'Erro ao salvar fonte',
        description: error.message,
        variant: 'destructive',
      });
    }
  };

  const handleTabsSelect = async ({
    perpetua,
    distribuicao,
    consideracao,
    criativos,
    perpetuoSos,
    labelPerpetua,
    labelDistribuicao,
    labelConsideracao,
    labelCriativos,
    labelPerpetuoSos,
    hiddenTabs,
  }: {
    perpetua: string;
    distribuicao: string;
    consideracao: string;
    criativos: string;
    perpetuoSos?: string;
    labelPerpetua?: string;
    labelDistribuicao?: string;
    labelConsideracao?: string;
    labelCriativos?: string;
    labelPerpetuoSos?: string;
    hiddenTabs?: string[];
  }) => {
    if (!project) return;
    try {
      // Abas ocultadas ou sem seleção não entram na lista de abas selecionadas
      const hidden = hiddenTabs || [];
      const sheetNames = Array.from(
        new Set(
          [
            hidden.includes('perpetua') ? '' : perpetua,
            hidden.includes('descoberta') ? '' : distribuicao,
            hidden.includes('consideracao') ? '' : consideracao,
            hidden.includes('criativos') ? '' : criativos,
            hidden.includes('perpetuo_sos') ? '' : perpetuoSos,
          ].filter(Boolean),
        ),
      ) as string[];
      const nextSourceConfig = {
        ...(project.source_config || {}),
        sheet_perpetua: perpetua,
        sheet_distribuicao: distribuicao,
        sheet_consideracao: consideracao,
        sheet_criativos: criativos,
        sheet_perpetuo_sos: perpetuoSos || null,
        label_perpetua: labelPerpetua || null,
        label_distribuicao: labelDistribuicao || null,
        label_consideracao: labelConsideracao || null,
        label_criativos: labelCriativos || null,
        label_perpetuo_sos: labelPerpetuoSos || null,
        hidden_tabs: hiddenTabs || [],
      };
      const { error } = await supabase
        .from('projects')
        .update({
          sheet_name: sheetNames[0] || perpetua || null,
          sheet_names: sheetNames,
          source_config: nextSourceConfig,
        })
        .eq('id', project.id);

      if (error) throw error;

      setProject({
        ...project,
        sheet_name: sheetNames[0] || perpetua || null,
        sheet_names: sheetNames,
        source_config: nextSourceConfig,
      });
      setCurrentStep(2);

      toast({
        title: 'Abas selecionadas!',
        description: 'Perpétuo, Descoberta, Consideracao e Criativos configuradas com sucesso.',
      });
    } catch (error: any) {
      toast({
        title: 'Erro ao salvar abas',
        description: error.message,
        variant: 'destructive',
      });
    }
  };

  // Alterna a visibilidade de uma aba no preview (Meta Ads) e salva em source_config.hidden_tabs
  const toggleHiddenTab = async (key: string) => {
    if (!project) return;
    try {
      const current: string[] = Array.isArray(project.source_config?.hidden_tabs) ? project.source_config.hidden_tabs : [];
      const hidden = current.includes(key) ? current.filter((k) => k !== key) : [...current, key];
      const nextSourceConfig = { ...(project.source_config || {}), hidden_tabs: hidden };
      const { error } = await supabase.from('projects').update({ source_config: nextSourceConfig }).eq('id', project.id);
      if (error) throw error;
      setProject({ ...project, source_config: nextSourceConfig });
    } catch (error: any) {
      toast({ title: 'Erro ao salvar visibilidade', description: error.message, variant: 'destructive' });
    }
  };

  const syncGoogleAdsProjectConfig = async (customer: GoogleAdsCustomerOption) => {
    if (!project) return;

    const nextSourceConfig = {
      ...(project.source_config || {}),
      google_ads_customer_id: customer.id,
      google_ads_customer_name: customer.name,
      google_ads_login_customer_id: customer.loginCustomerId || null,
    };

    const { error } = await supabase
      .from('projects')
      .update({ source_config: nextSourceConfig })
      .eq('id', project.id);

    if (!error) {
      setProject({ ...project, source_config: nextSourceConfig });
    }
  };

  const saveGoogleAdsCustomerSelection = async (customer: GoogleAdsCustomerOption) => {
    if (!project?.id) return;

    try {
      const { error } = await supabase
        .from('project_google_ads_connections')
        .update({
          customer_id: customer.id,
          login_customer_id: customer.loginCustomerId || null,
          customer_name: customer.name,
          currency_code: customer.currencyCode || null,
          time_zone: customer.timeZone || null,
          last_validated_at: new Date().toISOString(),
        })
        .eq('project_id', project.id);

      if (error) throw error;

      setGoogleAdsValidation(customer);
      await syncGoogleAdsProjectConfig(customer);

      toast({
        title: 'Conta Google Ads selecionada',
        description: `${customer.name} vinculada ao projeto.`,
      });
    } catch (error: any) {
      toast({
        title: 'Erro ao salvar conta Google Ads',
        description: error.message,
        variant: 'destructive',
      });
    }
  };

  const connectGoogleAds = async () => {
    if (!project?.id) return;

    setGoogleAdsConnecting(true);
    try {
      const returnTo = `/app/projects/${project.id}/config?step=2`;
      const { data, error } = await supabase.functions.invoke('google-ads-api?action=authorize', {
        body: { projectId: project.id, returnTo },
      });

      if (error) throw error;
      if (!data?.url) throw new Error('URL de autorizacao do Google Ads nao retornada.');

      window.location.href = data.url;
    } catch (error: any) {
      toast({
        title: 'Erro ao conectar Google Ads',
        description: error.message,
        variant: 'destructive',
      });
      setGoogleAdsConnecting(false);
    }
  };

  const validateGoogleAdsConnection = async () => {
    if (!project?.id || !googleAdsConnected) return;

    setGoogleAdsValidating(true);
    try {
      const { data, error } = await supabase.functions.invoke('google-ads-api?action=validate-connection', {
        body: { projectId: project.id },
      });

      if (error) throw error;

      const customer = data?.customer as GoogleAdsCustomerOption;
      setGoogleAdsValidation(customer);
      await syncGoogleAdsProjectConfig(customer);

      toast({
        title: 'Google Ads validado',
        description: `${customer.name} conectado com sucesso.`,
      });
    } catch (error: any) {
      toast({
        title: 'Erro ao validar Google Ads',
        description: error.message,
        variant: 'destructive',
      });
    } finally {
      setGoogleAdsValidating(false);
    }
  };

  const listGoogleAdsCustomers = async () => {
    if (!project?.id || !googleAdsConnected) return;

    setGoogleAdsListing(true);
    try {
      const { data, error } = await supabase.functions.invoke('google-ads-api?action=list-accessible-customers', {
        body: { projectId: project.id },
      });

      if (error) throw error;

      const customers = Array.isArray(data?.customers) ? data.customers as GoogleAdsCustomerOption[] : [];
      setGoogleAdsCustomers(customers);

      toast({
        title: 'Contas carregadas',
        description: customers.length > 0
          ? `${customers.length} conta(s) Google Ads encontradas.`
          : 'Nenhuma conta acessível foi encontrada com essas credenciais.',
      });
    } catch (error: any) {
      toast({
        title: 'Erro ao listar contas Google Ads',
        description: error.message,
        variant: 'destructive',
      });
    } finally {
      setGoogleAdsListing(false);
    }
  };

  const renderStepContent = () => {
    switch (currentStep) {
      case 1:
        return (
          <div className="space-y-6">
            <h3 className="text-lg font-medium">De onde vêm seus dados?</h3>
            <div className="grid gap-4 md:grid-cols-2">
              <Card
                className={`cursor-pointer transition-all hover:border-primary ${project?.source_type === 'sheet' ? 'border-primary bg-primary/5' : ''}`}
                onClick={() => handleSourceSelect('sheet')}
              >
                <CardContent className="flex flex-col items-center justify-center p-6 text-center">
                  <div className="mb-4 rounded-full bg-green-100 p-3 dark:bg-green-900/20">
                    <FileSpreadsheet className="h-8 w-8 text-green-600 dark:text-green-400" />
                  </div>
                  <h4 className="font-semibold">Planilha Google</h4>
                  <p className="text-sm text-muted-foreground mt-2">
                    Conecte uma planilha do seu Google Drive. Ideal para dados manuais ou exportados.
                  </p>
                </CardContent>
              </Card>

              <Card
                className={`cursor-pointer transition-all hover:border-primary ${project?.source_type === 'meta_ads' ? 'border-primary bg-primary/5' : ''}`}
                onClick={() => handleSourceSelect('meta_ads')}
              >
                <CardContent className="flex flex-col items-center justify-center p-6 text-center">
                  <div className="mb-4 rounded-full bg-blue-100 p-3 dark:bg-blue-900/20">
                    <Facebook className="h-8 w-8 text-blue-600 dark:text-blue-400" />
                  </div>
                  <h4 className="font-semibold">Meta Ads</h4>
                  <p className="text-sm text-muted-foreground mt-2">
                    Conexão nativa com Facebook e Instagram Ads. Dados atualizados automaticamente.
                  </p>
                </CardContent>
              </Card>
            </div>
          </div>
        );
      case 2:
        if (project?.source_type === 'meta_ads') {
          return (
            <div className="space-y-8">
              <Card>
                <CardHeader>
                  <CardTitle>Meta Ads</CardTitle>
                  <CardDescription>
                    Conecte sua conta da Meta e escolha qual conta de anúncios alimenta este dashboard.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {metaConnected === false ? (
                    <div className="rounded-lg border-2 border-dashed p-8 text-center">
                      <Facebook className="mx-auto h-12 w-12 text-muted-foreground mb-4" />
                      <h3 className="text-lg font-semibold mb-2">Conectar Meta Ads</h3>
                      <p className="text-muted-foreground mb-4">
                        Conecte sua conta do Facebook para listar suas contas de anúncios.
                      </p>
                      <Button
                        size="lg"
                        className="gap-2 bg-blue-600 hover:bg-blue-700 text-white"
                        onClick={async () => {
                          try {
                            const returnTo = `/app/projects/${project.id}/config`;
                            const { data: resData, error: resError } = await supabase.functions.invoke(
                              `meta-auth?action=authorize&return_to=${encodeURIComponent(returnTo)}`,
                            );

                            if (resError) throw resError;
                            if (resData?.url) {
                              window.location.href = resData.url;
                            }
                          } catch (e: any) {
                            toast({ title: 'Erro na conexão', description: e.message, variant: 'destructive' });
                          }
                        }}
                      >
                        <Facebook className="h-5 w-5" />
                        Conectar Conta
                      </Button>
                    </div>
                  ) : metaConnected !== true ? (
                    <div className="rounded-lg border p-6 text-center text-muted-foreground">
                      <p className="mb-3">Verificando conexão com a Meta...</p>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => fetchAdAccounts()}
                        disabled={loadingAccounts}
                      >
                        {loadingAccounts ? 'Carregando...' : 'Tentar novamente'}
                      </Button>
                    </div>
                  ) : !project.source_config?.ad_account_id ? (
                    <div className="space-y-4">
                      <div className="flex justify-between items-center">
                        <h3 className="text-lg font-medium">Selecione uma conta de anúncios</h3>
                        <Button variant="outline" onClick={() => fetchAdAccounts()}>
                          Atualizar Lista
                        </Button>
                      </div>

                      <Input
                        value={adAccountSearch}
                        onChange={(e) => setAdAccountSearch(e.target.value)}
                        placeholder="Buscar conta pelo nome..."
                      />

                      {loadingAccounts ? (
                        <div className="space-y-2">
                          {[1, 2, 3].map((i) => <div key={i} className="h-16 bg-muted rounded-lg animate-pulse" />)}
                        </div>
                      ) : (
                        <div className="grid gap-4">
                          {adAccounts.filter((acc) => {
                            if (!adAccountSearch.trim()) return true;
                            return String(acc?.name || '').toLowerCase().includes(adAccountSearch.trim().toLowerCase());
                          }).length === 0 && (
                            <div className="text-center py-8 text-muted-foreground">
                              Nenhuma conta encontrada. Clique em "Atualizar Lista" ou verifique suas permissões no Facebook.
                            </div>
                          )}
                          {adAccounts
                            .filter((acc) => {
                              if (!adAccountSearch.trim()) return true;
                              return String(acc?.name || '').toLowerCase().includes(adAccountSearch.trim().toLowerCase());
                            })
                            .map((acc) => (
                              <Card
                                key={acc.id}
                                className="cursor-pointer hover:border-primary transition-colors"
                                onClick={async () => {
                                  try {
                                    const { error } = await supabase
                                      .from('projects')
                                      .update({
                                        source_config: { ...project.source_config, ad_account_id: acc.id, ad_account_name: acc.name },
                                      })
                                      .eq('id', project.id);

                                    if (error) throw error;
                                    setProject({ ...project, source_config: { ...project.source_config, ad_account_id: acc.id, ad_account_name: acc.name } });
                                  } catch (e: any) {
                                    toast({ title: 'Erro ao selecionar conta', description: e.message, variant: 'destructive' });
                                  }
                                }}
                              >
                                <CardContent className="p-4 flex justify-between items-center">
                                  <div>
                                    <p className="font-medium">{acc.name}</p>
                                    <p className="text-xs text-muted-foreground">ID: {acc.id} • {acc.currency}</p>
                                  </div>
                                  <ChevronRight className="h-4 w-4 text-muted-foreground" />
                                </CardContent>
                              </Card>
                            ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="rounded-lg border p-4 bg-blue-50 border-blue-200 flex justify-between items-center">
                      <div>
                        <p className="font-medium text-blue-800">Conta Conectada: {project.source_config.ad_account_name}</p>
                        <p className="text-sm text-blue-600">ID: {project.source_config.ad_account_id}</p>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        className="bg-white text-blue-700 border-blue-300 hover:bg-blue-100 hover:text-blue-800"
                        onClick={async () => {
                          try {
                            const nextConfig = { ...project.source_config, ad_account_id: null, ad_account_name: null };
                            const { error } = await supabase
                              .from('projects')
                              .update({ source_config: nextConfig })
                              .eq('id', project.id);

                            if (error) throw error;
                            setProject({ ...project, source_config: nextConfig });
                            fetchAdAccounts({ silent: true });
                          } catch (e: any) {
                            toast({ title: 'Erro ao alterar conta', description: e.message, variant: 'destructive' });
                          }
                        }}
                      >
                        Alterar
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Abas do preview</CardTitle>
                  <CardDescription>Escolha quais abas aparecem no preview e no link público.</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-wrap gap-2">
                  {[
                    ['perpetua', 'Perpétuo'],
                    ['descoberta', 'Descoberta'],
                    ['consideracao', 'Consideração'],
                    ['criativos', 'Criativos'],
                  ].map(([key, label]) => {
                    const isHidden = (project.source_config?.hidden_tabs || []).includes(key);
                    return (
                      <Button key={key} type="button" size="sm" variant={isHidden ? 'secondary' : 'outline'} className="gap-1.5" onClick={() => toggleHiddenTab(key)}>
                        {isHidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        {label}: {isHidden ? 'Oculta' : 'Ocultar'}
                      </Button>
                    );
                  })}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Google Ads</CardTitle>
                  <CardDescription>
                    Conecte uma conta Google Ads para somar as metricas do Google ao preview deste dashboard.
                  </CardDescription>
                  <CardDescription className="hidden">
                    Conexão segura por projeto. As credenciais globais ficam nas secrets do backend e o refresh token deve ser salvo direto no banco, nunca no navegador.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="hidden rounded-lg border bg-muted/40 p-4 space-y-2">
                    <p className="font-medium">Configuração segura</p>
                    <p className="text-sm text-muted-foreground">
                      `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` e `GOOGLE_DEVELOPER_TOKEN` devem ser definidos nas secrets da Edge Function.
                    </p>
                    <p className="text-sm text-muted-foreground">
                      O `refresh_token` da conta deve ser inserido direto na tabela `project_google_ads_connections` pelo terminal/SQL.
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button onClick={() => void connectGoogleAds()} disabled={googleAdsConnecting || googleAdsValidating || googleAdsListing}>
                      {googleAdsConnecting ? 'Conectando...' : googleAdsConnected ? 'Reconectar Google Ads' : 'Conectar Google Ads'}
                    </Button>
                    <Button onClick={() => void validateGoogleAdsConnection()} disabled={!googleAdsConnected || googleAdsValidating || googleAdsListing}>
                      {googleAdsValidating ? 'Validando...' : 'Validar conexão'}
                    </Button>
                    <Button variant="outline" onClick={() => void listGoogleAdsCustomers()} disabled={!googleAdsConnected || googleAdsValidating || googleAdsListing}>
                      {googleAdsListing ? 'Listando...' : 'Listar contas acessíveis'}
                    </Button>
                  </div>

                  {googleAdsConnected && (
                    <div className="rounded-lg border bg-muted/40 p-4">
                      <p className="font-medium">Conexao Google Ads ativa</p>
                      <p className="text-sm text-muted-foreground">
                        Liste as contas acessiveis e selecione qual cliente Google Ads alimenta este dashboard.
                      </p>
                    </div>
                  )}

                  {googleAdsConnected && (
                    <div className="hidden rounded-lg border bg-muted/40 p-4">
                      <p className="font-medium">Conexão base detectada para este projeto</p>
                      <p className="text-sm text-muted-foreground">
                        O backend encontrou um registro em `project_google_ads_connections` para este dashboard.
                      </p>
                    </div>
                  )}

                  {!googleAdsConnected && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
                      <p className="font-medium text-amber-800">Google Ads nao conectado</p>
                      <p className="text-sm text-amber-700">
                        Clique em conectar para autorizar a conta Google que tem acesso ao Google Ads.
                      </p>
                    </div>
                  )}

                  {!googleAdsConnected && (
                    <div className="hidden rounded-lg border border-amber-200 bg-amber-50 p-4">
                      <p className="font-medium text-amber-800">Conexão não configurada</p>
                      <p className="text-sm text-amber-700">
                        Primeiro salve a conexão pelo terminal/SQL. Depois volte aqui para validar e escolher a conta.
                      </p>
                    </div>
                  )}

                  {googleAdsValidation && (
                    <div className="rounded-lg border border-green-200 bg-green-50 p-4">
                      <p className="font-medium text-green-800">{googleAdsValidation.name}</p>
                      <p className="text-sm text-green-700">
                        ID: {googleAdsValidation.id}
                        {googleAdsValidation.currencyCode ? ` • ${googleAdsValidation.currencyCode}` : ''}
                        {googleAdsValidation.timeZone ? ` • ${googleAdsValidation.timeZone}` : ''}
                      </p>
                    </div>
                  )}

                  {googleAdsCustomers.length > 0 && (
                    <div className="space-y-3">
                      <div>
                        <h4 className="font-medium">Contas acessíveis</h4>
                        <p className="text-sm text-muted-foreground">
                          Clique em uma conta para preencher o customer_id e validar.
                        </p>
                      </div>
                      <div className="grid gap-3">
                        {googleAdsCustomers.map((customer) => (
                          <Card
                            key={customer.id}
                            className="cursor-pointer hover:border-primary transition-colors"
                            onClick={() => void saveGoogleAdsCustomerSelection(customer)}
                          >
                            <CardContent className="p-4 flex justify-between items-center">
                              <div>
                                <p className="font-medium">{customer.name}</p>
                                <p className="text-xs text-muted-foreground">
                                  ID: {customer.id}
                                  {customer.currencyCode ? ` • ${customer.currencyCode}` : ''}
                                  {customer.timeZone ? ` • ${customer.timeZone}` : ''}
                                </p>
                              </div>
                              <ChevronRight className="h-4 w-4 text-muted-foreground" />
                            </CardContent>
                          </Card>
                        ))}
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          );
        }

        // Default to Sheet logic (existing)
        return (
          <div className="space-y-6">
            {!project?.spreadsheet_id ? (
              <div className="rounded-lg border-2 border-dashed p-8 text-center">
                <FileSpreadsheet className="mx-auto h-12 w-12 text-muted-foreground mb-4" />
                <h3 className="text-lg font-semibold mb-2">Conectar Planilha Google</h3>
                <p className="text-muted-foreground mb-4">
                  Selecione uma planilha do seu Google Drive para conectar ao dashboard.
                </p>
                <Button size="lg" className="gap-2" onClick={() => setSheetSelectorOpen(true)}>
                  <FileSpreadsheet className="h-5 w-5" />
                  Selecionar Planilha
                </Button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="rounded-lg border p-4 bg-green-50 dark:bg-green-900/10 border-green-200 dark:border-green-900/30 flex justify-between items-center">
                  <div className="flex items-center gap-3">
                    <FileSpreadsheet className="h-5 w-5 text-green-600 dark:text-green-400" />
                    <div>
                      <p className="font-medium text-sm">{project.spreadsheet_name}</p>
                      <p className="text-xs text-muted-foreground">Planilha conectada</p>
                    </div>
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => setSheetSelectorOpen(true)}>Alterar</Button>
                </div>

                {project.sheet_names && project.sheet_names.length > 0 && (
                  <div className="rounded-lg border p-4 bg-muted/50">
                    <p className="text-sm text-muted-foreground mb-2">Abas selecionadas:</p>
                    <div className="flex flex-wrap gap-2">
                      {project.sheet_names.map((name) => (
                        <Badge key={name} variant="secondary">
                          {name}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}
                <SheetTabSelector
                  spreadsheetId={project.spreadsheet_id}
                  spreadsheetName={project.spreadsheet_name}
                  selectedPerpetua={(project.source_config?.sheet_perpetua !== undefined ? (project.source_config.sheet_perpetua || null) : project.sheet_names?.[0] || null)}
                  selectedDistribuicao={(project.source_config?.sheet_distribuicao !== undefined ? (project.source_config.sheet_distribuicao || null) : project.sheet_names?.[1] || project.sheet_names?.[0] || null)}
                  selectedConsideracao={(project.source_config?.sheet_consideracao !== undefined ? (project.source_config.sheet_consideracao || null) : project.sheet_names?.[2] || project.sheet_names?.[1] || project.sheet_names?.[0] || null)}
                  selectedCriativos={(project.source_config?.sheet_criativos !== undefined ? (project.source_config.sheet_criativos || null) : project.sheet_names?.[3] || project.sheet_names?.[2] || project.sheet_names?.[1] || project.sheet_names?.[0] || null)}
                  selectedPerpetuoSos={project.source_config?.sheet_perpetuo_sos || null}
                  selectedLabelPerpetua={project.source_config?.label_perpetua || null}
                  selectedLabelDistribuicao={project.source_config?.label_distribuicao || null}
                  selectedLabelConsideracao={project.source_config?.label_consideracao || null}
                  selectedLabelCriativos={project.source_config?.label_criativos || null}
                  selectedLabelPerpetuoSos={project.source_config?.label_perpetuo_sos || null}
                  selectedHiddenTabs={project.source_config?.hidden_tabs || null}
                  onSelect={handleTabsSelect}
                  onBack={() => setCurrentStep(1)}
                />
              </div>
            )}
            {renderGoogleAdsConnectionCard('Escolha a conta Google Ads deste projeto para exibir a visualizacao Google do preview pela conexao direta.')}
          </div>
        );
      case 3:
        return null;
      case 5:
        return project?.id ? (
          <WebhookPanel projectId={project.id} />
        ) : null;
      case 4:
        return project?.id ? (
          <div className="space-y-6">
            <ShareManager projectId={project.id} sourceType={project.source_type} />
            <AccessLogsPanel projectId={project.id} />
          </div>
        ) : (
          <div className="rounded-lg border p-6 text-center">
            <Share2 className="mx-auto h-12 w-12 text-muted-foreground mb-4" />
            <h3 className="text-lg font-semibold mb-2">Compartilhar Dashboard</h3>
            <p className="text-muted-foreground">
              Carregando...
            </p>
          </div>
        );
      default:
        return null;
    }
  };

  const handlePublish = async () => {
    if (!project) return;
    try {
      const { error } = await supabase
        .from('projects')
        .update({ status: 'published' })
        .eq('id', project.id);

      if (error) throw error;

      toast({
        title: 'Dashboard Publicado!',
        description: 'Seu dashboard já pode ser compartilhado.',
      });
      navigate('/app/projects');
    } catch (error: any) {
      toast({
        title: 'Erro ao publicar',
        description: error.message,
        variant: 'destructive',
      });
    }
  };

  const getStepIndex = (stepId: number) => flowSteps.findIndex((step) => step.id === stepId);
  const currentFlowIndex = getStepIndex(currentStep);
  const hasPreviousStep = currentFlowIndex > 0;
  const hasNextStep = currentFlowIndex >= 0 && currentFlowIndex < flowSteps.length - 1;

  const goToPreviousStep = () => {
    if (!hasPreviousStep) return;
    setCurrentStep(flowSteps[currentFlowIndex - 1].id);
  };

  const goToNextStep = () => {
    if (!project) return;

    if (project.source_type === 'meta_ads' && currentStep === 2) {
      navigate(`/app/projects/${project.id}/preview`);
      return;
    }

    if (project.source_type === 'sheet' && currentStep === 2) {
      const hasPerpetua = Boolean(project.source_config?.sheet_perpetua);
      const hasDistribuicao = Boolean(project.source_config?.sheet_distribuicao);
      const hasConsideracao = Boolean(project.source_config?.sheet_consideracao);
      const hasCriativos = Boolean(project.source_config?.sheet_criativos);
      if (!hasPerpetua && !hasDistribuicao && !hasConsideracao && !hasCriativos) {
        toast({
          title: 'Selecione as abas primeiro',
          description: 'Defina ao menos uma aba antes de continuar.',
          variant: 'destructive',
        });
        return;
      }
      navigate(`/app/projects/${project.id}/preview`);
      return;
    }

    if (!hasNextStep) return;
    setCurrentStep(flowSteps[currentFlowIndex + 1].id);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background">
        <Header />
        <div className="container py-8">
          <div className="animate-pulse space-y-4">
            <div className="h-8 w-1/3 rounded bg-muted" />
            <div className="h-4 w-1/2 rounded bg-muted" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <Header />

      <main className="container py-8">
        <div className="mb-8">
          <h1 className="text-2xl font-bold tracking-tight">{project?.name}</h1>
          <p className="text-muted-foreground">
            Configure a conexão e visualização do dashboard
          </p>
        </div>

        <div className="grid gap-8 lg:grid-cols-[280px_1fr]">
          {/* Stepper Vertical */}
          <Card className="h-fit">
            <CardHeader className="pb-4">
              <CardTitle className="text-base">Etapas</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <nav className="space-y-1 px-4 pb-4">
                {flowSteps.map((step) => {
                  const stepIndex = getStepIndex(step.id);
                  const isComplete = stepIndex >= 0 && stepIndex < currentFlowIndex;
                  const isCurrent = step.id === currentStep;

                  return (
                    <button
                      key={step.id}
                      onClick={() => setCurrentStep(step.id)}
                      className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors ${isCurrent
                        ? 'bg-primary text-primary-foreground'
                        : isComplete
                          ? 'text-foreground hover:bg-muted'
                          : 'text-muted-foreground hover:bg-muted'
                        }`}
                    >
                      <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 ${isCurrent
                        ? 'border-primary-foreground bg-primary-foreground text-primary'
                        : isComplete
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-current'
                        }`}>
                        {isComplete && !isCurrent ? (
                          <Check className="h-4 w-4" />
                        ) : (
                          <span className="text-sm font-medium">{step.id}</span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium">{step.name}</p>
                        <p className={`text-xs truncate ${isCurrent ? 'text-primary-foreground/80' : 'text-muted-foreground'}`}>
                          {step.description}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </nav>
            </CardContent>
          </Card>

          {/* Step Content */}
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <div className="flex items-center gap-3">
                  <currentStepMeta.icon className="h-6 w-6 text-primary" />
                  <div>
                    <CardTitle>{currentStepMeta.name}</CardTitle>
                    <CardDescription>{currentStepMeta.description}</CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <AnimatePresence mode="wait">
                  <motion.div
                    key={currentStep}
                    initial={{ opacity: 0, x: 20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -20 }}
                    transition={{ duration: 0.2 }}
                  >
                    {renderStepContent()}
                  </motion.div>
                </AnimatePresence>
              </CardContent>
            </Card>

            {/* Navigation */}
            <div className="flex items-center justify-between">
              <Button
                variant="outline"
                onClick={goToPreviousStep}
                disabled={!hasPreviousStep}
              >
                Anterior
              </Button>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  onClick={() => {
                    if (id) {
                      navigate(`/app/projects/${id}/preview`);
                    }
                  }}
                  disabled={!id}
                  className="gap-2"
                >
                  <Eye className="h-4 w-4" />
                  Preview
                </Button>
                {hasNextStep ? (
                  <Button
                    onClick={goToNextStep}
                    className="gap-2"
                  >
                    Próximo
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                ) : (
                  <Button onClick={handlePublish} className="gap-2">
                    <Check className="h-4 w-4" />
                    Publicar
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Sheet Selector Modal */}
      <SheetSelector
        open={sheetSelectorOpen}
        onOpenChange={setSheetSelectorOpen}
        onSelect={handleSpreadsheetSelect}
      />
    </div>
  );
}



