import { useState, useEffect } from 'react';
import { Loader2, ChevronRight, Eye, EyeOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';

const NONE_VALUE = '__none__';

interface SheetTab {
  sheetId: number;
  title: string;
  index: number;
}

interface SheetTabSelectorProps {
  spreadsheetId: string;
  spreadsheetName: string;
  selectedPerpetua?: string | null;
  selectedDistribuicao?: string | null;
  selectedConsideracao?: string | null;
  selectedCriativos?: string | null;
  selectedPerpetuoSos?: string | null;
  selectedLabelPerpetua?: string | null;
  selectedLabelDistribuicao?: string | null;
  selectedLabelConsideracao?: string | null;
  selectedLabelCriativos?: string | null;
  selectedLabelPerpetuoSos?: string | null;
  selectedHiddenTabs?: string[] | null;
  onSelect: (selection: {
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
    hiddenTabs: string[];
  }) => void;
  onBack: () => void;
}

export function SheetTabSelector({
  spreadsheetId,
  spreadsheetName,
  selectedPerpetua = null,
  selectedDistribuicao = null,
  selectedConsideracao = null,
  selectedCriativos = null,
  selectedPerpetuoSos = null,
  selectedLabelPerpetua = null,
  selectedLabelDistribuicao = null,
  selectedLabelConsideracao = null,
  selectedLabelCriativos = null,
  selectedLabelPerpetuoSos = null,
  selectedHiddenTabs = null,
  onSelect,
  onBack
}: SheetTabSelectorProps) {
  const { toast } = useToast();
  const [tabs, setTabs] = useState<SheetTab[]>([]);
  const [loading, setLoading] = useState(true);
  const [perpetuaTab, setPerpetuaTab] = useState<string>(selectedPerpetua || '');
  const [distribuicaoTab, setDistribuicaoTab] = useState<string>(selectedDistribuicao || '');
  const [consideracaoTab, setConsideracaoTab] = useState<string>(selectedConsideracao || '');
  const [criativosTab, setCriativosTab] = useState<string>(selectedCriativos || '');
  const [perpetuoSosTab, setPerpetuoSosTab] = useState<string>(selectedPerpetuoSos || '');
  const [labelPerpetua, setLabelPerpetua] = useState<string>(selectedLabelPerpetua || '');
  const [labelDistribuicao, setLabelDistribuicao] = useState<string>(selectedLabelDistribuicao || '');
  const [labelConsideracao, setLabelConsideracao] = useState<string>(selectedLabelConsideracao || '');
  const [labelCriativos, setLabelCriativos] = useState<string>(selectedLabelCriativos || '');
  const [labelPerpetuoSos, setLabelPerpetuoSos] = useState<string>(selectedLabelPerpetuoSos || '');

  // Abas ocultadas no preview (perpetua, descoberta, consideracao, criativos, perpetuo_sos)
  const [hiddenTabs, setHiddenTabs] = useState<string[]>(selectedHiddenTabs || []);
  const toggleHidden = (key: string) =>
    setHiddenTabs((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));

  useEffect(() => {
    setHiddenTabs(selectedHiddenTabs || []);
  }, [selectedHiddenTabs]);

  useEffect(() => {
    const fetchTabs = async () => {
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const providerToken = sessionData.session?.provider_token;

        const { data, error } = await supabase.functions.invoke('google-sheets', {
          body: { action: 'get-sheets', spreadsheetId },
          headers: providerToken ? { 'x-google-token': providerToken } : undefined,
        });

        if (error) throw error;
        setTabs(data || []);
      } catch (error: any) {
        console.error('Error fetching tabs:', error);
        toast({
          title: 'Erro ao carregar abas',
          description: error.message,
          variant: 'destructive',
        });
      } finally {
        setLoading(false);
      }
    };

    fetchTabs();
  }, [spreadsheetId, toast]);

  useEffect(() => {
    setPerpetuaTab(selectedPerpetua || '');
  }, [selectedPerpetua]);

  useEffect(() => {
    setDistribuicaoTab(selectedDistribuicao || '');
  }, [selectedDistribuicao]);

  useEffect(() => {
    setConsideracaoTab(selectedConsideracao || '');
  }, [selectedConsideracao]);

  useEffect(() => {
    setCriativosTab(selectedCriativos || '');
  }, [selectedCriativos]);

  useEffect(() => {
    setPerpetuoSosTab(selectedPerpetuoSos || '');
  }, [selectedPerpetuoSos]);

  useEffect(() => {
    setLabelPerpetua(selectedLabelPerpetua || '');
  }, [selectedLabelPerpetua]);

  useEffect(() => {
    setLabelDistribuicao(selectedLabelDistribuicao || '');
  }, [selectedLabelDistribuicao]);

  useEffect(() => {
    setLabelConsideracao(selectedLabelConsideracao || '');
  }, [selectedLabelConsideracao]);

  useEffect(() => {
    setLabelCriativos(selectedLabelCriativos || '');
  }, [selectedLabelCriativos]);

  useEffect(() => {
    setLabelPerpetuoSos(selectedLabelPerpetuoSos || '');
  }, [selectedLabelPerpetuoSos]);

  // Troca de aba: "Selecione a aba" limpa a seleção; escolher uma aba volta a exibi-la
  const handleTabChange = (key: string, setter: (value: string) => void, value: string) => {
    if (value === NONE_VALUE) {
      setter('');
      return;
    }
    setter(value);
    setHiddenTabs((prev) => prev.filter((k) => k !== key));
  };

  const hasAnyTab = Boolean(perpetuaTab || distribuicaoTab || consideracaoTab || criativosTab || perpetuoSosTab);

  const handleConfirm = () => {
    // Basta uma aba selecionada; as demais podem ficar vazias (ex.: ocultas)
    if (!hasAnyTab) {
      toast({
        title: 'Selecione ao menos uma aba',
        description: 'Escolha uma aba da planilha para continuar.',
        variant: 'destructive',
      });
      return;
    }

    onSelect({
      perpetua: perpetuaTab,
      distribuicao: distribuicaoTab,
      consideracao: consideracaoTab,
      criativos: criativosTab,
      perpetuoSos: perpetuoSosTab || undefined,
      labelPerpetua: labelPerpetua.trim() || undefined,
      labelDistribuicao: labelDistribuicao.trim() || undefined,
      labelConsideracao: labelConsideracao.trim() || undefined,
      labelCriativos: labelCriativos.trim() || undefined,
      labelPerpetuoSos: labelPerpetuoSos.trim() || undefined,
      // Abas sem seleção também ficam ocultas
      hiddenTabs: Array.from(
        new Set([
          ...hiddenTabs,
          ...(!perpetuaTab ? ['perpetua'] : []),
          ...(!distribuicaoTab ? ['descoberta'] : []),
          ...(!consideracaoTab ? ['consideracao'] : []),
          ...(!criativosTab ? ['criativos'] : []),
          ...(!perpetuoSosTab ? ['perpetuo_sos'] : []),
        ]),
      ),
    });
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        <p className="mt-2 text-sm text-muted-foreground">Carregando abas...</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <button onClick={onBack} className="hover:underline">
          Planilhas
        </button>
        <ChevronRight className="h-4 w-4" />
        <span className="font-medium text-foreground">{spreadsheetName}</span>
      </div>

      <div className="space-y-5">
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold tracking-[0.22em] text-foreground">META</p>
              <p className="text-sm text-muted-foreground">
                Escolha qual aba alimenta cada visualizacao principal do dashboard.
              </p>
            </div>
            <div className="text-xs text-muted-foreground">Perpétuo + Descoberta + Consideracao + Criativos + Perpétuo SOS (opcional)</div>
          </div>

          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <Card>
              <CardContent className="p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium">Aba principal (Perpétuo)</p>
                  <Button type="button" size="sm" variant={hiddenTabs.includes('perpetua') ? 'secondary' : 'ghost'} className="h-7 gap-1 px-2 text-xs" onClick={() => toggleHidden('perpetua')}>
                    {hiddenTabs.includes('perpetua') ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    {hiddenTabs.includes('perpetua') ? 'Oculta' : 'Ocultar'}
                  </Button>
                </div>
                <Select value={perpetuaTab || NONE_VALUE} onValueChange={(v) => handleTabChange('perpetua', setPerpetuaTab, v)}>
                  <SelectTrigger>
                    <SelectValue placeholder="Selecione a aba" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE_VALUE}>Selecione a aba</SelectItem>
                    {tabs.map((tab) => (
                      <SelectItem key={`perp-${tab.sheetId}`} value={tab.title}>
                        {tab.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  value={labelPerpetua}
                  onChange={(e) => setLabelPerpetua(e.target.value)}
                  placeholder="Rótulo exibido no dashboard (opcional, ex: Perpétuo)"
                  className="text-xs"
                />
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium">Aba da Descoberta</p>
                  <Button type="button" size="sm" variant={hiddenTabs.includes('descoberta') ? 'secondary' : 'ghost'} className="h-7 gap-1 px-2 text-xs" onClick={() => toggleHidden('descoberta')}>
                    {hiddenTabs.includes('descoberta') ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    {hiddenTabs.includes('descoberta') ? 'Oculta' : 'Ocultar'}
                  </Button>
                </div>
                <Select value={distribuicaoTab || NONE_VALUE} onValueChange={(v) => handleTabChange('descoberta', setDistribuicaoTab, v)}>
                  <SelectTrigger>
                    <SelectValue placeholder="Selecione a aba" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE_VALUE}>Selecione a aba</SelectItem>
                    {tabs.map((tab) => (
                      <SelectItem key={`dist-${tab.sheetId}`} value={tab.title}>
                        {tab.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  value={labelDistribuicao}
                  onChange={(e) => setLabelDistribuicao(e.target.value)}
                  placeholder="Rótulo exibido no dashboard (opcional, ex: Descoberta)"
                  className="text-xs"
                />
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium">Aba da Consideracao</p>
                  <Button type="button" size="sm" variant={hiddenTabs.includes('consideracao') ? 'secondary' : 'ghost'} className="h-7 gap-1 px-2 text-xs" onClick={() => toggleHidden('consideracao')}>
                    {hiddenTabs.includes('consideracao') ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    {hiddenTabs.includes('consideracao') ? 'Oculta' : 'Ocultar'}
                  </Button>
                </div>
                <Select value={consideracaoTab || NONE_VALUE} onValueChange={(v) => handleTabChange('consideracao', setConsideracaoTab, v)}>
                  <SelectTrigger>
                    <SelectValue placeholder="Selecione a aba" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE_VALUE}>Selecione a aba</SelectItem>
                    {tabs.map((tab) => (
                      <SelectItem key={`cons-${tab.sheetId}`} value={tab.title}>
                        {tab.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  value={labelConsideracao}
                  onChange={(e) => setLabelConsideracao(e.target.value)}
                  placeholder="Rótulo exibido no dashboard (opcional, ex: Consideração)"
                  className="text-xs"
                />
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium">Aba dos Criativos</p>
                  <Button type="button" size="sm" variant={hiddenTabs.includes('criativos') ? 'secondary' : 'ghost'} className="h-7 gap-1 px-2 text-xs" onClick={() => toggleHidden('criativos')}>
                    {hiddenTabs.includes('criativos') ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    {hiddenTabs.includes('criativos') ? 'Oculta' : 'Ocultar'}
                  </Button>
                </div>
                <Select value={criativosTab || NONE_VALUE} onValueChange={(v) => handleTabChange('criativos', setCriativosTab, v)}>
                  <SelectTrigger>
                    <SelectValue placeholder="Selecione a aba" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE_VALUE}>Selecione a aba</SelectItem>
                    {tabs.map((tab) => (
                      <SelectItem key={`crea-${tab.sheetId}`} value={tab.title}>
                        {tab.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  value={labelCriativos}
                  onChange={(e) => setLabelCriativos(e.target.value)}
                  placeholder="Rótulo exibido no dashboard (opcional, ex: Criativos)"
                  className="text-xs"
                />
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium">Aba do Perpétuo SOS (opcional)</p>
                  <Button type="button" size="sm" variant={hiddenTabs.includes('perpetuo_sos') ? 'secondary' : 'ghost'} className="h-7 gap-1 px-2 text-xs" onClick={() => toggleHidden('perpetuo_sos')}>
                    {hiddenTabs.includes('perpetuo_sos') ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    {hiddenTabs.includes('perpetuo_sos') ? 'Oculta' : 'Ocultar'}
                  </Button>
                </div>
                <Select value={perpetuoSosTab || NONE_VALUE} onValueChange={(v) => handleTabChange('perpetuo_sos', setPerpetuoSosTab, v)}>
                  <SelectTrigger>
                    <SelectValue placeholder="Selecione a aba" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE_VALUE}>Selecione a aba</SelectItem>
                    {tabs.map((tab) => (
                      <SelectItem key={`sos-${tab.sheetId}`} value={tab.title}>
                        {tab.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  value={labelPerpetuoSos}
                  onChange={(e) => setLabelPerpetuoSos(e.target.value)}
                  placeholder="Rótulo exibido no dashboard (opcional, ex: Perpétuo SOS)"
                  className="text-xs"
                />
              </CardContent>
            </Card>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between pt-4">
        <Button variant="outline" onClick={onBack}>
          Voltar
        </Button>
        <Button onClick={handleConfirm} disabled={!hasAnyTab}>
          Confirmar Selecao
        </Button>
      </div>
    </div>
  );
}
